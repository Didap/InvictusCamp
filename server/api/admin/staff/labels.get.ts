import { staffLabels } from '../../../domain/staff-labels'

/**
 * The roles of staff and v-team and the tags of the «Valutazione», with how many people have each: of the teams the
 * areas work on (V-team: its roles, the tags counted on the v-team).
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  return staffLabels(useDb(), admin.adminAreas)
})
