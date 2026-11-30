import { formView, getForm } from '#server/domain/questionnaires'
import type { FormView } from '#shared/types/forms'

/** The questions of «Dati della famiglia», as the administration set them, with their revision. */
export default defineEventHandler(async (event): Promise<FormView> => {
  await requireFamily(event)
  return formView(await getForm(useDb(), 'family'))
})
