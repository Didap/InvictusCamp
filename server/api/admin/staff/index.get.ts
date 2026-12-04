import { staffListQuerySchema } from '#shared/schemas/staff'
import { staffList } from '../../../domain/staff'

/**
 * The staff accounts with their application, ?team= one team (the lists /admin/staff and /admin/v-team);
 * the page applies tabs, search and the filters. With ?sessionId= each person says whether they can come
 * to that session; with ?question=&answer= only who answers so in the sheet of the team (400 on a health
 * question, or one the form does not ask).
 */
export default defineEventHandler(async event => {
  await requireAdmin(event)
  return staffList(useDb(), parseQuery(event, staffListQuerySchema))
})
