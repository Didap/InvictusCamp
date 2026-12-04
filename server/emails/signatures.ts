// Emails of the signature flow shared by several areas: a document to sign or to read (sent by the
// documents area and by the staff area when a convocation is accepted), its reminder, the release of who signs
// their own without an account, and the one-time code that confirms a signature. Their texts live in
// shared/utils/automatic-emails.ts.
import { formatDay, surnameOf } from '../../shared/utils/format'
import { signatureLinkPath } from '../domain/signature-links'
import { automaticEmail } from './automatic'
import { appLink } from './layout'
import type { EmailContext, EmailMessage } from './types'

/** The link of a request signed without an account, with its token: an access link, so the email is `sensitive`. */
export function signatureLink(ctx: EmailContext, requestId: string): string {
  if (!ctx.signatureLinkKey) throw new Error('Manca la chiave dei link di firma nel contesto delle email')
  return appLink(ctx, signatureLinkPath(ctx.signatureLinkKey, requestId))
}

interface DocumentEmailInput {
  to: string
  toUserId: string
  firstName: string
  documentTitle: string
  requestId: string
  dueDate?: string | null
  sessionId?: string | null
  reminder?: boolean
}

/** The email of a request, by what it asks: [first email, reminder]. */
const REQUEST_KEYS = {
  sign: ['signature.request', 'signature.reminder'],
  read: ['document.read', 'document.read_reminder'],
} as const

/** A document to read or to sign, or its reminder: the link opens the request. */
export function documentRequestEmail(
  ctx: EmailContext,
  input: DocumentEmailInput & { requiresSignature: boolean },
): EmailMessage {
  const sign = input.requiresSignature
  const key = REQUEST_KEYS[sign ? 'sign' : 'read'][input.reminder ? 1 : 0]
  // What is read may be a link.
  const details = [{ label: sign ? 'Documento' : 'Da leggere', value: input.documentTitle }]
  if (input.dueDate) {
    details.push({ label: sign ? 'Da firmare entro' : 'Da leggere entro', value: formatDay(input.dueDate, 'long') })
  }
  return automaticEmail(ctx, key, {
    to: input.to,
    toUserId: input.toUserId,
    values: { nome: input.firstName, documento: input.documentTitle },
    details,
    actionUrl: appLink(ctx, `/firma/${input.requestId}`),
    sessionId: input.sessionId ?? null,
  })
}

/**
 * To who signs their own release without an account (docs/spec.md 3.8), or its reminder: the family that takes part
 * and the link that opens the release, the same each time. No health data.
 */
export function selfReleaseEmail(
  ctx: EmailContext,
  input: Omit<DocumentEmailInput, 'toUserId'> & { familyName: string },
): EmailMessage {
  const url = signatureLink(ctx, input.requestId)
  const details = [{ label: 'Documento', value: input.documentTitle }]
  if (input.dueDate) details.push({ label: 'Da firmare entro', value: formatDay(input.dueDate, 'long') })
  return automaticEmail(ctx, input.reminder ? 'release.self_reminder' : 'release.self', {
    to: input.to,
    toUserId: null,
    values: { nome: input.firstName, documento: input.documentTitle, famiglia: surnameOf(input.familyName) },
    details,
    actionUrl: url,
    sessionId: input.sessionId ?? null,
    sensitive: true,
    devNote: url,
  })
}

export function signatureOtpEmail(
  ctx: EmailContext,
  input: { to: string; toUserId: string | null; firstName: string; documentTitle: string; code: string },
): EmailMessage {
  return automaticEmail(ctx, 'signature.otp', {
    to: input.to,
    toUserId: input.toUserId,
    values: { nome: input.firstName, documento: input.documentTitle },
    details: [{ label: 'Codice', value: input.code }],
    sensitive: true,
    devNote: `codice ${input.code}`,
  })
}
