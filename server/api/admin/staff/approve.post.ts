import { staffBulkApproveSchema } from '#shared/schemas/staff'
import { approveApplications } from '../../../domain/staff'

/** Approves several applications at once: each person approved receives the outcome email after the commit. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event)
  const { userIds } = await parseBody(event, staffBulkApproveSchema)
  const ctx = await emailContext()
  const result = await useDb().transaction(tx =>
    approveApplications(tx, ctx, { userIds, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  return { approved: result.approved, skipped: result.skipped, ...(await deliver(result.emails)) }
})
