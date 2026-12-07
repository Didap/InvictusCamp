import { deleteLodging } from '../../../domain/lodgings'

/**
 * Deletes a lodging and its photos; the families placed in it in an open session are left without one. Refused when
 * a completed session has it in its layout.
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general')
  const id = requireUuidParam(event, 'id')
  const { storageKeys } = await useDb().transaction(tx =>
    deleteLodging(tx, id, { userId: admin.id, ip: clientIp(event) }),
  )
  await removeFileBytes(storageKeys)
  return { ok: true }
})
