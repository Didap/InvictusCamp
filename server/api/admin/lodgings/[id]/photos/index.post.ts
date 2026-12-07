import { LODGING_PHOTO_TYPES } from '#shared/schemas/lodgings'
import type { LodgingPhoto } from '#shared/types/lodgings'
import { addLodgingPhoto } from '#server/domain/lodging-photos'

/** The photos of the lodgings come many at once: their own count of uploads per hour. */
const PHOTO_UPLOADS = { name: 'lodging-photo', perHour: 300 }

/** Adds a photo, JPG or PNG, after the others (multipart, field `file`); returns the photos in their order. */
export default defineEventHandler(async (event): Promise<LodgingPhoto[]> => {
  const admin = await requireAdmin(event, 'general')
  const lodgingId = requireUuidParam(event, 'id')
  const upload = await readUpload(event, { accept: LODGING_PHOTO_TYPES, limit: PHOTO_UPLOADS })
  return useDb().transaction(tx =>
    addLodgingPhoto(tx, uploadsDir(), {
      lodgingId,
      data: upload.data,
      filename: upload.filename,
      mimeType: upload.mimeType,
      actor: { userId: admin.id, ip: clientIp(event) },
    }),
  )
})
