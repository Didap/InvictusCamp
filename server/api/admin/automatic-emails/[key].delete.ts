import { automaticEmailArea } from '#shared/utils/admin-areas'
import type { AutomaticEmailDetail } from '#shared/types/automatic-emails'
import { automaticEmailDefinition } from '#shared/utils/automatic-emails'
import { automaticEmailDetail, saveEmailTexts } from '../../../domain/automatic-emails'
import { requireArea } from '../../../domain/admin-areas'

/** Puts back the starting texts of an automatic email. Whether it is on does not change. */
export default defineEventHandler(async (event): Promise<AutomaticEmailDetail> => {
  const admin = await requireAdmin(event, 'general', 'family')
  const key = requireAutomaticEmailKey(event)
  requireArea(admin.adminAreas, automaticEmailArea(key))
  return useDb().transaction(async tx => {
    await saveEmailTexts(tx, { key, texts: automaticEmailDefinition(key).defaults, actorId: admin.id })
    return automaticEmailDetail(tx, key)
  })
})
