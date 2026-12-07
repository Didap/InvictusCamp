import { setMemberReferent } from '#server/domain/families'
import { memberReferentSchema } from '#shared/schemas/families'
import type { FamilyMemberDto } from '#shared/types/families'

/** Makes a member of the family a referent, or no longer one; audited. The family always keeps one (409). */
export default defineEventHandler(async (event): Promise<FamilyMemberDto> => {
  const admin = await requireAdmin(event, 'general', 'family')
  const familyId = requireUuidParam(event, 'id')
  const memberId = requireUuidParam(event, 'memberId')
  const { isReferent } = await parseBody(event, memberReferentSchema)
  const actor = { userId: admin.id, ip: clientIp(event) }
  return useDb().transaction(tx => setMemberReferent(tx, { familyId, memberId, isReferent, actor }))
})
