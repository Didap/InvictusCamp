import { adminFamilyExportQuerySchema } from '#shared/schemas/families'
import { familiesForExport } from '../../../domain/families'
import { familiesCsv, familiesPdf } from '../../../domain/list-export'

/**
 * The families of the list with its filters and order, as Excel (a CSV that Excel in Italian opens as it is) or PDF:
 * contacts, never health details. The export is audited, with the type of condition when it filtered the list.
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family')
  const { format, ...query } = parseQuery(event, adminFamilyExportQuerySchema)
  const rows = await familiesForExport(useDb(), query)
  const file = format === 'pdf' ? await familiesPdf(rows, query) : familiesCsv(rows)
  await audit(event, {
    actorUserId: admin.id,
    action: 'family.export',
    entityType: 'family',
    data: { format, count: rows.length, ...(query.condition ? { condition: query.condition } : {}) },
  })
  return 'csv' in file ? sendCsv(event, file) : sendPdf(event, file)
})
