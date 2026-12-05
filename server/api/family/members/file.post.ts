import { memberFileSchema } from '#shared/schemas/families'
import { memberFileQuestion } from '../../../domain/families'
import { storeFileAnswer } from '../../../domain/form-files'

/**
 * A file chosen for a question of the card of a member (multipart: `file`, `form`, `question`, and `memberId` when the
 * card is already there): PDF, JPG or PNG up to 15 MB. It becomes a document of the family at once, health data like the
 * card (the consent is needed); the answer is its id, kept when the card is saved (server/domain/form-files.ts).
 */
export default defineEventHandler(async event => {
  const { user, family } = await requireFamily(event)
  const upload = await readUpload(event)
  const input = parseFields(upload.fields, memberFileSchema)
  return useDb().transaction(async tx => {
    // Checked before the file is written, so a refused upload leaves nothing behind.
    const { question, title, memberId } = await memberFileQuestion(tx, family.id, input)
    return storeFileAnswer(tx, uploadsDir(), { userId: user.id, memberId, question, title, upload })
  })
})
