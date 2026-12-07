import { deleteMessageTemplate } from '../../../domain/message-templates'

/** Deletes a template of the areas (any for the general one); the messages already written from it stay as they are. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  await deleteMessageTemplate(useDb(), requireUuidParam(event, 'id'), admin.adminAreas)
  return { ok: true }
})
