import { requestAccess } from '~~/server/domain/admin-areas'
import { ensureSignedCopy } from '~~/server/domain/signatures'

/**
 * The signed copy (?download for an attachment), to the signer, signed in or by the link of who signs without an
 * account, and to the administration. Requests signed without a copy (the demo data) get it generated here, at the
 * first download.
 */
export default defineEventHandler(async event => {
  const requestId = requireUuidParam(event, 'id')
  let access = await linkAccess(event)
  if (!access) {
    const user = await requireRole(event, 'admin', 'family', 'staff')
    // An admin: the copies of the resources its areas own, or of its people (docs/spec.md 3.18, §7).
    if (user.role === 'admin') await requestAccess(useDb(), user.adminAreas, requestId)
    else access = { userId: user.id }
  }
  const file = await ensureSignedCopy(useDb(), uploadsDir(), requestId, access ?? undefined)
  return sendFile(event, file, { download: getQuery(event).download !== undefined })
})
