import { messageTemplateSchema } from '#shared/schemas/communications'
import { createMessageTemplate } from '../../../domain/message-templates'

/** Saves a new template, of the area of who makes it: nothing is sent. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  const input = await parseBody(event, messageTemplateSchema)
  return { id: await createMessageTemplate(useDb(), input, admin.adminAreas) }
})
