import type { RemindResult } from '#shared/types/documents'
import { emailQuotaResetTime } from '~~/server/domain/email-quota'
import { resendSelfSignedRelease } from '~~/server/domain/releases'

/**
 * «Manda di nuovo il link»: one email to who signs their own release without an account, with the same link as the
 * first (an access link: with the daily email limit reached it waits in the queue, and `later` says when it leaves).
 * At most 3 an hour for each request.
 */
export default defineEventHandler(async (event): Promise<RemindResult> => {
  const { user, family } = await requireFamily(event)
  const requestId = requireUuidParam(event, 'id')
  rateLimit(`release-link:${requestId}`, 3, 60 * 60_000)
  const ctx = await emailContext()
  const messages = await useDb().transaction(tx =>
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
  return { emails: messages.length, later: report.queued ? emailQuotaResetTime() : undefined }
})
