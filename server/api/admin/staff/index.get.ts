import { CONTRACT_QUESTION } from '#shared/content/staff-form'
import { staffListQuerySchema } from '#shared/schemas/staff'
import type { StaffListItem, StaffTrainingItem } from '#shared/types/staff'
import { outsideAreas, staffListAccess } from '../../../domain/admin-areas'
import { staffList, staffTrainingList } from '../../../domain/staff'

/**
 * The staff accounts with their application, ?team= one team (the lists /admin/staff and /admin/v-team);
 * the page applies tabs, search and the filters. With ?sessionId= each person says whether they can come
 * to that session; with ?question=&answer= only who answers so in the sheet of the team (400 on a health
 * question, or one the form does not ask). V-team reads only its team; Formazione its reduced view of both
 * (docs/spec.md 3.18, §8), without the filters on what it does not see.
 */
export default defineEventHandler(async (event): Promise<StaffListItem[] | StaffTrainingItem[]> => {
  const admin = await requireAdmin(event, 'general', 'volunteer', 'training')
  const query = parseQuery(event, staffListQuerySchema)
  const db = useDb()
  const { access, team } = staffListAccess(admin.adminAreas, query.team)
  const sheet = 'sheet' in query ? query.sheet : undefined
  if (access === 'full') return staffList(db, 'sheet' in query ? query : { ...query, team })
  // The training view: no availability, never the contract formula (R11, a filter on a hidden field is a 403).
  if (query.sessionId || sheet?.question === CONTRACT_QUESTION) throw outsideAreas()
  return staffTrainingList(db, { team, sheet })
})
