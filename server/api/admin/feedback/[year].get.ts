import { isGeneral } from '#shared/utils/admin-areas'
import { feedbackYear } from '#server/domain/feedback'
import { feedbackYearParamsSchema } from '#shared/schemas/feedback'
import type { FeedbackArchive } from '#shared/types/feedback'

/**
 * A year of feedback whole (docs/spec.md 3.13): administration only. The staff part has names: the general area's, empty
 * for Famiglie (docs/spec.md 3.18).
 */
export default defineEventHandler(async (event): Promise<FeedbackArchive> => {
  const admin = await requireAdmin(event, 'general', 'family')
  const { year } = parseParams(event, feedbackYearParamsSchema)
  const archive = await feedbackYear(useDb(), year)
  return isGeneral(admin.adminAreas) ? archive : { ...archive, staff: { note: null, people: [], turns: [] } }
})
