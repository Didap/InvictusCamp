import { removeStoredBytes } from '../../../../domain/storage'
import { promoteToAdmin } from '../../../../domain/users'

/** Makes a family account an administrator: the family and its data are deleted, the sign-in stays. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event)
  const userId = requireUuidParam(event, 'id')
  const { storageKeys } = await useDb().transaction(tx =>
    promoteToAdmin(tx, userId, { userId: admin.id, ip: clientIp(event) }),
  )
  await removeStoredBytes(uploadsDir(), storageKeys).catch(error => {
    console.error('[files] file dell’account non rimossi dal disco:', error instanceof Error ? error.message : error)
  })
  return { role: 'admin' as const }
})
