import { staffExportQuerySchema } from '#shared/schemas/staff'
import { staffCsv, staffForExport, staffPdf } from '../../../domain/list-export'

/**
 * The list of a team with the tab and the filters of the page, as Excel (a CSV that Excel in Italian opens as it is)
 * or PDF: contacts, age and roles, never the «Valutazione», notes or health data. The export is audited.
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event)
  const { format, ...query } = parseQuery(event, staffExportQuerySchema)
  const list = await staffForExport(useDb(), query)
  const file = format === 'pdf' ? await staffPdf(list) : staffCsv(list)
  await audit(event, {
    actorUserId: admin.id,
    action: 'staff.export',
    entityType: 'user',
    data: { format, team: query.team, count: list.people.length },
  })
  return 'csv' in file ? sendCsv(event, file) : sendPdf(event, file)
})
