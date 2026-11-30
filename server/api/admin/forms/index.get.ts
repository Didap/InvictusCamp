import { listForms } from '#server/domain/questionnaires'
import type { FormListItem } from '#shared/types/forms'

/** The forms of the families the administration builds. */
export default defineEventHandler(async (event): Promise<FormListItem[]> => {
  await requireAdmin(event)
  return listForms(useDb())
})
