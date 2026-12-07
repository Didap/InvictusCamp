import type { DocumentOptions } from '#shared/types/documents'
import { documentOptions } from '~~/server/domain/signatures'

/** The choices of the upload and assign screens: sessions, people, documents in use. */
export default defineEventHandler(async (event): Promise<DocumentOptions> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  return documentOptions(useDb(), admin.adminAreas)
})
