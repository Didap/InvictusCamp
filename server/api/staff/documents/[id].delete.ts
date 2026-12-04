import { removeStaffDocument } from '../../../domain/staff'

/**
 * Deletes one of the person's own personal documents (the file goes with it); not the file of an answer of the sheet,
 * which changes from the sheet.
 */
export default defineEventHandler(async event => {
  const { user } = await requireStaff(event)
  const documentId = requireUuidParam(event, 'id')
  await useDb().transaction(tx => removeStaffDocument(tx, uploadsDir(), { userId: user.id, documentId }))
  return { ok: true }
})
