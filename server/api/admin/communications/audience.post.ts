import { audienceRequestSchema, describeAudience } from '#shared/schemas/communications'
import type { AudienceSummary } from '#shared/types/communications'
import { isGeneral } from '#shared/utils/admin-areas'
import { fullName } from '#shared/utils/format'
import { communicationArea } from '../../../domain/admin-areas'
import { contactGroupNames, resolveAudience } from '../../../domain/audiences'

/**
 * Who a message would reach, while the administration writes it (the composer's live count). Only recipients the areas
 * write to (403 otherwise); the contacts of the Anagrafica, which is the general area's, only as a number.
 */
export default defineEventHandler(async (event): Promise<AudienceSummary> => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer', 'training')
  const { audience } = await parseBody(event, audienceRequestSchema)
  const db = useDb()
  await communicationArea(db, admin.adminAreas, audience)
  const [{ recipients, excluded, unsubscribed, session }, groupName] = await Promise.all([
    resolveAudience(db, audience),
    contactGroupNames(db),
  ])
  return {
    label: describeAudience(audience, { sessionTitle: session?.title, groupName }),
    count: recipients.length,
    excluded,
    unsubscribed,
    recipients: (audience.type === 'contacts' && !isGeneral(admin.adminAreas) ? [] : recipients).map(r => ({
      firstName: r.firstName,
      name: fullName(r),
      email: r.email,
    })),
  }
})
