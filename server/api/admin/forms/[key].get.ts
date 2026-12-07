import { formArea } from '#shared/utils/admin-areas'
import { getForm } from '#server/domain/questionnaires'
import { formKeySchema } from '#shared/schemas/questionnaires'
import type { FormDto } from '#shared/types/forms'
import { requireArea } from '../../../domain/admin-areas'

/**
 * A form as it is now, for its editor: to the area that changes it (formArea), and the two sheets to Formazione too,
 * for «Risposta della scheda» (docs/spec.md 3.18, §11).
 */
export default defineEventHandler(async (event): Promise<FormDto> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  const key = formKeySchema.safeParse(getRouterParam(event, 'key'))
  if (!key.success) throw createError({ statusCode: 404, message: 'Modulo non trovato' })
  const sheet = key.data === 'staff' || key.data === 'volunteer'
  requireArea(admin.adminAreas, formArea(key.data), ...(sheet ? (['training'] as const) : []))
  return getForm(useDb(), key.data)
})
