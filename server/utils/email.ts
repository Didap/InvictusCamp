import { Resend } from 'resend'
import type { DeliveryReport } from '#shared/types/communications'
import { unsubscribeMailPath } from '#shared/utils/routes'
import { rewriteAccessEmail } from '../domain/access-emails'
import {
  ACCESS_NOT_NEEDED,
  canSendAccessEmail,
  claimEmailSlots,
  claimQueuedEmails,
  EMAIL_OFF,
  emailQuotaResetTime,
  hasQueueWork,
  isLastMinute,
  isWaitingAccess,
  providerRefusal,
  recordDisabled,
  recordEmailOutcomes,
  recordUndelivered,
  recoverInterruptedEmails,
  type EmailOutcome,
  type EmailToSend,
  type RecordedOutcome,
} from '../domain/email-quota'
import { loadEmailSettings } from '../domain/automatic-emails'
import type { DbOrTx } from '../domain/db'
import { appLink } from '../emails/layout'
import type { EmailContext, EmailMessage } from '../emails/types'

/** After a provider problem the queue waits this long, so an outage does not burn through it. */
const QUEUE_PAUSE_MS = 10 * 60 * 1000

let resend: Resend | null = null
let queuePausedUntil = 0

/**
 * What templates need: the app's address, the key of the links of who signs without an account, and the texts and
 * switches of Comunicazioni › Automatiche read through `db` (the open transaction, when there is one). Never throws:
 * when they cannot be read the emails leave with their starting texts, as an access email must.
 */
export async function emailContext(db: DbOrTx = useDb()): Promise<EmailContext> {
  const key = await signatureLinkKey().catch((error: unknown) =>
    logEmailError('chiave dei link di firma non disponibile', error),
  )
  const app = { ...appEmailContext(), ...(key ? { signatureLinkKey: key } : {}) }
  try {
    return { ...app, ...(await loadEmailSettings(db)) }
  } catch (error) {
    logEmailError('email automatiche non lette, testi iniziali', error)
    return app
  }
}

/**
 * Before a signature code: a code cannot wait in the queue (it lasts minutes), so with the day's limit reached it
 * answers 503 and says when `then` (what they can do, «chiedere il codice») works again.
 */
export async function requireAccessEmailRoom(then: string): Promise<void> {
  if (await canSendAccessEmail(useDb())) return
  throw createError({
    statusCode: 503,
    message: `Abbiamo raggiunto il limite giornaliero di email. Puoi ${then} dopo le ${emailQuotaResetTime()}.`,
  })
}

/**
 * When an access link asked for now would leave, if the day has no more room: the time the count restarts («01:00»),
 * for the page to say so. It is the same for everyone, so it reveals nothing about the address.
 */
export async function accessEmailLater(): Promise<string | undefined> {
  return (await canSendAccessEmail(useDb())) ? undefined : emailQuotaResetTime()
}

/** The app's address and whether replies are read: for the written messages and the examples, which read no saved texts. */
export function appEmailContext(): EmailContext {
  const config = useRuntimeConfig()
  return { appUrl: config.appUrl, repliesRead: Boolean(config.emailReplyTo) }
}

export function logEmailError(label: string, error: unknown) {
  console.error(`[email] ${label}:`, error instanceof Error ? error.message : error)
}

