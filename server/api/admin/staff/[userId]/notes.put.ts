import { staffNotesSchema } from '#shared/schemas/staff'
import { saveReviewNotes } from '../../../../domain/staff'
import { requireStaffOfAreas } from '../../../../domain/admin-areas'

/** Internal notes of the review; never shown to the person. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const userId = requireUuidParam(event, 'userId')
  const { notes } = await parseBody(event, staffNotesSchema)
  await useDb().transaction(async tx => {
    await requireStaffOfAreas(tx, admin.adminAreas, userId)
    await saveReviewNotes(tx, userId, notes)
  })
  return { ok: true }
})
