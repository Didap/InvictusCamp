// The daily limit on outgoing email: at most 100 a day, the quota of Resend's free plan. Resend counts a
// UTC day, so the count restarts at 01:00 Italian time (02:00 in summer). A row counts against the limit from the
// moment it has `sent_at`. Every email leaves at once or waits in the queue (email_log, status `queued`), so that
// the places of the day go to who is waiting for a link:
// - access emails (links: confirmation, password, invitation, release) leave at once up to 100; over it they wait at
//   the head of the queue and leave as soon as there is room, written again with a fresh link, which is never
//   stored. A signature code cannot wait (it lasts minutes): over 100 it is refused, and the page says when to ask;
// - ordinary emails leave at once up to 50, so that 50 stay for the access emails; over it they wait. A new one leaves
//   at once also when older ones wait for 23:59: what was left over yesterday must not hold up a whole day;
// - the messages to the contacts of the «Anagrafica» (`contact_id`) always wait.
// Except the access emails, the queue leaves only at 23:59 Italian time, with whatever is left of the day up to 100:
// the ordinary emails first, then the messages to contacts.
import { randomUUID } from 'node:crypto'
import { and, asc, desc, eq, gte, inArray, isNotNull, like, lt, or, sql, type SQL } from 'drizzle-orm'
import type { EmailDeparture, EmailQueueOverview, EmailQuotaSummary } from '../../shared/types/communications'
import { EMAIL_DAILY_LIMIT, EMAIL_ORDINARY_LIMIT, TIME_ZONE, type EmailStatus } from '../../shared/utils/constants'
import { addDays, todayIso } from '../../shared/utils/dates'
import { contacts, emailLog, mailingOptOuts, users } from '../db/schema'
import { ACCESS_LINK_TEMPLATES } from '../emails/auth'
import { SELF_RELEASE_KEYS } from '../emails/signatures'
import type { EmailMessage } from '../emails/types'
import { emailArea } from './admin-areas'
import type { Db, DbOrTx, Tx } from './db'

/**
 * The access emails that can wait in the queue: their link is never stored, so they are written again when they
 * leave, with a fresh one (server/domain/access-emails.ts). A signature code cannot: it lasts minutes, and who asked
 * for it is waiting on the page.
 */
const WAITING_ACCESS_TEMPLATES: readonly string[] = [...ACCESS_LINK_TEMPLATES, ...SELF_RELEASE_KEYS]

const QUEUE_ITEMS_SHOWN = 100
const isMailing = isNotNull(emailLog.contactId)
const isAccess = inArray(emailLog.template, [...WAITING_ACCESS_TEMPLATES])
/** Access emails first, then the ordinary ones, then the messages to contacts; each kind in the order it came. */
const QUEUE_ORDER = [desc(isAccess), asc(isMailing), asc(emailLog.createdAt), asc(emailLog.id)]
const INTERRUPTED_AFTER_MS = 15 * 60 * 1000

const INTERRUPTED = 'Invio interrotto: l’email potrebbe essere partita, controlla prima di rimandarla.'
const ACCOUNT_DISABLED = 'Account eliminato mentre l’email era in coda: non è partita.'
const UNSUBSCRIBED = 'Il contatto ha chiesto di non ricevere messaggi mentre l’email era in coda: non è partita.'
const CONTACT_DELETED = 'Contatto eliminato mentre l’email era in coda: non è partita.'
const WITHDRAWN = 'Ritirata prima di partire: non è stata inviata.'
const SUPERSEDED = 'Non è partita: nel frattempo è partita un’email uguale con un link più recente.'
/** Why an access email of the queue did not leave: when its turn came, nobody needed it any more. */
export const ACCESS_NOT_NEEDED =
  'Non è partita: quando è arrivato il suo turno non serviva più (email già confermata, account eliminato o firma chiusa).'

/** Whether an email with this template is an access email that waits in the queue (WAITING_ACCESS_TEMPLATES). */
export function isWaitingAccess(template: string): boolean {
  return WAITING_ACCESS_TEMPLATES.includes(template)
}

/** Whether a message can wait in the queue when the day has no room: all but the signature codes. */
const canWait = (message: Pick<EmailMessage, 'sensitive' | 'template'>) =>
  !message.sensitive || isWaitingAccess(message.template)

