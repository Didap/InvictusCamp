import { CONTRACT_QUESTION } from '#shared/content/staff-form'
import { staffExportQuerySchema } from '#shared/schemas/staff'
import { outsideAreas, staffListAccess } from '../../../domain/admin-areas'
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
  // The training view: its people and columns only, a filter on what it does not see is a 403 (R11).
  if (
    access === 'training' &&
    (query.tab === 'review' || query.role || query.age || query.availability || query.question === CONTRACT_QUESTION)
  ) {
    throw outsideAreas()
  }
  const list = await staffForExport(useDb(), query, undefined, access)
  const file = format === 'pdf' ? await staffPdf(list) : staffCsv(list)
  await audit(event, {
    actorUserId: admin.id,
    action: 'staff.export',
    entityType: 'user',
    data: { format, team: query.team, count: list.people.length },
  })
  return 'csv' in file ? sendCsv(event, file) : sendPdf(event, file)
})
