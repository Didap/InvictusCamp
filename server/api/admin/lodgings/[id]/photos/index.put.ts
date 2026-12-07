import { lodgingPhotoOrderSchema } from '#shared/schemas/lodgings'
import type { LodgingPhoto } from '#shared/types/lodgings'
import { orderLodgingPhotos } from '#server/domain/lodging-photos'

/** Puts the photos of a lodging in a new order (all of them); returns them in that order. */
export default defineEventHandler(async (event): Promise<LodgingPhoto[]> => {
  await requireAdmin(event, 'general')
  const lodgingId = requireUuidParam(event, 'id')
  const { order } = await parseBody(event, lodgingPhotoOrderSchema)
  return useDb().transaction(tx => orderLodgingPhotos(tx, { lodgingId, order }))
})
