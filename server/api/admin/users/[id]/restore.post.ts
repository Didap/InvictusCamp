import { restoreUser } from '../../../../domain/users'

/** Restores a deleted account: it signs in again (or waits for a new invitation) and is back in the lists. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general')
  const userId = requireUuidParam(event, 'id')
  const user = await useDb().transaction(tx => restoreUser(tx, userId, { userId: admin.id, ip: clientIp(event) }))
  return { status: user.status }
})
