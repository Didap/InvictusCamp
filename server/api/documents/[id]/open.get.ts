import { linkFor } from '~~/server/domain/staff-resources'

/**
 * Opens a link of the resources: the one way to its address for who is not an admin. Allowed as the files are
 * (GET /api/files/:id), recorded among its openings, then a redirect that nobody keeps: the next opening asks again.
 */
export default defineEventHandler(async event => {
  const user = await requireUser(event)
  const documentId = requireUuidParam(event, 'id')
  const url = await linkFor(useDb(), { documentId, user })
  if (user.role !== 'admin') await noteView(event, { documentId, userId: user.id })
  setResponseHeaders(event, { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' })
  return sendRedirect(event, url, 302)
})
