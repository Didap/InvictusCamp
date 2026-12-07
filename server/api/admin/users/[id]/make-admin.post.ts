import { makeAdminSchema } from '#shared/schemas/users'
import { promoteToAdmin } from '../../../../domain/users'

/**
 * Makes a family account an administrator, in the areas chosen (the general one when none is): the family and its data
 * are deleted, the sign-in stays.
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general')
  const userId = requireUuidParam(event, 'id')
  const { adminAreas } = await parseBody(event, makeAdminSchema)
  const { storageKeys } = await useDb().transaction(tx =>
    promoteToAdmin(tx, userId, { userId: admin.id, ip: clientIp(event) }, adminAreas),
  )
  await removeFileBytes(storageKeys)
  return { role: 'admin' as const }
})