/** The name of who an email of the log is for: of the contact or, without one, of the account (both left joined). */
export const recipientName = sql<string | null>`coalesce(
  nullif(trim(concat_ws(' ', ${contacts.firstName}, ${contacts.lastName})), ''),
  nullif(trim(concat_ws(' ', ${users.firstName}, ${users.lastName})), '')
)`

/** Whether a contact asked for no more messages. */
export const optedOut = sql<boolean>`exists (
  select 1 from ${mailingOptOuts} where ${mailingOptOuts.email} = ${contacts.email}
)`

export type EmailToSend = EmailMessage & { id: string }

export interface EmailOutcome {
  id: string
  status: 'sent' | 'failed' | 'simulated' | 'queued'
  providerId?: string
  error?: string
  /** The provider did not answer: the email may have left, so it keeps counting against the limit. */
  uncertain?: boolean
}

/** What happened to an email of a round: a send, or one of the queue that did not leave after all. */
export type RecordedOutcome = Omit<EmailOutcome, 'status'> & {
  status: EmailOutcome['status'] | 'withdrawn' | 'disabled'
}

/**
 * What a provider error means for one email. No status code: the answer was lost and it may have left.
 * A temporary problem (quota, key, outage) puts the email back in the queue; anything else is a refusal of that
 * email. A signature code cannot wait, so it never goes back.
 */
export function providerRefusal(
  item: EmailToSend,
  error: { message: string; statusCode: number | null },
): EmailOutcome {
  const { id } = item
  if (error.statusCode === null) return { id, status: 'failed', error: error.message, uncertain: true }
  const temporary = [401, 403, 429].includes(error.statusCode) || error.statusCode >= 500
  return { id, status: temporary && canWait(item) ? 'queued' : 'failed', error: error.message }
}

const ROME_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** The time in Italy, "23:59". */
const romeTime = (date: Date) => ROME_TIME.format(date)

/** The minute of the night round: 23:59 Italian time, the only one in which the rest of the queue leaves. */
export const isLastMinute = (now: Date) => romeTime(now) === '23:59'

/** How far the day's count may go for a new message that leaves at once: a message to contacts always waits. */
function directCeiling(message: EmailMessage): number {
  if (message.sensitive) return EMAIL_DAILY_LIMIT
  return message.contactId ? 0 : EMAIL_ORDINARY_LIMIT
}

/**
 * How many of the queue leave now, in its order: the access emails while the day has room, the others only at 23:59.
 */
function roomFor(queue: QueueSize, used: number, now: Date): number {
  return Math.min(Math.max(0, EMAIL_DAILY_LIMIT - used), isLastMinute(now) ? queue.access + queue.rest : queue.access)
}

/** The start of Resend's quota day, which is a UTC calendar day. */
function quotaDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

/** When the count restarts: the start of Resend's next day. */
const nextQuotaDay = (now: Date) => new Date(quotaDayStart(now).getTime() + 24 * 60 * 60 * 1000)

/** When the count restarts, in Italian time: "01:00", or "02:00" in summer. */
export function emailQuotaResetTime(now: Date = new Date()): string {
  return romeTime(nextQuotaDay(now))
}

async function usedToday(db: DbOrTx, now: Date): Promise<number> {
  return db.$count(emailLog, gte(emailLog.sentAt, quotaDayStart(now)))
}

/** The emails waiting in the queue; `seen`: only those an area reads. */
export async function queuedCount(db: DbOrTx, seen?: SQL): Promise<number> {
  return db.$count(emailLog, and(eq(emailLog.status, 'queued'), seen))
}

/** How many emails wait: the access emails, which leave as soon as there is room, and the rest, which waits for 23:59. */
export interface QueueSize {
  access: number
  rest: number
}

async function queueSize(db: DbOrTx): Promise<QueueSize> {
  const [row] = await db
    .select({
      access: sql<number>`count(*) filter (where ${isAccess})`.mapWith(Number),
      rest: sql<number>`count(*) filter (where not ${isAccess})`.mapWith(Number),
    })
    .from(emailLog)
    .where(eq(emailLog.status, 'queued'))
  return row!
}

/**
 * Whether a round of the queue has anything to do: a send to close, or an email that may leave now (an access email
 * at any time, the others at 23:59). It runs every 30 seconds, also while a long list waits for the night.
 */
