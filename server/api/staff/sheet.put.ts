import { eq } from 'drizzle-orm'
import { getForm, requireRevision } from '#server/domain/questionnaires'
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
  // Before the rest: a page of the other team's form, or of the form before a change, would be told of questions and
  // fields it does not show.
  const body = await readBody<{ version?: unknown; formRevision?: unknown } | undefined>(event)
  requireSheetVersion(profile, body?.version)
  const form = await getForm(useDb(), profile.team)
  if (typeof body?.formRevision === 'number') requireRevision(form, body.formRevision)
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
