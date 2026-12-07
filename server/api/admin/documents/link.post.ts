import { documentLinkSchema } from '#shared/schemas/documents'
import { createLink } from '~~/server/domain/signatures'

/** Adds a link to the resources: to read, never to sign. */
export default defineEventHandler(async (event): Promise<{ id: string }> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  const { url, ...fields } = await parseBody(event, documentLinkSchema)
  const id = await useDb().transaction(tx =>
    createLink(tx, { url, fields, areas: admin.adminAreas, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  return { id }
})
