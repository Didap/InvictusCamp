import type { LodgingPhoto } from '#shared/types/lodgings'
import { lodgingPhotosOf } from '#server/domain/lodging-photos'

/** The photos of a lodging, in the order the families see them. */
export default defineEventHandler(async (event): Promise<LodgingPhoto[]> => {
  await requireAdmin(event, 'general')
  return lodgingPhotosOf(useDb(), requireUuidParam(event, 'id'))
})