/** The «Annulla iscrizione» mail clients show next to the sender (RFC 8058). */
function unsubscribeHeaders(appUrl: string, contactId: string): Record<string, string> {
  return {
    'List-Unsubscribe': `<${appLink({ appUrl }, unsubscribeMailPath(contactId))}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  }
}

/**
 * Hands the emails to Resend in batches of 100, each address judged on its own (`permissive`), so one
 * bad address does not stop the others. Without an API key they are "simulated" and, in development,
 * their devNote (the link or code of an access email) is printed in the console.
 */
async function dispatch(items: EmailToSend[]): Promise<EmailOutcome[]> {
  const config = useRuntimeConfig()
  if (!config.resendApiKey) {
    return items.map(item => {
      if (import.meta.dev) {
        console.info(
          `[email simulata] ${item.template} → ${item.to}: ${item.subject}${item.devNote ? `\n  ${item.devNote}` : ''}`,
        )
      }
      return { id: item.id, status: 'simulated' as const }
    })
  }
  resend ??= new Resend(config.resendApiKey)
  const outcomes: EmailOutcome[] = []
  for (let i = 0; i < items.length; i += 100) {
    const chunk = items.slice(i, i + 100)
    try {
      const { data, error } = await resend.batch.send(
        chunk.map(item => ({
          from: config.emailFrom,
          to: [item.to],
          subject: item.subject,
          html: item.html,
          text: item.text,
          ...(config.emailReplyTo ? { replyTo: config.emailReplyTo } : {}),
          ...(item.contactId ? { headers: unsubscribeHeaders(config.appUrl, item.contactId) } : {}),
        })),
        { batchValidation: 'permissive' },
      )
      if (error) {
        console.error(`[email] invio rifiutato (${chunk.length} messaggi): ${error.message}`)
        for (const item of chunk) outcomes.push(providerRefusal(item, error))
        continue
      }
      // The ids come back only for the accepted emails, in order.
      const rejected = new Map((data?.errors ?? []).map(({ index, message }) => [index, message]))
      const ids = data?.data ?? []
      let accepted = 0
      chunk.forEach((item, index) => {
        const reason = rejected.get(index)
        if (reason) outcomes.push({ id: item.id, status: 'failed', error: reason })
        else outcomes.push({ id: item.id, status: 'sent', providerId: ids[accepted++]?.id })
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error(`[email] invio non riuscito (${chunk.length} messaggi): ${message}`)
      for (const item of chunk) outcomes.push(providerRefusal(item, { message, statusCode: null }))
    }
  }
  return outcomes
}

async function record(outcomes: RecordedOutcome[]) {
  try {
    await recordEmailOutcomes(useDb(), outcomes)
  } catch (error) {
    logEmailError('registro non aggiornato', error)
  }
}

/**
 * Sends the messages within the daily limit (domain/email-quota) and records every one in email_log:
 * what does not fit waits in the queue (an access link too, written again when it leaves), a signature code over the
 * limit is recorded as failed, an email switched off in Comunicazioni › Automatiche is recorded as disabled. Never
 * throws. Call it after the transaction that produced the messages has committed.
 */
export async function deliver(input: EmailMessage | EmailMessage[]): Promise<DeliveryReport> {
  const all = Array.isArray(input) ? input : [input]
  const off = all.filter(message => message.switchedOff)
  const messages = all.filter(message => !message.switchedOff)
  const report: DeliveryReport = { sent: 0, failed: 0, simulated: 0, queued: 0, disabled: off.length }
  if (off.length) await recordDisabled(useDb(), off).catch(error => logEmailError('registro non aggiornato', error))
  if (!messages.length) return report

  let claim: Awaited<ReturnType<typeof claimEmailSlots>>
  try {
    claim = await claimEmailSlots(useDb(), messages)
  } catch (error) {
    // Without the count the limit cannot be guaranteed, so nothing leaves.
    logEmailError('limite non verificabile, invio annullato', error)
    report.failed = messages.length
    await recordUndelivered(useDb(), messages, 'Limite giornaliero non verificabile: email non inviata.').catch(
      failure => logEmailError('registro non aggiornato', failure),
    )
    return report
  }
  report.queued = claim.queued
  report.failed = claim.refused
  // An access link that waits leaves as soon as the count restarts: the page that asked for it says when.
  if (claim.waitingLinks) report.later = emailQuotaResetTime()
  const outcomes = await dispatch(claim.toSend)
  for (const outcome of outcomes) report[outcome.status]++
  await record(outcomes)
  return report
}

/**
 * A round of the queue, with its access emails written again with a fresh link (theirs is never stored). `closed`: the
 * access emails that do not leave now, because nobody needs them any more, their automatic email was switched off, or
 * they could not be written (back in the queue).
 */
async function rewriteAccessEmails(items: EmailToSend[]) {
  const ready: EmailToSend[] = []
  const closed: RecordedOutcome[] = []
  const db = useDb()
  let ctx: EmailContext | undefined
  for (const item of items) {
    if (!isWaitingAccess(item.template)) {
      ready.push(item)
      continue
    }
    try {
      ctx ??= await emailContext(db)
      const message = await rewriteAccessEmail(db, ctx, item)
      if (!message) closed.push({ id: item.id, status: 'withdrawn', error: ACCESS_NOT_NEEDED })
      else if (message.switchedOff) closed.push({ id: item.id, status: 'disabled', error: EMAIL_OFF })
      else ready.push({ ...message, id: item.id })
    } catch (error) {
      logEmailError('link di accesso non preparato', error)
      closed.push({ id: item.id, status: 'queued', error: 'Link non preparato: riparte al prossimo giro della coda.' })
    }
  }
  return { ready, closed }
}

/**
 * One round of the queue: closes interrupted sends, then sends what fits now. Returns how many left. A pause after a
 * provider problem never skips the 23:59 round, the only one for most of the queue.
 */
export async function drainEmailQueue(now: Date = new Date()): Promise<number> {
  const db = useDb()
  if (!(await hasQueueWork(db, now))) return 0
  await recoverInterruptedEmails(db, now)
  if (now.getTime() < queuePausedUntil && !isLastMinute(now)) return 0
  const claimed = await claimQueuedEmails(db, now)
  if (!claimed.length) return 0
  const { ready, closed } = await rewriteAccessEmails(claimed)
  const sent = await dispatch(ready)
  await record([...closed, ...sent])
  if (sent.some(outcome => outcome.status === 'queued' || outcome.uncertain)) {
    queuePausedUntil = now.getTime() + QUEUE_PAUSE_MS
  }
  return sent.filter(outcome => outcome.status === 'sent' || outcome.status === 'simulated').length
}
