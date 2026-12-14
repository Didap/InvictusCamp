import { familyDataSchema, GUEST_MISSING_MESSAGE, guestsMin } from '#shared/schemas/families'
import type { FamilyDataResult } from '#shared/types/families'
import { saveFamilyData, toFamilyProfile } from '../../../domain/families'

/**
 * Confirms the family data; the members' cards still missing are created, empty ones beyond it removed
 * (docs/spec.md, 3.8), which may complete the cards and send the age notice.
 */
export default defineEventHandler(async (event): Promise<FamilyDataResult> => {
  const { user, family } = await requireFamily(event)
  const data = await parseBody(event, familyDataSchema)
  if (data.composition.youngWithCondition < guestsMin(family.formStatus)) {
    throw createError({ statusCode: 400, message: GUEST_MISSING_MESSAGE })
  }
  const actor = { userId: user.id, ip: clientIp(event) }
  const { saved, emails } = await useDb().transaction(async tx => ({
    saved: await saveFamilyData(tx, { familyId: family.id, data, actor }),
    emails: await familyChanged(tx, family, actor, signedReleasesChoice(event)),
  }))
  await deliver(emails)
  return {
    profile: toFamilyProfile(saved.family, saved.cards),
    cardsCreated: saved.cardsCreated,
    cardsRemoved: saved.cardsRemoved,
  }
})
