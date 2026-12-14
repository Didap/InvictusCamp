import { familyTagsSchema } from '#shared/schemas/families'
import { setFamilyTags } from '../../../../domain/family-tags'

/** The tags of a family: of the administration, never shown to the family. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family')
  const familyId = requireUuidParam(event, 'id')
  const { tags } = await parseBody(event, familyTagsSchema)
  const saved = await useDb().transaction(tx =>
    setFamilyTags(tx, { familyId, tags, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  return { tags: saved }
})
