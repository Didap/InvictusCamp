// Audiences and the communications sent to them (docs/spec.md, 3.7). The contacts of the «Anagrafica» receive
// a message unless they unsubscribed or their account is disabled; the people of a session, and those picked
// from their page, are accounts and need one that is active, with a confirmed address. Each person once; who
// matches but receives nothing is counted, so the composer can say so. Sending records a `communications` row and returns one email per recipient: the
// handler delivers them after the commit, and deliver() writes the email log.
import { and, count, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import { audienceSessionId, describeAudience } from '../../shared/schemas/communications'
import type { Paginated } from '../../shared/types/api'
import type { CommunicationDetail, CommunicationListItem } from '../../shared/types/communications'
import type { Audience, SavedAudience } from '../../shared/types/domain'
import { EMAIL_STATUSES, type EmailStatus, type UserStatus } from '../../shared/utils/constants'
import { fullName } from '../../shared/utils/format'
import { messageFieldValues, type FieldSession } from '../../shared/utils/message-fields'
import {
  campSessions,
  communications,
  contactGroups,
  contacts,
  emailLog,
  families,
  sessionFamilies,
  sessionStaff,
  staffProfiles,
  trainingInterests,
  users,
} from '../db/schema'
import { communicationEmail, messageContent, type MessageContent } from '../emails/communications'
import type { EmailContext, EmailMessage } from '../emails/types'
import {
  communicationArea,
  communicationsOfAreas,
  readsContacts,
  inTrainingView,
  requireCommunicationOfAreas,
  type Areas,
} from './admin-areas'
import type { DbOrTx } from './db'
import { membersOf } from './contacts'
import { optedOut, recipientName } from './email-quota'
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

/** A recipient that is an account. */
type AccountRecipient = Omit<Recipient, 'userId' | 'contactId'> & { userId: string }

interface Candidate extends AccountRecipient {
  status: UserStatus
  emailVerifiedAt: Date | null
}

type ContactAudience = Extract<Audience, { type: 'contacts' }>
type AccountAudience = Exclude<Audience, ContactAudience>

const candidateColumns = {
  userId: users.id,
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

async function candidates(db: DbOrTx, audience: AccountAudience): Promise<Candidate[]> {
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
    case 'training':
      // Who said it interests them, among the people the training area sees (approved or inactive).
      return db
        .select(candidateColumns)
        .from(trainingInterests)
        .innerJoin(users, eq(users.id, trainingInterests.userId))
        .innerJoin(staffProfiles, eq(staffProfiles.userId, users.id))
        .where(and(eq(trainingInterests.optionId, audience.optionId), inTrainingView))
  }
}

const { compare } = new Intl.Collator('it', { sensitivity: 'base' })

/** By surname, the contacts without one last. */
function bySurname(a: Omit<Recipient, 'userId' | 'contactId'>, b: typeof a): number {
  return (
    Number(!a.lastName) - Number(!b.lastName) ||
    compare(a.lastName, b.lastName) ||
    compare(a.firstName, b.firstName) ||
    compare(a.email, b.email)
  )
}

/** The contacts in any of the groups, of any of the types, or picked; without a name, the one of their account. */
async function resolveContacts(db: DbOrTx, audience: ContactAudience): Promise<ResolvedAudience> {
  const recipients: Recipient[] = []
  let excluded = 0
  let unsubscribed = 0
  const rows = await db
    .select({
      userId: users.id,
      contactId: contacts.id,
      email: contacts.email,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
      accountFirstName: users.firstName,
      accountLastName: users.lastName,
      accountStatus: users.status,
      optedOut,
    })
    .from(contacts)
    .leftJoin(users, eq(users.email, contacts.email))
    // An empty list finds nobody.
    .where(
      or(
        inArray(contacts.kind, audience.kinds),
        inArray(contacts.id, audience.contactIds),
        sql`${contacts.id} in (${membersOf(audience.groupIds)})`,
      ),
    )
  for (const { accountFirstName, accountLastName, accountStatus, optedOut: out, ...row } of rows) {
    if (accountStatus === 'disabled') excluded++
    else if (out) unsubscribed++
    else if (row.firstName || row.lastName || !accountFirstName) recipients.push(row)
    else recipients.push({ ...row, firstName: accountFirstName, lastName: accountLastName ?? '' })
  }
  return { recipients: recipients.sort(bySurname), excluded, unsubscribed, session: null }
}

/** The accounts an audience reaches; a session that does not exist is a 404. */
export async function resolveAccounts(db: DbOrTx, audience: AccountAudience) {
  const sessionId = audienceSessionId(audience)
  const [session, matches] = await Promise.all([
    sessionId === null ? null : requireSession(db, sessionId),
    candidates(db, audience),
  ])
  const people = [...new Map(matches.map(candidate => [candidate.userId, candidate])).values()]
  const recipients: AccountRecipient[] = people
    .filter(canReceive)
    .map(({ userId, email, firstName, lastName }) => ({ userId, email, firstName, lastName }))
    .sort(bySurname)
  return { recipients, excluded: people.length - recipients.length, session }
}

/** The people an audience reaches, by surname, each once. */
export async function resolveAudience(db: DbOrTx, audience: Audience): Promise<ResolvedAudience> {
  if (audience.type === 'contacts') return resolveContacts(db, audience)
  const { recipients, ...resolved } = await resolveAccounts(db, audience)
  return { ...resolved, recipients: recipients.map(person => ({ ...person, contactId: null })), unsubscribed: 0 }
}

/** What names the groups of an audience (describeAudience). */
export async function contactGroupNames(db: DbOrTx): Promise<(id: string) => string | null> {
  const rows = await db.select({ id: contactGroups.id, name: contactGroups.name }).from(contactGroups)
  const names = new Map(rows.map(row => [row.id, row.name]))
  return id => names.get(id) ?? null
}

export interface CommunicationContent {
  subject: string
  body: string
  audience: Audience
}

/** Who writes: their account and their areas, which say to whom they write and which area the message gets (R5). */
export interface Writer {
  userId: string
  areas: Areas
}

/** Saves a message without sending it (sentAt stays null). */
export async function saveDraft(db: DbOrTx, input: CommunicationContent & { author: Writer }): Promise<string> {
  const [row] = await db
    .insert(communications)
    .values({
      subject: input.subject,
      body: input.body,
      audience: input.audience,
      sessionId: audienceSessionId(input.audience),
      area: await communicationArea(db, input.author.areas, input.audience),
      sentBy: input.author.userId,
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

/**
 * Updates a draft; a message already sent cannot change. Only who wrote it, or the general area, changes it (it stays
 * theirs); its area follows the new recipients.
 */
export async function updateDraft(
  db: DbOrTx,
  id: string,
  input: CommunicationContent & { author: Writer },
): Promise<void> {
  const draft = await requireCommunicationOfAreas(db, input.author.areas, id, input.author.userId)
  const [row] = await db
    .update(communications)
    .set({
      subject: input.subject,
      body: input.body,
      audience: input.audience,
      sessionId: audienceSessionId(input.audience),
      area: await communicationArea(db, input.author.areas, input.audience, draft.area),
      sentBy: sql`coalesce(${communications.sentBy}, ${input.author.userId}::uuid)`,
    })
    .where(and(eq(communications.id, id), isNull(communications.sentAt)))
    .returning({ id: communications.id })
  if (!row) throw await draftError(db, id)
}

/** Deletes a draft: only who wrote it, or the general area. */
export async function deleteDraft(db: DbOrTx, id: string, by: Writer): Promise<void> {
  await requireCommunicationOfAreas(db, by.areas, id, by.userId)
  const [row] = await db
    .delete(communications)
    .where(and(eq(communications.id, id), isNull(communications.sentAt)))
    .returning({ id: communications.id })
  if (!row) throw await draftError(db, id)
}

export interface SendCommunicationInput extends CommunicationContent {
  sentBy: Writer
  /** Send this draft (its content is replaced by the input): only who wrote it, or the general area. */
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
  // The recipients are checked again at every sending: a person may have moved to another team since the draft.
  const draft = input.draftId
    ? await requireCommunicationOfAreas(db, input.sentBy.areas, input.draftId, input.sentBy.userId)
    : null
  const area = await communicationArea(db, input.sentBy.areas, input.audience, draft?.area)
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
    area,
    sentBy: input.sentBy.userId,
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
  // Only the first name changes from one to the other: hundreds of emails hold a few different texts.
  const contents = new Map<string, MessageContent>()
  const contentFor = (firstName: string): MessageContent => {
    let content = contents.get(firstName)
    if (!content) {
      content = messageContent(input.subject, input.body, messageFieldValues(firstName, session))
      contents.set(firstName, content)
    }
    return content
  }
  const messages = recipients.map(recipient =>
    communicationEmail(ctx, {
      to: recipient.email,
      toUserId: recipient.userId,
      contactId: recipient.contactId,
      content: contentFor(recipient.firstName),
      communicationId,
      sessionId,
      area,
    }),
  )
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

/** Messages of the areas, drafts first, then the most recent; optionally those of one session. */
export async function listCommunications(
  db: DbOrTx,
  query: { sessionId?: string; page: number; pageSize: number },
  areas: Areas,
): Promise<Paginated<CommunicationListItem>> {
  const where: SQL | undefined = and(
    query.sessionId ? eq(communications.sessionId, query.sessionId) : undefined,
    communicationsOfAreas(areas),
  )
  const [rows, [totals], groupName] = await Promise.all([
    selectCommunications(db)
      .where(where)
      .orderBy(
        sql`${communications.sentAt} is not null`,
        desc(sql`coalesce(${communications.sentAt}, ${communications.createdAt})`),
      )
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ total: count() }).from(communications).where(where),
    contactGroupNames(db),
  ])
  return {
    items: rows.map(row => toListItem(row, groupName)),
    total: totals?.total ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  }
}

/** One message of the areas with its emails and how they were delivered; 404 for one of another area. */
export async function getCommunication(db: DbOrTx, id: string, areas: Areas): Promise<CommunicationDetail> {
  const [row] = await selectCommunications(db)
    .where(and(eq(communications.id, id), communicationsOfAreas(areas)))
    .limit(1)
  if (!row) throw notFound()
  const [groupName, recipients] = await Promise.all([
    contactGroupNames(db),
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
  // The contacts of the Anagrafica one by one only to the general area: the others see how many and how it went.
  const shown = readsContacts(areas) ? recipients : recipients.filter(r => !(r.contactId && !r.userId))
  return {
    ...toListItem(row, groupName),
    body: row.body,
    delivery,
    recipients: shown.map(recipient => ({ ...recipient, createdAt: recipient.createdAt.toISOString() })),
  }
}
