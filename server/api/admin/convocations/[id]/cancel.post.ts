import { cancelConvocation } from '../../../../domain/staff'
import { requireConvocationsOfAreas } from '../../../../domain/admin-areas'

/** Withdraws a convocation: a draft is removed, a sent one is cancelled with an email (spec 3.5). */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const id = requireUuidParam(event, 'id')
  const ctx = await emailContext()
  const result = await useDb().transaction(async tx => {
    await requireConvocationsOfAreas(tx, admin.adminAreas, [id])
    return cancelConvocation(tx, ctx, { id, actor: { userId: admin.id, ip: clientIp(event) } })
  })
  const report = await deliver(result.emails)
  return {
    removed: result.removed,
    emails: result.emails.length - report.disabled,
    failed: report.failed,
    queued: report.queued,
  }
})
