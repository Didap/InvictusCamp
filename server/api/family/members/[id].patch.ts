import { memberSchemaFor } from '#shared/schemas/families'
import type { OwnFamilyMember } from '#shared/types/families'
import { requireFamilyMember, updateFamilyMember } from '../../../domain/families'

/**
 * Changes a member of the signed-in family (404 for anyone else's); health changes are audited. The last card
 * completed may send the email about the camp's ages.
 */
export default defineEventHandler(async (event): Promise<OwnFamilyMember> => {
  const { user, family } = await requireFamily(event)
  const memberId = requireUuidParam(event, 'id')
  // The form's schema for this card: the holder's asks no email nor phone.
  const card = await requireFamilyMember(useDb(), family.id, memberId)
  const member = await parseBody(event, memberSchemaFor(card.userId !== null))
  const actor = { userId: user.id, ip: clientIp(event) }
  const { saved, emails } = await useDb().transaction(async tx => ({
    saved: await updateFamilyMember(tx, { familyId: family.id, memberId, member, actor }),
    emails: await familyChanged(tx, family, actor),
  }))
  await deliver(emails)
  return saved
})
