import { formFileSchema } from '#shared/schemas/questionnaires'
import { STAFF_DOCUMENT_TYPES } from '#shared/schemas/staff'
import { addFileAnswer, fileQuestion } from '../../../domain/form-files'
import { getForm } from '../../../domain/questionnaires'

/**
 * A file chosen for a question of the sheet (multipart: `file` and `question`), PDF up to 15 MB like the other
 * documents of the staff: it becomes one of the person's documents at once, the answer is its id, kept when the sheet
 * is saved (server/domain/form-files.ts).
 */
export default defineEventHandler(async event => {
  const { user, profile } = await requireStaff(event)
  const upload = await readUpload(event, { accept: STAFF_DOCUMENT_TYPES })
  const input = parseFields(upload.fields, formFileSchema)
  const db = useDb()
  // Checked before the file is written, so a refused upload leaves nothing behind.
  const question = fileQuestion(await getForm(db, profile.team), input.question)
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
    return addFileAnswer(tx, { userId: user.id, question, title: question.label, fileId: file.id, uploadedBy: user.id })
  })
})
