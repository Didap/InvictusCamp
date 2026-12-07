import type { EmailQueueOverview } from '#shared/types/communications'
import { emailsOfAreas } from '../../../domain/admin-areas'
import { getEmailQueue } from '../../../domain/email-quota'

/** Today's emails against the daily limit, and the queue with its expected departures: of it, the emails of the areas. */
export default defineEventHandler(async (event): Promise<EmailQueueOverview> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  return getEmailQueue(useDb(), new Date(), emailsOfAreas(admin.adminAreas, admin.email, tables.emailLog))
})
