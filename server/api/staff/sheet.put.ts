import { eq } from 'drizzle-orm'
import { getForm } from '#server/domain/questionnaires'
import { sheetModes, staffSheetFormSchema } from '#shared/schemas/staff'
import type { StaffSheetSaved } from '#shared/types/staff'
import { savedSheet } from '../../domain/staff'
import { requireSheetVersion, saveStaffSheet } from '../../domain/staff-form'

/**
 * Saves the personal sheet: the personal data and the answers to the form of the person's team, the health ones with
 * the consent (server/domain/staff-form.ts). Complete, the sheet's PDF is (re)made and the person asked to sign it
 * (server/domain/staff-sheets.ts); the health data never goes in it.
 */
export default defineEventHandler(async (event): Promise<StaffSheetSaved> => {
  const { user, profile } = await requireStaff(event)
  // Before the rest: a page of the other team's form would be told of questions it does not show.
  requireSheetVersion(profile, (await readBody<{ version?: unknown } | undefined>(event))?.version)
  const form = await getForm(useDb(), profile.team)
  const { answers, consent, formRevision, version, ...sheet } = await parseBody(
    event,
    staffSheetFormSchema(sheetModes(profile.team, form.content)),
  )
  const actor = { userId: user.id, ip: clientIp(event) }
  const { saved, emails } = await useDb().transaction(async tx => {
    const values = { sheet, answers, consent, formRevision, version }
    await saveStaffSheet(tx, { userId: user.id, team: profile.team, values, actor })
    const emails = await staffSheetChanged(tx, user.id, actor)
    const [row] = await tx.select().from(tables.staffProfiles).where(eq(tables.staffProfiles.userId, user.id))
    return { saved: await savedSheet(tx, row!), emails }
  })
  await deliver(emails)
  return saved
})
