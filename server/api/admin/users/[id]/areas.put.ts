import { adminAreasSchema } from '#shared/schemas/users'
import type { AdminArea } from '#shared/utils/constants'
import { setAdminAreas } from '../../../../domain/users'

/**
 * «Cambia le aree» (docs/spec.md 3.18, §12): the areas an admin works in, from their next request. Never without an
 * active admin of the general area (409). No email; audited.
 */
export default defineEventHandler(async (event): Promise<{ adminAreas: AdminArea[] }> => {
  const admin = await requireAdmin(event, 'general')
  const userId = requireUuidParam(event, 'id')
  const { adminAreas } = await parseBody(event, adminAreasSchema)
  const saved = await useDb().transaction(tx =>
    setAdminAreas(tx, userId, adminAreas, { userId: admin.id, ip: clientIp(event) }),
  )
  return { adminAreas: saved }
})
