// The daily limit on outgoing email: at most 100 a day, the quota of Resend's free plan. Resend counts a
// UTC day, so the count restarts at 01:00 Italian time (02:00 in summer). Ordinary emails use the first
// 80; over that they wait in the queue (email_log, status `queued`) and leave by themselves, in order.
// The last 20 are kept for access emails (links, codes), which expire and so never wait. At 23:59 Italian
// time whatever is left goes to the queue. A row counts against the limit from the moment it has `sent_at`.
// The messages to the contacts of the «Anagrafica» (`contact_id`) come last and by day use only the first 50,
// so a list of hundreds, which takes days, never holds up an invitation or a document to sign; at 23:59 they
// go up to 80.
import { randomUUID } from 'node:crypto'
import { and, asc, eq, gte, inArray, isNotNull, like, lt, or, sql, type SQL } from 'drizzle-orm'
import type { EmailDeparture, EmailQueueOverview, EmailQuotaSummary } from '../../shared/types/communications'
import {
  EMAIL_DAILY_LIMIT,
  EMAIL_MAILING_LAST_LIMIT,
  EMAIL_MAILING_LIMIT,
  EMAIL_ORDINARY_LIMIT,
  EMAIL_QUEUE_END_HOUR,
  EMAIL_QUEUE_START_HOUR,
  TIME_ZONE,
  type EmailStatus,
} from '../../shared/utils/constants'
import { addDays, todayIso } from '../../shared/utils/dates'
import { contacts, emailLog, mailingOptOuts, users } from '../db/schema'
import type { EmailMessage } from '../emails/types'
import { emailArea } from './admin-areas'
import type { Db, DbOrTx, Tx } from './db'

const QUEUE_ITEMS_SHOWN = 100
const isMailing = isNotNull(emailLog.contactId)
const QUEUE_ORDER = [asc(isMailing), asc(emailLog.createdAt), asc(emailLog.id)]
const INTERRUPTED_AFTER_MS = 15 * 60 * 1000

const INTERRUPTED = 'Invio interrotto: l’email potrebbe essere partita, controlla prima di rimandarla.'
const ACCOUNT_DISABLED = 'Account eliminato mentre l’email era in coda: non è partita.'
const UNSUBSCRIBED = 'Il contatto ha chiesto di non ricevere messaggi mentre l’email era in coda: non è partita.'
const CONTACT_DELETED = 'Contatto eliminato mentre l’email era in coda: non è partita.'
const WITHDRAWN = 'Ritirata prima di partire: non è stata inviata.'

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

/**
 * What a provider error means for one email. No status code: the answer was lost and it may have left.
 * A temporary problem (quota, key, outage) puts an ordinary email back in the queue; anything else is a
 * refusal of that email. Access emails expire, so they never go back.
 */
export function providerRefusal(
  item: EmailToSend,
  error: { message: string; statusCode: number | null },
): EmailOutcome {
  const { id } = item
  if (error.statusCode === null) return { id, status: 'failed', error: error.message, uncertain: true }
  const temporary = [401, 403, 429].includes(error.statusCode) || error.statusCode >= 500
  return { id, status: temporary && !item.sensitive ? 'queued' : 'failed', error: error.message }
}

function romeClock(now: Date) {
  const [hour = 0, minute = 0] = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(now)
    .split(':')
    .map(Number)
  return { hour, minute }
}

const isLastMinute = ({ hour, minute }: { hour: number; minute: number }) => hour === 23 && minute === 59

/** How far the day's count may go, for the ordinary emails and for the mailing ones. */
interface Ceilings {
  ordinary: number
  mailing: number
}
const BY_DAY: Ceilings = { ordinary: EMAIL_ORDINARY_LIMIT, mailing: EMAIL_MAILING_LIMIT }
const LAST_MINUTE: Ceilings = { ordinary: EMAIL_DAILY_LIMIT, mailing: EMAIL_MAILING_LAST_LIMIT }

/** The ceilings of the emails that leave at once: none behind a queue that comes before them. */
const directCeilings = (queue: QueueSize): Ceilings => ({
  ordinary: queue.ordinary ? 0 : BY_DAY.ordinary,
  mailing: queue.ordinary + queue.mailing ? 0 : BY_DAY.mailing,
})

