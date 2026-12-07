import type { CommunicationDetail } from '#shared/types/communications'
import { getCommunication } from '../../../domain/audiences'

/** A message, its audience and every email it sent with the delivery status. */
export default defineEventHandler(async (event): Promise<CommunicationDetail> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  return getCommunication(useDb(), requireUuidParam(event, 'id'), admin.adminAreas)
})
