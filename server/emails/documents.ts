// Emails of the documents area: the confirmation of a completed signature (a document to read or to sign
// lives in ./signatures.ts). Its texts live in shared/utils/automatic-emails.ts.
import { formatDateTime } from '../../shared/utils/format'
import { automaticEmail } from './automatic'
import { appLink } from './layout'
import { signatureLink } from './signatures'
import type { EmailContext, EmailMessage } from './types'

/** The signature done; who signed without an account gets back the link of their release (an access link). */
export function signatureSignedEmail(
  ctx: EmailContext,
  input: {
    to: string
    toUserId: string | null
    firstName: string
    documentTitle: string
    requestId: string
    /** Signed without an account, by the link of the email. */
    withoutAccount?: boolean
    signedAt: Date
    sessionId?: string | null
  },
): EmailMessage {
  return automaticEmail(ctx, 'signature.signed', {
    to: input.to,
    toUserId: input.toUserId,
    // Without an account, who signs their own release: of the families' area (docs/spec.md 3.18).
    ...(input.withoutAccount ? { area: 'family' as const } : {}),
    values: { nome: input.firstName, documento: input.documentTitle },
    details: [
      { label: 'Documento', value: input.documentTitle },
      { label: 'Firmato il', value: formatDateTime(input.signedAt) },
    ],
    actionUrl: input.withoutAccount ? signatureLink(ctx, input.requestId) : appLink(ctx, `/firma/${input.requestId}`),
    sessionId: input.sessionId ?? null,
    sensitive: input.withoutAccount,
  })
}
