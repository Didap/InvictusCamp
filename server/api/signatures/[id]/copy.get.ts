import { ensureSignedCopy, requireSignerRequest } from '~~/server/domain/signatures'

/**
 * The signed copy (?download for an attachment), to the signer, signed in or by the link of who signs without an
 * account, and to the administration. Requests signed without a copy (the demo data) get it generated here, at the
 * first download.
 */
export default defineEventHandler(async event => {
  const requestId = requireUuidParam(event, 'id')
  const db = useDb()
  const link = await linkAccess(event)
  if (link) await requireSignerRequest(db, requestId, link)
  else {
    const user = await requireRole(event, 'admin', 'family', 'staff')
    if (user.role !== 'admin') await requireSignerRequest(db, requestId, { userId: user.id })
  }
  const file = await ensureSignedCopy(db, uploadsDir(), requestId)
  return sendFile(event, file, { download: getQuery(event).download !== undefined })
})