export async function hasQueueWork(db: DbOrTx, now: Date = new Date()): Promise<boolean> {
  const queued = eq(emailLog.status, 'queued')
  const [row] = await db
    .select({ id: emailLog.id })
    .from(emailLog)
    .where(or(eq(emailLog.status, 'sending'), isLastMinute(now) ? queued : and(queued, isAccess)))
    .limit(1)
  return Boolean(row)
}

/** One writer at a time on the count, so two sends together cannot pass the limit. */
const lockQuota = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(7310100)`)

/** Why an email whose automatic email is off did not leave. */
export const EMAIL_OFF = 'Non inviata: l’email automatica è spenta in Comunicazioni › Automatiche.'

/** The columns of a log row that come straight from the message. Access emails keep no content. */
const logColumns = (message: EmailMessage) => ({
  area: emailArea(message),
  template: message.template,
  toEmail: message.to,
  toUserId: message.toUserId ?? null,
  subject: message.subject,
  html: message.sensitive ? null : message.html,
  communicationId: message.communicationId ?? null,
  sessionId: message.sessionId ?? null,
  contactId: message.contactId ?? null,
  signatureRequestId: message.signatureRequestId ?? null,
})

/**
 * Two access emails that would be the same once written again: one waiting is enough. A release link is the same for
 * its request whether it is the first or a reminder.
 */
const accessKey = (email: Pick<EmailMessage, 'template' | 'toUserId' | 'signatureRequestId'>) =>
  email.signatureRequestId ? `release|${email.signatureRequestId}` : `${email.template}|${email.toUserId ?? ''}`

/** The access emails already waiting for the accounts and releases of these messages: their ids, by key. */
async function waitingAccess(tx: Tx, messages: EmailMessage[]): Promise<Map<string, string[]>> {
  const waiting = new Map<string, string[]>()
  const links = messages.filter(message => message.sensitive && isWaitingAccess(message.template))
  const requestIds = links.flatMap(message => message.signatureRequestId ?? [])
  const userIds = links.flatMap(message => (message.signatureRequestId ? [] : (message.toUserId ?? [])))
  if (!requestIds.length && !userIds.length) return waiting
  const rows = await tx
    .select({
      id: emailLog.id,
      template: emailLog.template,
      toUserId: emailLog.toUserId,
      signatureRequestId: emailLog.signatureRequestId,
    })
    .from(emailLog)
    .where(
      and(
        eq(emailLog.status, 'queued'),
        isAccess,
        or(
          requestIds.length ? inArray(emailLog.signatureRequestId, requestIds) : undefined,
          userIds.length ? inArray(emailLog.toUserId, userIds) : undefined,
        ),
      ),
    )
  for (const row of rows) waiting.set(accessKey(row), [...(waiting.get(accessKey(row)) ?? []), row.id])
  return waiting
}

/** A message can go to thousands of contacts: rows are written a few hundred at a time (65535 parameters at most). */
function chunks<T>(items: T[], size = 500): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  )
}

/**
 * The contacts of the messages still in the registry, kept there until the messages are recorded: one deleted since
 * the audience was read must not stop the others.
 */
async function keptContacts(tx: Tx, messages: EmailMessage[]): Promise<Set<string>> {
  const ids = [...new Set(messages.flatMap(message => message.contactId ?? []))]
  const kept = new Set<string>()
  for (const part of chunks(ids)) {
    const rows = await tx.select({ id: contacts.id }).from(contacts).where(inArray(contacts.id, part)).for('key share')
    for (const { id } of rows) kept.add(id)
  }
  return kept
}

/**
 * Decides the fate of new messages and records them: `toSend` have their place in today's limit, the others wait in
 * the queue (an access email without its link, written again when it leaves; one the same as an access email already
 * waiting joins it, with no row of its own), and a signature code over the limit is refused. An access email that
 * leaves at once withdraws the same one still waiting, whose fresh link would retire the one just sent.
 * `waitingLinks`: how many of those that wait are access emails, which leave as soon as the count restarts.
 */
export async function claimEmailSlots(db: Db, messages: EmailMessage[], now: Date = new Date()) {
  return db.transaction(async tx => {
    await lockQuota(tx)
    const [before, kept, waiting] = await Promise.all([
      usedToday(tx, now),
      keptContacts(tx, messages),
      waitingAccess(tx, messages),
    ])
    let used = before
    let joined = 0
    const superseded: string[] = []
    const full = `Limite di ${EMAIL_DAILY_LIMIT} email al giorno raggiunto: il conteggio riparte alle ${emailQuotaResetTime(now)}.`
    type Planned = { id: string; message: EmailMessage; status: EmailStatus; error?: string }
    const plan = messages.flatMap((message): Planned[] => {
      const id = randomUUID()
      if (message.contactId && !kept.has(message.contactId)) {
        return [{ id, message: { ...message, contactId: null }, status: 'withdrawn', error: CONTACT_DELETED }]
      }
      const key = message.sensitive ? accessKey(message) : null
      if (used < directCeiling(message)) {
        used++
        if (key) superseded.push(...(waiting.get(key) ?? []))
        return [{ id, message, status: 'sending' }]
      }
      if (!canWait(message)) return [{ id, message, status: 'failed', error: full }]
      if (key) {
        if (waiting.has(key)) {
          joined++
          return []
        }
        waiting.set(key, [])
      }
      return [{ id, message, status: 'queued' }]
    })
    if (superseded.length) {
      await tx
        .update(emailLog)
        .set({ status: 'withdrawn', error: SUPERSEDED, textBody: null })
        .where(and(inArray(emailLog.id, superseded), eq(emailLog.status, 'queued')))
    }
    for (const part of chunks(plan)) {
      await tx.insert(emailLog).values(
        part.map(({ id, message, status, error }) => ({
          ...logColumns(message),
          id,
          textBody: message.sensitive || status === 'withdrawn' ? null : message.text,
          status,
          error: error ?? null,
          sentAt: status === 'sending' ? now : null,
        })),
      )
    }
    const toSend: EmailToSend[] = plan
      .filter(item => item.status === 'sending')
      .map(({ id, message }) => ({ ...message, id }))
    const queued = plan.filter(item => item.status === 'queued')
    return {
      toSend,
      queued: queued.length + joined,
      waitingLinks: queued.filter(item => item.message.sensitive).length + joined,
      refused: plan.filter(item => item.status === 'failed').length,
    }
  })
}

/**
 * Takes the queued emails that fit now, in the order of the queue: the access emails whenever the day has room, the
 * others at 23:59. They go to the current address of the contact or of the account. An access email comes without
 * its text: who sends it writes it again (server/domain/access-emails.ts).
 */
export async function claimQueuedEmails(db: Db, now: Date = new Date()): Promise<EmailToSend[]> {
  return db.transaction(async tx => {
    await lockQuota(tx)
    const [queue, used] = await Promise.all([queueSize(tx), usedToday(tx, now)])
    const size = roomFor(queue, used, now)
    if (!size) return []
    const rows = await tx
      .select({
        id: emailLog.id,
        toEmail: emailLog.toEmail,
        toUserId: emailLog.toUserId,
        contactId: emailLog.contactId,
        signatureRequestId: emailLog.signatureRequestId,
        contactEmail: contacts.email,
        optedOut,
        template: emailLog.template,
        subject: emailLog.subject,
        html: emailLog.html,
        text: emailLog.textBody,
        userEmail: users.email,
        userStatus: users.status,
      })
      .from(emailLog)
      .leftJoin(users, eq(users.id, emailLog.toUserId))
      .leftJoin(contacts, eq(contacts.id, emailLog.contactId))
      .where(eq(emailLog.status, 'queued'))
      .orderBy(...QUEUE_ORDER)
      .limit(size)

    const stopReason = (row: (typeof rows)[number]) =>
      row.userStatus === 'disabled' ? ACCOUNT_DISABLED : row.optedOut ? UNSUBSCRIBED : null
    for (const reason of [ACCOUNT_DISABLED, UNSUBSCRIBED]) {
      const stopped = rows.filter(row => stopReason(row) === reason).map(row => row.id)
      if (!stopped.length) continue
      await tx
        .update(emailLog)
        .set({ status: 'withdrawn', error: reason, textBody: null })
        .where(inArray(emailLog.id, stopped))
    }
    const leaving = rows.filter(row => !stopReason(row))
    if (leaving.length) {
      await tx
        .update(emailLog)
        .set({
          status: 'sending',
          sentAt: now,
          toEmail: sql`coalesce(
            (select ${contacts.email} from ${contacts} where ${contacts.id} = ${emailLog.contactId}),
            (select ${users.email} from ${users} where ${users.id} = ${emailLog.toUserId}),
            ${emailLog.toEmail}
          )`,
        })
        .where(
          inArray(
            emailLog.id,
            leaving.map(row => row.id),
          ),
        )
    }
    return leaving.map(row => ({
      id: row.id,
      to: row.contactEmail ?? row.userEmail ?? row.toEmail,
      toUserId: row.toUserId,
      contactId: row.contactId,
      signatureRequestId: row.signatureRequestId,
      template: row.template,
      subject: row.subject,
      html: row.html ?? '',
      text: row.text ?? '',
    }))
  })
}

/**
 * Writes how each email of a round went. Only what really left, or may have, keeps its place in the limit: a refused,
 * simulated or withdrawn email gives it back (an access email nobody needed any more when its turn came, or one whose
 * automatic email was switched off meanwhile), and one going back to the queue keeps its text.
 */
export async function recordEmailOutcomes(db: Db, outcomes: RecordedOutcome[]) {
  if (!outcomes.length) return
  await db.transaction(async tx => {
    for (const { id, status, providerId, error, uncertain } of outcomes) {
      await tx
        .update(emailLog)
        .set({
          status,
          providerId: providerId ?? null,
          error: error?.slice(0, 500) ?? null,
          ...(status === 'queued' ? {} : { textBody: null }),
          ...(status === 'sent' || uncertain ? {} : { sentAt: null }),
        })
        .where(eq(emailLog.id, id))
    }
  })
}

/** Records messages that could not be claimed, so the log still shows them. */
export async function recordUndelivered(db: Db, messages: EmailMessage[], reason: string) {
  for (const part of chunks(messages)) {
    await db.insert(emailLog).values(
      part.map(message => ({
        ...logColumns(message),
        // What went wrong may be a contact just deleted: the row keeps the address.
        contactId: null,
        status: 'failed' as const,
        error: reason.slice(0, 500),
      })),
    )
  }
}

/** Records the emails whose automatic email is switched off: they never leave and never count. */
export async function recordDisabled(db: Db, messages: EmailMessage[]) {
  if (!messages.length) return
  await db
    .insert(emailLog)
    .values(messages.map(message => ({ ...logColumns(message), status: 'disabled' as const, error: EMAIL_OFF })))
}

/** Whether an access email (link, code) can still leave today. */
export async function canSendAccessEmail(db: DbOrTx, now: Date = new Date()): Promise<boolean> {
  return (await usedToday(db, now)) < EMAIL_DAILY_LIMIT
}

/**
 * Takes back the emails still waiting for this person: of one template and session, or every one (an account about
 * to be erased, whose emails nothing would stop after). Returns how many.
 */
export async function withdrawQueuedEmails(
  db: DbOrTx,
  input: { toUserId: string; template?: string; sessionId?: string },
): Promise<number> {
  const rows = await db
    .update(emailLog)
    .set({ status: 'withdrawn', error: WITHDRAWN, textBody: null })
    .where(
      and(
        eq(emailLog.status, 'queued'),
        eq(emailLog.toUserId, input.toUserId),
        input.template ? eq(emailLog.template, input.template) : undefined,
        input.sessionId ? eq(emailLog.sessionId, input.sessionId) : undefined,
      ),
    )
    .returning({ id: emailLog.id })
  return rows.length
}

/**
 * Takes back the emails still waiting that ask to sign or read these requests: their link is in the text, or, for
 * the links of who signs without an account (kept without text), the request is on the row.
 */
export async function withdrawRequestEmails(db: DbOrTx, requestIds: readonly string[]): Promise<void> {
  if (!requestIds.length) return
  await db
    .update(emailLog)
    .set({ status: 'withdrawn', error: WITHDRAWN, textBody: null })
    .where(
      and(
        eq(emailLog.status, 'queued'),
        or(
          inArray(emailLog.signatureRequestId, [...requestIds]),
          ...requestIds.map(id => like(emailLog.textBody, `%/firma/${id}%`)),
        ),
      ),
    )
}

/** Takes back the messages still waiting for these contacts, before they are deleted (their link would stop working). */
export async function withdrawContactEmails(db: DbOrTx, which: SQL | undefined): Promise<void> {
  await db
    .update(emailLog)
    .set({ status: 'withdrawn', error: CONTACT_DELETED, textBody: null })
    .where(
      and(
        eq(emailLog.status, 'queued'),
        inArray(emailLog.contactId, db.select({ id: contacts.id }).from(contacts).where(which)),
      ),
    )
}

/** Emails left `sending` by a crash: they may have left, so they stay counted. */
export async function recoverInterruptedEmails(db: Db, now: Date = new Date()) {
  await db
    .update(emailLog)
    .set({ status: 'failed', error: INTERRUPTED, textBody: null })
    .where(and(eq(emailLog.status, 'sending'), lt(emailLog.sentAt, new Date(now.getTime() - INTERRUPTED_AFTER_MS))))
}

/**
 * When a queue of this size is expected to leave, in the order of the queue, assuming no other email takes a place:
 * the access emails now while the day has room, the others when the count restarts; then the rest at 23:59, day
 * after day.
 */
export function planDepartures(queue: QueueSize, used: number, now: Date): EmailQuotaSummary['departures'] {
  const plan: EmailQuotaSummary['departures'] = []
  const add = (day: string, time: EmailDeparture['time'], count: number) => {
    if (count > 0) plan.push({ day, time, count })
  }
  const today = todayIso(now)
  const accessNow = Math.min(queue.access, Math.max(0, EMAIL_DAILY_LIMIT - used))
  const accessLater = queue.access - accessNow
  add(today, 'now', accessNow)
  add(todayIso(nextQuotaDay(now)), 'reset', accessLater)
  // Each 23:59 falls in Resend's day of its date. Just after midnight Resend is still on yesterday's day: tonight's
  // round shares its day only with the access emails that leave when the count restarts.
  const taken = today === now.toISOString().slice(0, 10) ? [used + accessNow, accessLater] : [accessLater]
  let left = queue.rest
  for (let round = 0, day = today; left > 0; round++, day = addDays(day, 1)) {
    const count = Math.min(left, Math.max(0, EMAIL_DAILY_LIMIT - (taken[round] ?? 0)))
    add(day, round === 0 && isLastMinute(now) ? 'now' : 'last', count)
    left -= count
  }
  return plan
}

/** Today's count against the limit and the expected departures. */
export async function getEmailQuota(db: Db, now: Date = new Date()): Promise<EmailQuotaSummary> {
  const [used, queue] = await Promise.all([usedToday(db, now), queueSize(db)])
  return {
    used,
    ordinaryLeft: Math.max(0, EMAIL_ORDINARY_LIMIT - used),
    queued: queue.access + queue.rest,
    departures: planDepartures(queue, used, now),
    resetTime: emailQuotaResetTime(now),
  }
}

function departureOf(departures: EmailQuotaSummary['departures'], index: number): EmailDeparture | undefined {
  let left = index
  for (const { day, time, count } of departures) {
    if (left < count) return { day, time }
    left -= count
  }
}

/**
 * The summary and the first of the queue, each with its expected departure. `seen`: only the emails an area reads
 * (server/domain/admin-areas.ts, emailsOfAreas), each still at its place in the whole queue.
 */
export async function getEmailQueue(db: Db, now: Date = new Date(), seen?: SQL): Promise<EmailQueueOverview> {
  const ranked = db
    .select({
      id: emailLog.id,
      position: sql<number>`(row_number() over (order by ${sql.join(QUEUE_ORDER, sql`, `)}) - 1)::int`.as('position'),
    })
    .from(emailLog)
    .where(eq(emailLog.status, 'queued'))
    .as('ranked')
  const [quota, rows] = await Promise.all([
    getEmailQuota(db, now),
    db
      .select({
        id: emailLog.id,
        toEmail: emailLog.toEmail,
        toName: recipientName,
        subject: emailLog.subject,
        template: emailLog.template,
        createdAt: emailLog.createdAt,
        position: ranked.position,
      })
      .from(ranked)
      .innerJoin(emailLog, eq(emailLog.id, ranked.id))
      .leftJoin(users, eq(users.id, emailLog.toUserId))
      .leftJoin(contacts, eq(contacts.id, emailLog.contactId))
      .where(seen)
      .orderBy(asc(ranked.position))
      .limit(QUEUE_ITEMS_SHOWN),
  ])
  return {
    ...quota,
    items: rows.flatMap(({ createdAt, position, ...row }) => {
      const departure = departureOf(quota.departures, position)
      if (!departure) return []
      return [
        {
          ...row,
          createdAt: createdAt.toISOString(),
          departure,
        },
      ]
    }),
  }
}
