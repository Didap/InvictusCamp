// Audiences and the communications sent to them (docs/spec.md, 3.7). The contacts of the «Anagrafica» receive
// a message unless they unsubscribed or their account is disabled; the people of a session, and those picked
// from their page, are accounts and need one that is active, with a confirmed address. Each person once; who
// matches but receives nothing is counted, so the composer can say so. Sending records a `communications` row and returns one email per recipient: the
// handler delivers them after the commit, and deliver() writes the email log.
import { and, count, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import { audienceSessionId, describeAudience, isEmptyAudience } from '../../shared/schemas/communications'
import type { Paginated } from '../../shared/types/api'
import type { CommunicationDetail, CommunicationListItem } from '../../shared/types/communications'
import type { Audience, SavedAudience } from '../../shared/types/domain'
import { EMAIL_STATUSES, type EmailStatus, type UserStatus } from '../../shared/utils/constants'
import { fullName } from '../../shared/utils/format'
import {
  fillMessageBody,
  fillMessageFields,
  messageFieldValues,
  type FieldSession,
} from '../../shared/utils/message-fields'
import {
  campSessions,
  communications,
  contactGroupMembers,
  contactGroups,
  contacts,
  emailLog,
  families,
  mailingOptOuts,
  sessionFamilies,
  sessionStaff,
  staffProfiles,
  users,
} from '../db/schema'
import { communicationEmail } from '../emails/communications'
import type { EmailContext, EmailMessage } from '../emails/types'
import type { DbOrTx } from './db'
import { recipientName } from './email-quota'
import { httpError } from './users'

export interface Recipient {
  /** The account; null for a contact without one. */
  userId: string | null
  /** The contact, in an audience of the «Anagrafica»: the email carries its link to unsubscribe. */
  contactId: string | null
  email: string
  firstName: string
  lastName: string
}

export interface ResolvedAudience {
  recipients: Recipient[]
  /** Accounts that match the audience but cannot receive email. */
  excluded: number
  /** Contacts that match but unsubscribed. */
  unsubscribed: number
  /** The session written to, for the families or the staff of a session. */
  session: FieldSession | null
}

interface Candidate extends Recipient {
  userId: string
  status: UserStatus
  emailVerifiedAt: Date | null
}

type ContactAudience = Extract<Audience, { type: 'contacts' }>

const candidateColumns = {
  userId: users.id,
  contactId: sql<null>`null`,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  status: users.status,
  emailVerifiedAt: users.emailVerifiedAt,
}

/** Only active accounts with a confirmed address receive messages from the dashboard. */
export function canReceive(user: { status: UserStatus; emailVerifiedAt: Date | null }): boolean {
  return user.status === 'active' && user.emailVerifiedAt !== null
}

async function requireSession(db: DbOrTx, sessionId: string): Promise<FieldSession> {
  const [session] = await db
    .select({ title: campSessions.title, startDate: campSessions.startDate, endDate: campSessions.endDate })
    .from(campSessions)
    .where(eq(campSessions.id, sessionId))
    .limit(1)
  if (!session) throw httpError(404, 'Sessione non trovata')
  return session
}

async function candidates(db: DbOrTx, audience: Exclude<Audience, ContactAudience>): Promise<Candidate[]> {
  switch (audience.type) {
    case 'session_families': {
      if (audience.kinds?.length === 0 || audience.statuses?.length === 0) return []
      return db
        .select(candidateColumns)
        .from(sessionFamilies)
        .innerJoin(families, eq(families.id, sessionFamilies.familyId))
        .innerJoin(users, eq(users.id, families.userId))
        .where(
          and(
            eq(sessionFamilies.sessionId, audience.sessionId),
            audience.kinds ? inArray(sessionFamilies.kind, audience.kinds) : undefined,
            audience.statuses ? inArray(sessionFamilies.status, audience.statuses) : undefined,
          ),
        )
    }
    case 'session_staff': {
      if (audience.statuses?.length === 0 || audience.teams?.length === 0) return []
      return db
        .select(candidateColumns)
        .from(sessionStaff)
        .innerJoin(users, eq(users.id, sessionStaff.userId))
        .innerJoin(staffProfiles, eq(staffProfiles.userId, sessionStaff.userId))
        .where(
          and(
            eq(sessionStaff.sessionId, audience.sessionId),
            audience.teams ? inArray(staffProfiles.team, audience.teams) : undefined,
            audience.statuses ? inArray(sessionStaff.status, audience.statuses) : undefined,
          ),
        )
    }
    case 'users': {
      const ids = [...new Set(audience.userIds)]
      if (!ids.length) return []
      return db.select(candidateColumns).from(users).where(inArray(users.id, ids))
    }
  }
}

/** By surname, the contacts without one last. */
function bySurname(a: Recipient, b: Recipient): number {
  return (
    Number(!a.lastName) - Number(!b.lastName) ||
    a.lastName.localeCompare(b.lastName, 'it', { sensitivity: 'base' }) ||
    a.firstName.localeCompare(b.firstName, 'it', { sensitivity: 'base' }) ||
    a.email.localeCompare(b.email)
  )
}

/** The contacts in any of the groups, of any of the types, or picked; without a name, the one of their account. */
async function resolveContacts(db: DbOrTx, audience: ContactAudience): Promise<ResolvedAudience> {
  const recipients: Recipient[] = []
  let excluded = 0
  let unsubscribed = 0
  const rows = isEmptyAudience(audience)
    ? []
    : await db
        .select({
          userId: users.id,
          contactId: contacts.id,
          email: contacts.email,
          firstName: contacts.firstName,
          lastName: contacts.lastName,
          accountFirstName: users.firstName,
          accountLastName: users.lastName,
          accountStatus: users.status,
          optedOut: mailingOptOuts.email,
        })
        .from(contacts)
        .leftJoin(users, eq(users.email, contacts.email))
        .leftJoin(mailingOptOuts, eq(mailingOptOuts.email, contacts.email))
        .where(
          or(
            audience.kinds.length ? inArray(contacts.kind, audience.kinds) : undefined,
            audience.contactIds.length ? inArray(contacts.id, audience.contactIds) : undefined,
            audience.groupIds.length
              ? inArray(
                  contacts.id,
                  db
                    .select({ id: contactGroupMembers.contactId })
                    .from(contactGroupMembers)
                    .where(inArray(contactGroupMembers.groupId, audience.groupIds)),
                )
              : undefined,
          ),
        )
  for (const { accountFirstName, accountLastName, accountStatus, optedOut, ...row } of rows) {
    if (accountStatus === 'disabled') excluded++
    else if (optedOut) unsubscribed++
    else if (row.firstName || row.lastName || !accountFirstName) recipients.push(row)
    else recipients.push({ ...row, firstName: accountFirstName, lastName: accountLastName ?? '' })
  }
  return { recipients: recipients.sort(bySurname), excluded, unsubscribed, session: null }
}

/** The people an audience reaches, by surname, each once; a session that does not exist is a 404. */
export async function resolveAudience(db: DbOrTx, audience: Audience): Promise<ResolvedAudience> {
  if (audience.type === 'contacts') return resolveContacts(db, audience)
  const sessionId = audienceSessionId(audience)
  const [session, matches] = await Promise.all([
    sessionId === null ? null : requireSession(db, sessionId),
    candidates(db, audience),
  ])
  const seen = new Set<string>()
  const recipients: Recipient[] = []
  let excluded = 0
  for (const candidate of matches) {
    if (seen.has(candidate.userId)) continue
    seen.add(candidate.userId)
    if (!canReceive(candidate)) {
      excluded++
      continue
    }
    const { status: _status, emailVerifiedAt: _verified, ...recipient } = candidate
    recipients.push(recipient)
  }
  return { recipients: recipients.sort(bySurname), excluded, unsubscribed: 0, session }
}

/** What names the groups of an audience, read once for all; nothing to read when none has groups. */
export async function audienceGroupNames(
  db: DbOrTx,
  audiences: SavedAudience[],
): Promise<(id: string) => string | null> {
  const ids = audiences.flatMap(audience => (audience.type === 'contacts' ? audience.groupIds : []))
  if (!ids.length) return () => null
  const rows = await db
    .select({ id: contactGroups.id, name: contactGroups.name })
    .from(contactGroups)
    .where(inArray(contactGroups.id, ids))
  const names = new Map(rows.map(row => [row.id, row.name]))
  return id => names.get(id) ?? null
}

export interface CommunicationContent {
  subject: string
  body: string
  audience: Audience
}

/** Saves a message without sending it (sentAt stays null). */
export async function saveDraft(db: DbOrTx, input: CommunicationContent & { authorId: string }): Promise<string> {
  const [row] = await db
    .insert(communications)
    .values({
      subject: input.subject,
      body: input.body,
      audience: input.audience,
      sessionId: audienceSessionId(input.audience),
      sentBy: input.authorId,
    })
    .returning({ id: communications.id })
  return row!.id
}

const notFound = () => httpError(404, 'Comunicazione non trovata')

/** Why a draft could not be changed: it was sent already, or it is not there. */
async function draftError(db: DbOrTx, id: string) {
  const [row] = await db
    .select({ id: communications.id })
    .from(communications)
    .where(eq(communications.id, id))
    .limit(1)
  return row ? httpError(409, 'Questa comunicazione è già stata inviata: non si può più modificare') : notFound()
}

/** Updates a draft; a message already sent cannot change. */
export async function updateDraft(
  db: DbOrTx,
  id: string,
  input: CommunicationContent & { authorId: string },
): Promise<void> {
  const [row] = await db
    .update(communications)
    .set({
      subject: input.subject,
      body: input.body,
      audience: input.audience,
      sessionId: audienceSessionId(input.audience),
      sentBy: input.authorId,
    })
    .where(and(eq(communications.id, id), isNull(communications.sentAt)))
    .returning({ id: communications.id })
  if (!row) throw await draftError(db, id)
}

/** Deletes a draft. */
export async function deleteDraft(db: DbOrTx, id: string): Promise<void> {
  const [row] = await db
    .delete(communications)
    .where(and(eq(communications.id, id), isNull(communications.sentAt)))
    .returning({ id: communications.id })
  if (!row) throw await draftError(db, id)
}

export interface SendCommunicationInput extends CommunicationContent {
  sentBy: string
  /** Send this draft (its content is replaced by the input). */
  draftId?: string
}

/**
 * Records the communication as sent and returns its emails, one per recipient. Refused when the
 * audience reaches nobody, and when the draft was sent already (two clicks never send twice).
 */
export async function sendCommunication(
  db: DbOrTx,
  ctx: EmailContext,
  input: SendCommunicationInput,
  now = new Date(),
): Promise<{ communicationId: string; recipients: Recipient[]; messages: EmailMessage[] }> {
  const { recipients, session } = await resolveAudience(db, input.audience)
  if (!recipients.length) {
    throw httpError(400, 'Nessun destinatario: nessuno che possa ricevere email corrisponde alla scelta')
  }
  const sessionId = audienceSessionId(input.audience)
  const values = {
    subject: input.subject,
    body: input.body,
    audience: input.audience,
    sessionId,
    recipientCount: recipients.length,
    sentBy: input.sentBy,
    sentAt: now,
  }
  let communicationId: string
  if (input.draftId) {
    const [row] = await db
      .update(communications)
      .set(values)
      .where(and(eq(communications.id, input.draftId), isNull(communications.sentAt)))
      .returning({ id: communications.id })
    if (!row) throw await draftError(db, input.draftId)
    communicationId = row.id
  } else {
    const [row] = await db.insert(communications).values(values).returning({ id: communications.id })
    communicationId = row!.id
  }
  const messages = recipients.map(recipient => {
    const values = messageFieldValues(recipient.firstName, session)
    return communicationEmail(ctx, {
      to: recipient.email,
      toUserId: recipient.userId,
      contactId: recipient.contactId,
      subject: fillMessageFields(input.subject, values),
      body: fillMessageBody(input.body, values),
      communicationId,
      sessionId,
    })
  })
  return { communicationId, recipients, messages }
}

// ─── Reading ───────────────────────────────────────────────────────────────────────────────────────

const listColumns = {
  id: communications.id,
  subject: communications.subject,
  audience: communications.audience,
  recipientCount: communications.recipientCount,
  sessionId: communications.sessionId,
  sessionTitle: campSessions.title,
  sentByFirstName: users.firstName,
  sentByLastName: users.lastName,
  sentAt: communications.sentAt,
  createdAt: communications.createdAt,
}

interface ListRow {
  id: string
  subject: string
  audience: SavedAudience
  recipientCount: number
  sessionId: string | null
  sessionTitle: string | null
  sentByFirstName: string | null
  sentByLastName: string | null
  sentAt: Date | null
  createdAt: Date
}

function toListItem(row: ListRow, groupName: (id: string) => string | null): CommunicationListItem {
  return {
    id: row.id,
    subject: row.subject,
    audience: row.audience,
    audienceLabel: describeAudience(row.audience, { sessionTitle: row.sessionTitle, groupName }),
    recipientCount: row.recipientCount,
    sessionId: row.sessionId,
    sessionTitle: row.sessionTitle,
    sentByName: fullName({ firstName: row.sentByFirstName, lastName: row.sentByLastName }) || null,
    sentAt: row.sentAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }
}

function selectCommunications(db: DbOrTx) {
  return db
    .select({ ...listColumns, body: communications.body })
    .from(communications)
    .leftJoin(campSessions, eq(campSessions.id, communications.sessionId))
    .leftJoin(users, eq(users.id, communications.sentBy))
}

/** Messages, drafts first, then the most recent; optionally those of one session. */
export async function listCommunications(
  db: DbOrTx,
  query: { sessionId?: string; page: number; pageSize: number },
): Promise<Paginated<CommunicationListItem>> {
  const where: SQL | undefined = query.sessionId ? eq(communications.sessionId, query.sessionId) : undefined
  const [rows, [totals]] = await Promise.all([
    selectCommunications(db)
      .where(where)
      .orderBy(
        sql`${communications.sentAt} is not null`,
        desc(sql`coalesce(${communications.sentAt}, ${communications.createdAt})`),
      )
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(communications).where(where),
  ])
  const groupName = await audienceGroupNames(
    db,
    rows.map(row => row.audience),
  )
  return {
    items: rows.map(row => toListItem(row, groupName)),
    total: totals?.total ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  }
}

/** One message with its emails and how they were delivered. */
export async function getCommunication(db: DbOrTx, id: string): Promise<CommunicationDetail> {
  const [row] = await selectCommunications(db).where(eq(communications.id, id)).limit(1)
  if (!row) throw notFound()
  const [groupName, recipients] = await Promise.all([
    audienceGroupNames(db, [row.audience]),
    db
      .select({
        emailId: emailLog.id,
        userId: emailLog.toUserId,
        contactId: emailLog.contactId,
        name: recipientName,
        email: emailLog.toEmail,
        status: emailLog.status,
        error: emailLog.error,
        createdAt: emailLog.createdAt,
      })
      .from(emailLog)
      .leftJoin(users, eq(users.id, emailLog.toUserId))
      .leftJoin(contacts, eq(contacts.id, emailLog.contactId))
      .where(eq(emailLog.communicationId, id))
      .orderBy(
        sql`coalesce(nullif(${contacts.lastName}, ''), ${users.lastName}) nulls last`,
        recipientName,
        emailLog.toEmail,
      ),
  ])
  const delivery = Object.fromEntries(EMAIL_STATUSES.map(status => [status, 0])) as Record<EmailStatus, number>
  for (const recipient of recipients) delivery[recipient.status]++
  return {
    ...toListItem(row, groupName),
    body: row.body,
    delivery,
    recipients: recipients.map(recipient => ({ ...recipient, createdAt: recipient.createdAt.toISOString() })),
  }
}
