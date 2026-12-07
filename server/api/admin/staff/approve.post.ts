import { staffBulkApproveSchema } from '#shared/schemas/staff'
import { requireStaffOfTeams } from '../../../domain/admin-areas'
import { approveApplications } from '../../../domain/staff'

/**
 * Approves several applications at once: each person approved receives the outcome email after the commit. Every
 * person of a team the areas work on, otherwise 403 and nobody approved.
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const { userIds } = await parseBody(event, staffBulkApproveSchema)
  const ctx = await emailContext()
  const result = await useDb().transaction(async tx => {
    await requireStaffOfTeams(tx, admin.adminAreas, userIds)
    return approveApplications(tx, ctx, { userIds, actor: { userId: admin.id, ip: clientIp(event) } })
  })
  return { approved: result.approved, skipped: result.skipped, ...(await deliver(result.emails)) }
})
