import { familyTagInputSchema } from '#shared/schemas/families'
import { updateFamilyTag } from '../../../../domain/family-tags'

/** Renames a tag of the families or changes its colour. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family')
  const id = requireUuidParam(event, 'id')
  const input = await parseBody(event, familyTagInputSchema)
  await useDb().transaction(tx => updateFamilyTag(tx, id, input, { userId: admin.id, ip: clientIp(event) }))
  return { ok: true }
})
