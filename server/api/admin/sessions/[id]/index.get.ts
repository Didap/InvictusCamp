import { getSessionDetail } from '#server/domain/sessions'
import type { SessionDetail } from '#shared/types/sessions'

/**
 * One session: facts, places, staff, and the valid moves with the emails each would send: those the areas make, the
 * internal notes to the general area and Famiglie only (docs/spec.md 3.18, §4).
 */
export default defineEventHandler(async (event): Promise<SessionDetail> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  return getSessionDetail(useDb(), requireUuidParam(event, 'id'), admin.adminAreas)
})
