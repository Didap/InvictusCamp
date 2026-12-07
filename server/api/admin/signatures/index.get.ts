import { userSignaturesQuerySchema } from '#shared/schemas/documents'
import type { SignatureRequestRow } from '#shared/types/documents'
import { accountSignatureRows } from '~~/server/domain/signatures'

/**
 * ?userId=: the documents assigned to one account, to sign first, most recent first; of a family's account, also the
 * releases of who signs their own without an account.
 */
export default defineEventHandler(async (event): Promise<SignatureRequestRow[]> => {
  await requireAdmin(event)
  const { userId } = parseQuery(event, userSignaturesQuerySchema)
  return accountSignatureRows(useDb(), userId)
})
