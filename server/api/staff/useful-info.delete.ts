import { savedSheet } from '#server/domain/staff'
import { profileOf, withdrawHealth } from '#server/domain/staff-form'
import type { StaffSheetSaved } from '#shared/types/staff'

/** Deletes the health data of the personal sheet and withdraws the consent, whatever the rest of the sheet. */
export default defineEventHandler(async (event): Promise<StaffSheetSaved> => {
  const { user } = await requireStaff(event)
  return useDb().transaction(async tx => {
    await withdrawHealth(tx, { userId: user.id, actor: { userId: user.id, ip: clientIp(event) } })
    return savedSheet(tx, await profileOf(tx, user.id))
  })
})