/** The ceilings of the queue at this moment; null while it is closed. */
function queueCeilings(now: Date): Ceilings | null {
  const clock = romeClock(now)
  if (isLastMinute(clock)) return LAST_MINUTE
  return clock.hour >= EMAIL_QUEUE_START_HOUR && clock.hour < EMAIL_QUEUE_END_HOUR ? BY_DAY : null
}

/** How many of a queue leave under the ceilings: the ordinary first, then the mailing if there is room left. */
function roomFor(queue: QueueSize, used: number, ceilings: Ceilings): QueueSize {
  const ordinary = Math.min(queue.ordinary, Math.max(0, ceilings.ordinary - used))
  const mailing = Math.min(queue.mailing, Math.max(0, ceilings.mailing - used - ordinary))
  return { ordinary, mailing }
}

/** The start of Resend's quota day, which is a UTC calendar day. */
function quotaDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

/** When the count restarts, in Italian time: "01:00", or "02:00" in summer. */
export function emailQuotaResetTime(now: Date = new Date()): string {
  const nextDay = new Date(quotaDayStart(now).getTime() + 24 * 60 * 60 * 1000)
  return new Intl.DateTimeFormat('it-IT', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(nextDay)
}

async function usedToday(db: DbOrTx, now: Date): Promise<number> {
  return db.$count(emailLog, gte(emailLog.sentAt, quotaDayStart(now)))
}

/** The emails waiting in the queue; `seen`: only those an area reads. */
export async function queuedCount(db: DbOrTx, seen?: SQL): Promise<number> {
  return db.$count(emailLog, and(eq(emailLog.status, 'queued'), seen))
}

/** How many emails wait, of each kind. */
export interface QueueSize {
  ordinary: number
  mailing: number
}

async function queueSize(db: DbOrTx): Promise<QueueSize> {
  const [row] = await db
    .select({
      ordinary: sql<number>`count(*) filter (where not ${isMailing})`.mapWith(Number),
      mailing: sql<number>`count(*) filter (where ${isMailing})`.mapWith(Number),
    })
    .from(emailLog)
    .where(eq(emailLog.status, 'queued'))
  return row!
}

/** Whether a round of the queue has anything to do. */
export async function hasQueueWork(db: DbOrTx): Promise<boolean> {
  const [row] = await db
    .select({ id: emailLog.id })
    .from(emailLog)
    .where(inArray(emailLog.status, ['queued', 'sending']))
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
})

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
 * Decides the fate of new messages and records them: `toSend` have their place in today's limit,
 * the others wait in the queue (behind the emails already there that come before them), or are refused when they are access
 * emails and the day is full.
 */
export async function claimEmailSlots(db: Db, messages: EmailMessage[], now: Date = new Date()) {
  return db.transaction(async tx => {
    await lockQuota(tx)
    const [before, queue, kept] = await Promise.all([usedToday(tx, now), queueSize(tx), keptContacts(tx, messages)])
    let used = before
    const direct = directCeilings(queue)
    const plan = messages.map(message => {
      if (message.contactId && !kept.has(message.contactId)) {
        return { id: randomUUID(), message: { ...message, contactId: null }, status: 'withdrawn' as EmailStatus }
      }
      const ceiling = message.sensitive ? EMAIL_DAILY_LIMIT : direct[message.contactId ? 'mailing' : 'ordinary']
      let status: EmailStatus = message.sensitive ? 'failed' : 'queued'
      if (used < ceiling) {
        used++
        status = 'sending'
      }
      return { id: randomUUID(), message, status }
    })
    const errors: Partial<Record<EmailStatus, string>> = {
      failed: `Limite di ${EMAIL_DAILY_LIMIT} email al giorno raggiunto: il conteggio riparte alle ${emailQuotaResetTime(now)}.`,
      withdrawn: CONTACT_DELETED,
    }
    for (const part of chunks(plan)) {
      await tx.insert(emailLog).values(
        part.map(({ id, message, status }) => ({
          ...logColumns(message),
          id,
          textBody: message.sensitive || status === 'withdrawn' ? null : message.text,
          status,
          error: errors[status] ?? null,
          sentAt: status === 'sending' ? now : null,
        })),
      )
    }
    const toSend: EmailToSend[] = plan
      .filter(item => item.status === 'sending')
      .map(({ id, message }) => ({ ...message, id }))
    return {
      toSend,
      queued: plan.filter(item => item.status === 'queued').length,
      refused: plan.filter(item => item.status === 'failed').length,
    }
  })
}

