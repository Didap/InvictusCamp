import type { ResourceViews } from '#shared/types/documents'
import { documentViewLog } from '~~/server/domain/document-views'

/** Who opened a resource and when, and who of the people it is for has not yet. */
export default defineEventHandler(async (event): Promise<ResourceViews> => {
  await requireAdmin(event)
  return documentViewLog(useDb(), requireUuidParam(event, 'id'))
})
