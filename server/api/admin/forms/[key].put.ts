import { formArea } from '#shared/utils/admin-areas'
import { saveForm } from '#server/domain/questionnaires'
import { formSaveSchema } from '#shared/schemas/questionnaires'
import type { FormDto } from '#shared/types/forms'
import { requireArea } from '../../../domain/admin-areas'

/** Saves a form of the area that changes it (formArea); 409 when someone saved after it was loaded. */
export default defineEventHandler(async (event): Promise<FormDto> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  const values = await parseBody(event, formSaveSchema)
  if (values.key !== getRouterParam(event, 'key')) throw createError({ statusCode: 404, message: 'Modulo non trovato' })
  requireArea(admin.adminAreas, formArea(values.key))
  return useDb().transaction(tx => saveForm(tx, { values, actor: { userId: admin.id, ip: clientIp(event) } }))
})
