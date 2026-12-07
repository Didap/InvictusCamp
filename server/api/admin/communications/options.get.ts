import { desc } from 'drizzle-orm'
import type { CommunicationOptions } from '#shared/types/communications'
import { hasArea } from '#shared/utils/admin-areas'

/** What the composer offers: every session, the most recent first; none to the training area, which has no sessions. */
export default defineEventHandler(async (event): Promise<CommunicationOptions> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  if (!hasArea(admin.adminAreas, 'family', 'volunteer')) return { sessions: [] }
  const { campSessions } = tables
  const sessions = await useDb()
    .select({
      id: campSessions.id,
      title: campSessions.title,
      startDate: campSessions.startDate,
      endDate: campSessions.endDate,
      status: campSessions.status,
    })
    .from(campSessions)
    .orderBy(desc(campSessions.startDate))
  return { sessions }
})
