import { canSendAccessEmail, emailQuotaResetTime } from '~~/server/domain/email-quota'
import { resendSelfSignedRelease } from '~~/server/domain/releases'

/**
 * «Manda di nuovo il link»: one email to who signs their own release without an account, with the same link as the
 * first (an access link: with the daily email limit reached it does not leave). At most 3 an hour for each request.
 */
export default defineEventHandler(async event => {
  const { user, family } = await requireFamily(event)
  const requestId = requireUuidParam(event, 'id')
  rateLimit(`release-link:${requestId}`, 3, 60 * 60_000)
  const db = useDb()
  if (!(await canSendAccessEmail(db))) {
    throw createError({
      statusCode: 503,
      message: `Abbiamo raggiunto il limite giornaliero di email. Puoi mandare il link dopo le ${emailQuotaResetTime()}.`,
    })
  }
  const ctx = await emailContext()
  const messages = await db.transaction(tx =>
    resendSelfSignedRelease(tx, ctx, {
      familyId: family.id,
      requestId,
      actor: { userId: user.id, ip: clientIp(event) },
    }),
  )
  const report = await deliver(messages)
  if (report.failed) {
    throw createError({ statusCode: 502, message: 'Non sono riuscito a mandare l’email. Riprova tra poco.' })
  }
  return { emails: messages.length }
})
