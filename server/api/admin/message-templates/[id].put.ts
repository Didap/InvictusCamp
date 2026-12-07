import { messageTemplateSchema } from '#shared/schemas/communications'
import { updateMessageTemplate } from '../../../domain/message-templates'

/** Saves the changes of a template of the areas (any for the general one); the messages already written from it stay as they are. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  const id = requireUuidParam(event, 'id')
  const input = await parseBody(event, messageTemplateSchema)
  await updateMessageTemplate(useDb(), id, input, admin.adminAreas)
  return { id }
})
