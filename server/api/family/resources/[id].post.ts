import { openResource } from '../../../domain/staff-resources'

/** The family's request for a resource to accept (spec 3.6). */
export default defineEventHandler(async event => {
  const { user: viewer } = await requireFamily(event)
  const documentId = requireUuidParam(event, 'id')
  const requestId = await useDb().transaction(tx => openResource(tx, { viewer, documentId }))
  return { requestId }
})
