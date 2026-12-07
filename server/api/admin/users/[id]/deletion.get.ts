import type { AccountDeletion } from '#shared/types/users'
import { accountDeletion } from '../../../../domain/users'

/** What «Elimina l’account» would do (the account goes with its data, or they stay), for the confirmation to say. */
export default defineEventHandler(async (event): Promise<AccountDeletion> => {
  const admin = await requireAdmin(event, 'general')
  return accountDeletion(useDb(), requireUuidParam(event, 'id'), { userId: admin.id })
})
