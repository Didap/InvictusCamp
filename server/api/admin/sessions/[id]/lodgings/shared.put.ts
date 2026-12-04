import { sessionLodgingsOf, shareLodgings } from '#server/domain/lodgings'
import { lodgingsSharedSchema } from '#shared/schemas/lodgings'
import type { SessionLodgingsDto } from '#shared/types/lodgings'

/** Shows the families of the session their lodging, with its photos, or hides it again; returns the tab. No email. */
export default defineEventHandler(async (event): Promise<SessionLodgingsDto> => {
  const admin = await requireAdmin(event)
  const sessionId = requireUuidParam(event, 'id')
  const { shared } = await parseBody(event, lodgingsSharedSchema)
  await useDb().transaction(tx =>
    shareLodgings(tx, { sessionId, shared, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  return sessionLodgingsOf(useDb(), sessionId)
})
