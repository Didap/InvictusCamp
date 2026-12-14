import type { FamilyTagDto } from '#shared/types/families'
import { listFamilyTags } from '../../../../domain/family-tags'

/** The tags of the families in their order, with how many families have each. */
export default defineEventHandler(async (event): Promise<FamilyTagDto[]> => {
  await requireAdmin(event, 'general', 'family')
  return listFamilyTags(useDb())
})
