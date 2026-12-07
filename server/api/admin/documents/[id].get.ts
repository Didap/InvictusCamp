import type { DocumentDetail } from '#shared/types/documents'
import { documentDetail } from '~~/server/domain/signatures'

/** A document with its file and every request. */
export default defineEventHandler(async (event): Promise<DocumentDetail> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  return documentDetail(useDb(), requireUuidParam(event, 'id'), admin.adminAreas)
})
