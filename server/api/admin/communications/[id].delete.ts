import { deleteDraft } from '../../../domain/audiences'

/** Deletes a draft: only who wrote it, or the general area. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  await deleteDraft(useDb(), requireUuidParam(event, 'id'), { userId: admin.id, areas: admin.adminAreas })
  return { ok: true }
})
