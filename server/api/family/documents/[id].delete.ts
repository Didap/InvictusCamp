import { removePersonalDocument } from '../../../domain/families'

/**
 * The family deletes one of its personal documents, file included (its bytes once the transaction is committed); 404
 * for anyone else's, 409 for the file of an answer of a card, which changes from the card.
 */
export default defineEventHandler(async event => {
  const { user } = await requireFamily(event)
  const documentId = requireUuidParam(event, 'id')
  const storageKeys = await useDb().transaction(tx => removePersonalDocument(tx, { userId: user.id, documentId }))
  await removeFileBytes(storageKeys)
  return { ok: true }
})
