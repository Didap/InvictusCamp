import type { SignatureCodeState } from '#shared/types/documents'
import { canSendAccessEmail, emailQuotaResetTime } from '~~/server/domain/email-quota'
import { devCodes, issueSignatureCode } from '~~/server/domain/signatures'

/**
 * Sends the six-digit code that confirms the signature (10 minutes, a new one after 60 seconds) to the email of the
 * account or, signing without one, of the card. With the daily email limit already reached it stops before replacing
 * the code. If the send fails after that, the previous code is gone and the person asks for a new one.
 */
export default defineEventHandler(async (event): Promise<SignatureCodeState> => {
  const requestId = requireUuidParam(event, 'id')
  const { access, rateKey } = await requireSigner(event, requestId)
  rateLimit(`signature-code:${rateKey}`, 20, 60 * 60_000)
  if (!(await canSendAccessEmail(useDb()))) {
    throw createError({
      statusCode: 503,
      message: `Abbiamo raggiunto il limite giornaliero di email. Puoi chiedere il codice dopo le ${emailQuotaResetTime()}.`,
    })
  }
  const { code, message, state } = await issueSignatureCode(useDb(), await emailContext(), { requestId, ...access })
  if (import.meta.dev) devCodes.set(requestId, code)
  const report = await deliver(message)
  if (report.failed) {
    throw createError({ statusCode: 502, message: 'Non sono riuscito a inviarti il codice. Riprova tra poco.' })
  }
  return state
})
