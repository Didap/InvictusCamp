import { convocationSendSchema } from '#shared/schemas/convocations'
import { sendConvocations } from '../../../domain/staff'

/** "Invia la convocazione": the chosen drafts are sent, one `staff.convocation` email each. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event)
  const input = await parseBody(event, convocationSendSchema)
  const ctx = await emailContext()
  const result = await useDb().transaction(tx =>
    sendConvocations(tx, ctx, { ...input, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  const report = await deliver(result.emails)
  return {
    sent: result.sent,
    skipped: result.skipped,
    failed: report.failed,
    queued: report.queued,
    disabled: report.disabled,
  }
})
