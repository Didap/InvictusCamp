import { and, eq, ne, or } from 'drizzle-orm'
import { adminOpensFile } from '~~/server/domain/admin-areas'
import { documentOfFile } from '~~/server/domain/document-views'
import { healthDocumentOfFile } from '~~/server/domain/health-documents'
import { isShownLodgingPhoto } from '~~/server/domain/lodging-photos'
import { isResourceFile } from '~~/server/domain/staff-resources'

/**
 * Downloads a stored file (?download for an attachment, otherwise inline for the preview). Allowed to
 * the administration by its areas (adminOpensFile), to the account the file belongs to or that uploaded it, and to whoever must sign
 * the document (the original) or signed it (their signed copy), and to families and staff (in the staff area) for
 * their «Risorse», and to a family for the photos of the lodging it sees in a session. Anyone else gets 404. Opening
 * the PDF of a resource is recorded, but for the administration; the administration opening a certificate or a
 * diagnosis is audited, before it gets it.
 */
export default defineEventHandler(async event => {
  const user = await requireUser(event)
  const file = await requireFileRow(requireUuidParam(event, 'id'))
  // For the administration only its areas decide, never who uploaded it (docs/spec.md 3.18, §7).
  const allowed =
    user.role === 'admin'
      ? await adminOpensFile(useDb(), user.adminAreas, file)
      : file.ownerUserId === user.id ||
        file.uploadedBy === user.id ||
        (await isShownLodgingPhoto(useDb(), user, file)) ||
        (await isSignerOf(user.id, file.id)) ||
        (await isResourceFile(useDb(), user, file.id))
  if (!allowed) throw createError({ statusCode: 404, message: 'File non trovato' })
  if (user.role === 'admin') {
    const document = await healthDocumentOfFile(useDb(), file.id)
    if (document) {
      const { id, ...data } = document
      await audit(event, {
        actorUserId: user.id,
        action: 'document.health_view',
        entityType: 'personal_document',
        entityId: id,
        data,
      })
    }
  } else {
    const documentId = await documentOfFile(useDb(), file.id)
    if (documentId) await noteView(event, { documentId, userId: user.id })
  }
  return sendFile(event, file, { download: getQuery(event).download !== undefined })
})

async function isSignerOf(userId: string, fileId: string): Promise<boolean> {
  const { signatureRequests, documents } = tables
  const [row] = await useDb()
    .select({ id: signatureRequests.id })
    .from(signatureRequests)
    .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
    .where(
      and(
        eq(signatureRequests.userId, userId),
        ne(signatureRequests.status, 'cancelled'),
        or(eq(documents.fileId, fileId), eq(signatureRequests.signedFileId, fileId)),
      ),
    )
    .limit(1)
  return Boolean(row)
}
