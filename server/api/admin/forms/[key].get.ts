import { getForm } from '#server/domain/questionnaires'
import { formKeySchema } from '#shared/schemas/questionnaires'
import type { FormDto } from '#shared/types/forms'

/** A form of the families as it is now, for its editor. */
export default defineEventHandler(async (event): Promise<FormDto> => {
  await requireAdmin(event)
  const key = formKeySchema.safeParse(getRouterParam(event, 'key'))
  if (!key.success) throw createError({ statusCode: 404, message: 'Modulo non trovato' })
  return getForm(useDb(), key.data)
})
