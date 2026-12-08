import type { AccessLinkResult, DeliveryReport } from '#shared/types/communications'
import { plural } from '#shared/utils/format'

/** The sentence for an access link that waits in the queue: the day's emails are over, it leaves at `later`. */
export function linkWaitsNote(later: string): string {
  return `Oggi abbiamo finito le email che possiamo mandare: parte alle ${later}.`
}

/** «Non è arrivata?»: asks for the confirmation link of `email` again and says so. Returns when it leaves, if it waits. */
export async function resendVerification(email: string): Promise<string | undefined> {
  const { later } = await $fetch<AccessLinkResult>('/api/auth/resend-verification', { method: 'POST', body: { email } })
  if (later) notifySuccess('Link in coda', linkWaitsNote(later))
  else notifySuccess('Link inviato', `Controlla la casella di ${email}, anche nella posta indesiderata.`)
  return later
}

/** The sentence for the emails held back by a switched-off automatic email, or ''. */
export function emailsOffNote(count: number | undefined): string {
  if (!count) return ''
  return count === 1
    ? '1 email è spenta in Comunicazioni › Automatiche e non parte.'
    : `${count} email sono spente in Comunicazioni › Automatiche e non partono.`
}

/** What happened to the emails of a send, in one or two sentences for the toast; '' when nothing was sent. */
export function deliveryOutcome(report: DeliveryReport): string {
  const parts: string[] = []
  if (report.failed) {
    parts.push(`${plural(report.failed, 'email non recapitata', 'email non recapitate')}: le trovi nel registro.`)
  }
  if (report.queued) {
    parts.push(
      `${plural(report.sent + report.simulated, 'email partita', 'email partite')}, ${report.queued} in coda: partono da sole.`,
    )
  }
  if (report.disabled) parts.push(emailsOffNote(report.disabled))
  if (!parts.length && (report.sent || report.simulated)) {
    parts.push(
      report.simulated
        ? `${plural(report.simulated, 'email registrata come simulata', 'email registrate come simulate')}: in questo ambiente non partono davvero.`
        : `${plural(report.sent, 'email partita', 'email partite')}.`,
    )
  }
  return parts.join(' ')
}
