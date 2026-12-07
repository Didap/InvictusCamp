import { userListQuery } from '#shared/schemas/users'
import type { Paginated } from '#shared/types/api'
import type { UserListItem } from '#shared/types/users'
import { listUsers } from '../../../domain/users'

/**
 * Every account: search by name, email or family; filter by role and status; `ids` for chosen people. Out of the
 * general area only `ids`, and only the people of the areas (docs/spec.md 3.18).
 */
export default defineEventHandler(async (event): Promise<Paginated<UserListItem>> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  return listUsers(useDb(), parseQuery(event, userListQuery), admin.adminAreas)
})
