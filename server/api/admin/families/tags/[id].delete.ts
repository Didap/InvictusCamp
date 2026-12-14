import { deleteFamilyTag } from '../../../../domain/family-tags'

/** Deletes a tag of the families and takes it away from every family. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family')
  const id = requireUuidParam(event, 'id')
  await useDb().transaction(tx => deleteFamilyTag(tx, id, { userId: admin.id, ip: clientIp(event) }))
  return { ok: true }
})
