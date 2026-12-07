import type { LodgingPhoto } from '#shared/types/lodgings'
import { removeLodgingPhoto } from '#server/domain/lodging-photos'

/** Removes a photo of a lodging, its file too (the bytes once the transaction is committed). */
export default defineEventHandler(async (event): Promise<LodgingPhoto[]> => {
  const admin = await requireAdmin(event, 'general')
  const lodgingId = requireUuidParam(event, 'id')
  const photoId = requireUuidParam(event, 'photoId')
  const { photos, storageKeys } = await useDb().transaction(tx =>
    removeLodgingPhoto(tx, { lodgingId, photoId, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  await removeFileBytes(storageKeys)
  return photos
})
