import { sessionStaffQuerySchema } from '#shared/schemas/staff'
import { sessionStaffData } from '../../../domain/staff'

/**
 * The Staff tab of a session: convocations with contract state, and the approved staff to add; of the teams the areas
 * work on (the V-team tab for V-team).
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const { sessionId } = parseQuery(event, sessionStaffQuerySchema)
  return sessionStaffData(useDb(), sessionId, admin.adminAreas)
})
