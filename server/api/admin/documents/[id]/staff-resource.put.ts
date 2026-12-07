import { staffResourceSchema } from '#shared/schemas/documents'
import type { VisibilityResult } from '#shared/types/documents'
import { setStaffResource } from '~~/server/domain/staff-resources'

/** Who sees the resource in «Risorse» and how, or nobody (spec 3.6). With `dryRun` it only counts. */
export default defineEventHandler(async (event): Promise<VisibilityResult> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  const documentId = requireUuidParam(event, 'id')
  const input = await parseBody(event, staffResourceSchema)
  const emailCtx = await emailContext()
  const { result, messages } = await useDb().transaction(tx =>
    setStaffResource(tx, {
      documentId,
      visibility: input.visibility,
      mode: input.mode,
      dryRun: input.dryRun,
      ctx: emailCtx,
      areas: admin.adminAreas,
      actor: { userId: admin.id, ip: clientIp(event) },
    }),
  )
  const report = await deliver(messages)
  return { ...result, asked: result.asked && { ...result.asked, emailsOff: report.disabled } }
})
