import { withdrawHealth } from '#server/domain/staff-form'
import type { StaffHealthDto } from '#shared/types/staff'

/** Deletes the health data of the personal sheet and withdraws the consent, whatever the rest of the sheet. */
export default defineEventHandler(async (event): Promise<StaffHealthDto> => {
  const { user } = await requireStaff(event)
  return useDb().transaction(tx =>
    withdrawHealth(tx, { userId: user.id, actor: { userId: user.id, ip: clientIp(event) } }),
  )
})
