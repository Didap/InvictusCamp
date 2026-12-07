import { communicationSchema } from '#shared/schemas/communications'
import type { CommunicationSendResult } from '#shared/types/communications'
import { sendCommunication } from '../../../domain/audiences'

/** Sends a message now: the communication is recorded, one email per recipient goes out. */
export default defineEventHandler(async (event): Promise<CommunicationSendResult> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  const input = await parseBody(event, communicationSchema)
  const ctx = appEmailContext()
  const { communicationId, messages } = await useDb().transaction(tx =>
    sendCommunication(tx, ctx, { ...input, sentBy: { userId: admin.id, areas: admin.adminAreas } }),
  )
  const report = await deliver(messages)
  return { id: communicationId, recipients: messages.length, ...report }
})
