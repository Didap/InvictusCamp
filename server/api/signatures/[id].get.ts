import type { SignaturePage } from '#shared/types/documents'
import { signaturePage } from '~~/server/domain/signatures'

/**
 * The signing page: only the person the document is assigned to, signed in or (who signs their release without an
 * account) by the link of their email. Anybody else gets 404.
 */
export default defineEventHandler(async (event): Promise<SignaturePage> => {
  const requestId = requireUuidParam(event, 'id')
  const { access } = await requireSigner(event, requestId)
  return signaturePage(useDb(), requestId, access)
})
