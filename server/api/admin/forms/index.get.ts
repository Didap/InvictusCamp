import { formArea, hasArea } from '#shared/utils/admin-areas'
import { listForms } from '#server/domain/questionnaires'
import type { FormListItem } from '#shared/types/forms'

/** The forms the administration builds: those the areas change (formArea, docs/spec.md 3.18). */
export default defineEventHandler(async (event): Promise<FormListItem[]> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  const forms = await listForms(useDb())
  return forms.filter(form => hasArea(admin.adminAreas, formArea(form.key)))
})
