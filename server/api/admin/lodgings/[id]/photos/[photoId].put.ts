import { lodgingPhotoSchema } from '#shared/schemas/lodgings'
import type { LodgingPhoto } from '#shared/types/lodgings'
import { captionLodgingPhoto } from '#server/domain/lodging-photos'

/** Changes the caption of a photo (empty takes it away); returns the photos in their order. */
export default defineEventHandler(async (event): Promise<LodgingPhoto[]> => {
  await requireAdmin(event, 'general')
  const lodgingId = requireUuidParam(event, 'id')
  const photoId = requireUuidParam(event, 'photoId')
  const { caption } = await parseBody(event, lodgingPhotoSchema)
  return captionLodgingPhoto(useDb(), { lodgingId, photoId, caption })
})
