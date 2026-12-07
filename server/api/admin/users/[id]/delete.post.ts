import { deleteUserSchema } from '#shared/schemas/users'
import { deleteUser } from '../../../../domain/users'

/** Deletes an account (never your own): erased with its data when nothing is to be kept, else out of every list. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general')
  const userId = requireUuidParam(event, 'id')
  const input = await parseBody(event, deleteUserSchema)
  const ctx = await emailContext()
  const { erased, messages } = await useDb().transaction(tx =>
    deleteUser(tx, ctx, userId, input, { userId: admin.id, ip: clientIp(event) }),
  )
  await deliver(messages)
  return { erased }
})
