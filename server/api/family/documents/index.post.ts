import { familyDocumentSchema } from '#shared/schemas/families'
import { addPersonalDocument, requireDocumentMember } from '../../../domain/families'

/**
 * The family uploads the identity document of one of its members (multipart: `file`, the kind of document and the
 * member): PDF, JPG or PNG up to 15 MB, stored privately and owned by the family account. The title is written here.
 */
export default defineEventHandler(async event => {
  const { user, family } = await requireFamily(event)
  const upload = await readUpload(event)
  const document = parseFields(upload.fields, familyDocumentSchema)
  const db = useDb()
  // Checked before the file is written, so a refused upload leaves nothing behind.
  await requireDocumentMember(db, family.id, document.familyMemberId)
  return db.transaction(async tx => {
    const file = await saveFile(
      {
        data: upload.data,
        originalName: upload.filename,
        mimeType: upload.mimeType,
        purpose: 'personal_document',
        ownerUserId: user.id,
        uploadedBy: user.id,
      },
      tx,
    )
    return addPersonalDocument(tx, {
      familyId: family.id,
      userId: user.id,
      document,
      fileId: file.id,
      uploadedBy: user.id,
    })
  })
})
