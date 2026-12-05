import { requireSignerRequest } from '~~/server/domain/signatures'

/**
 * The PDF to sign, by the link of who signs their release without an account (?download for an attachment): their
 * page loads it from here. Signed in, the PDF comes from /api/files/:id, which records the opening.
 */
export default defineEventHandler(async event => {
  const requestId = requireUuidParam(event, 'id')
  const link = await linkAccess(event)
  if (!link) throw createError({ statusCode: 404, message: 'Documento non trovato' })
  const { file } = await requireSignerRequest(useDb(), requestId, link)
  if (!file) throw createError({ statusCode: 404, message: 'Documento non trovato' })
  return sendFile(event, file, { download: getQuery(event).download !== undefined })
})
