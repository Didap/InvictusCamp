import { removeStaffDocument } from '../../../domain/staff'

/**
 * Deletes one of the person's own personal documents, the file with it (its bytes once the transaction is committed);
 * not the file of an answer of the sheet, which changes from the sheet.
 */
export default defineEventHandler(async event => {
  const { user } = await requireStaff(event)
  const documentId = requireUuidParam(event, 'id')
  const storageKeys = await useDb().transaction(tx => removeStaffDocument(tx, { userId: user.id, documentId }))
  await removeFileBytes(storageKeys)
  return { ok: true }
})
