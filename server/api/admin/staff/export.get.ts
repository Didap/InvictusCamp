import { todayIso } from '#shared/utils/dates'
import { staffExportQuerySchema } from '#shared/schemas/staff'
import { requireTrainingFilters, staffListAccess } from '../../../domain/admin-areas'
import { staffCsv, staffForExport, staffPdf } from '../../../domain/list-export'

/**
 * The list of a team with the tab and the filters of the page, as Excel (a CSV that Excel in Italian opens as it is)
 * or PDF: contacts, age and roles, never the «Valutazione», notes or health data. The export is audited. Formazione
 * exports its view: approved and inactive people, contacts only (docs/spec.md 3.18, §8).
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer', 'training')
  const { format, ...query } = parseQuery(event, staffExportQuerySchema)
  const { access } = staffListAccess(admin.adminAreas, query.team)
  // The training view: its people and columns only.
  if (access === 'training') requireTrainingFilters(query)
  const list = await staffForExport(useDb(), query, todayIso(), access)
  const file = format === 'pdf' ? await staffPdf(list) : staffCsv(list)
  await audit(event, {
    actorUserId: admin.id,
    action: 'staff.export',
    entityType: 'user',
    data: { format, team: query.team, count: list.people.length },
  })
  return 'csv' in file ? sendCsv(event, file) : sendPdf(event, file)
})
