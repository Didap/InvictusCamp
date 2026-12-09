import type { EmailTextsByKey } from '../../shared/utils/automatic-emails'
import type { AdminArea } from '../../shared/utils/constants'

/** What a template needs besides its own data. */
export interface EmailContext {
  /** Public address of the app, for links. */
  appUrl: string
  /** The texts the administration changed (Comunicazioni › Automatiche); the others use their defaults. */
  texts?: EmailTextsByKey
  /** The automatic emails switched off there: their messages come out `switchedOff`. */
  off?: ReadonlySet<string>
  /**
   * The key of the links of who signs without an account (server/domain/signature-links.ts), derived from the app's
   * secret (server/utils/signature-link.ts): needed by the emails that carry one.
   */
  signatureLinkKey?: string
  /** Emails carry a reply-to (NUXT_EMAIL_REPLY_TO): replies reach someone, so they do not say «Non rispondere». */
  repliesRead?: boolean
}

/** A rendered email, ready for deliver() (server/utils/email.ts). Domain functions return these. */
export interface EmailMessage {
  to: string
  toUserId?: string | null
  /** Template key recorded in email_log, e.g. 'auth.invite', 'session.invite'. */
  template: string
  subject: string
  html: string
  text: string
  sessionId?: string | null
  communicationId?: string | null
  /** A message to a contact of the «Anagrafica»: it can unsubscribe, and the message waits behind the others. */
  contactId?: string | null
  /**
   * The area of the administration whose log shows it (docs/spec.md 3.18, R6): a message's own, `family` for the
   * emails of the families and of who signs a release without an account. Without it deliver() logs the area of the
   * account it goes to, as it is when it leaves (server/domain/admin-areas.ts, emailArea).
   */
  area?: AdminArea
  /** Carries an access link or a code: its HTML is not kept in email_log. */
  sensitive?: boolean
  /** The release an email to who signs it without an account opens: what writes it again if it waits in the queue. */
  signatureRequestId?: string | null
  /** Printed in the dev console when the email is simulated (the link or code of an access email). */
  devNote?: string
  /** Its automatic email is switched off: deliver() records it as disabled and does not send it. */
  switchedOff?: boolean
}