/** Takes the oldest queued emails that fit now. They go to the current address of the contact or of the account. */
export async function claimQueuedEmails(db: Db, now: Date = new Date()): Promise<EmailToSend[]> {
  const ceilings = queueCeilings(now)
  if (!ceilings) return []
  return db.transaction(async tx => {
    await lockQuota(tx)
    const [queue, used] = await Promise.all([queueSize(tx), usedToday(tx, now)])
    const room = roomFor(queue, used, ceilings)
    if (!room.ordinary && !room.mailing) return []
    const rows = await tx
      .select({
        id: emailLog.id,
        toEmail: emailLog.toEmail,
        contactId: emailLog.contactId,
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
      .limit(room.ordinary + room.mailing)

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
      contactId: row.contactId,
      template: row.template,
      subject: row.subject,
      html: row.html ?? '',
      text: row.text ?? '',
    }))
  })
}

/**
 * Writes how each send went. Only what really left, or may have, keeps its place in the limit: a
 * refused or simulated email gives it back, and one going back to the queue keeps its text.
 */
export async function recordEmailOutcomes(db: Db, outcomes: EmailOutcome[]) {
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

/** Takes back the emails still waiting that ask to sign or read these requests: their link is in the text. */
export async function withdrawRequestEmails(db: DbOrTx, requestIds: readonly string[]): Promise<void> {
  if (!requestIds.length) return
  await db
    .update(emailLog)
    .set({ status: 'withdrawn', error: WITHDRAWN, textBody: null })
    .where(and(eq(emailLog.status, 'queued'), or(...requestIds.map(id => like(emailLog.textBody, `%/firma/${id}%`)))))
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

/** When a queue of this size is expected to leave, assuming no other email takes a place. */
export function planDepartures(queue: QueueSize, used: number, now: Date): EmailQuotaSummary['departures'] {
  const today = todayIso(now)
  const clock = romeClock(now)
  const plan: EmailQuotaSummary['departures'] = []
  let left = { ...queue }
  // Just after midnight Resend is still on yesterday's day: today's places are all free.
  let spent = today === now.toISOString().slice(0, 10) ? used : 0
  // The mailing emails leave only once the ordinary are over, so the departures stay in the order of the queue.
  const take = (day: string, time: EmailDeparture['time'], ceilings: Ceilings) => {
    const { ordinary, mailing } = roomFor(left, spent, ceilings)
    const size = ordinary + mailing
    if (!size) return
    plan.push({ day, time, count: size })
    left = { ordinary: left.ordinary - ordinary, mailing: left.mailing - mailing }
    spent += size
  }
  if (isLastMinute(clock)) {
    take(today, 'now', LAST_MINUTE)
  } else {
    if (clock.hour < EMAIL_QUEUE_END_HOUR) {
      take(today, clock.hour < EMAIL_QUEUE_START_HOUR ? 'opening' : 'now', BY_DAY)
    }
    take(today, 'last', LAST_MINUTE)
  }
  for (let day = addDays(today, 1); left.ordinary + left.mailing > 0; day = addDays(day, 1)) {
    spent = 0
    take(day, 'opening', BY_DAY)
    take(day, 'last', LAST_MINUTE)
  }
  return plan
}

/** Today's count against the limit and the expected departures. */
export async function getEmailQuota(db: Db, now: Date = new Date()): Promise<EmailQuotaSummary> {
  const [used, queue] = await Promise.all([usedToday(db, now), queueSize(db)])
  const direct = directCeilings(queue)
  return {
    used,
    ordinaryLeft: Math.max(0, direct.ordinary - used),
    mailingLeft: Math.max(0, direct.mailing - used),
    queued: queue.ordinary + queue.mailing,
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
      position:
        sql<number>`(row_number() over (order by ${isMailing}, ${emailLog.createdAt}, ${emailLog.id}) - 1)::int`.as(
          'position',
        ),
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
