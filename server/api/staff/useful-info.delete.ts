import { eq } from 'drizzle-orm'
import { savedSheet } from '#server/domain/staff'
import { withdrawHealth } from '#server/domain/staff-form'
import type { StaffSheetSaved } from '#shared/types/staff'

/** Deletes the health data of the personal sheet and withdraws the consent, whatever the rest of the sheet. */
export default defineEventHandler(async (event): Promise<StaffSheetSaved> => {
  const { user } = await requireStaff(event)
  return useDb().transaction(async tx => {
    await withdrawHealth(tx, { userId: user.id, actor: { userId: user.id, ip: clientIp(event) } })
    const [row] = await tx.select().from(tables.staffProfiles).where(eq(tables.staffProfiles.userId, user.id))
    return savedSheet(tx, row!)
  })
})
