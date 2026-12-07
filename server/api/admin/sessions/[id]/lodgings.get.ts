import { sessionLodgingsOf } from '#server/domain/lodgings'
import type { SessionLodgingsDto, SessionLodgingsNamesDto } from '#shared/types/lodgings'

/** The layout and the families holding a place, with their size and needs. No health details. */
export default defineEventHandler(async (event): Promise<SessionLodgingsDto | SessionLodgingsNamesDto> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  return sessionLodgingsOf(useDb(), requireUuidParam(event, 'id'), admin.adminAreas)
})
