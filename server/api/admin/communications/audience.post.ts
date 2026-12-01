import { audienceRequestSchema, describeAudience } from '#shared/schemas/communications'
import type { AudienceSummary } from '#shared/types/communications'
import { fullName } from '#shared/utils/format'
import { audienceGroupNames, resolveAudience } from '../../../domain/audiences'

/** Who a message would reach, while the administration writes it (the composer's live count). */
export default defineEventHandler(async (event): Promise<AudienceSummary> => {
  await requireAdmin(event)
  const { audience } = await parseBody(event, audienceRequestSchema)
  const db = useDb()
  const [{ recipients, excluded, unsubscribed, session }, groupName] = await Promise.all([
    resolveAudience(db, audience),
    audienceGroupNames(db, [audience]),
  ])
  return {
    label: describeAudience(audience, { sessionTitle: session?.title, groupName }),
    count: recipients.length,
    excluded,
    unsubscribed,
    recipients: recipients.map(r => ({ firstName: r.firstName, name: fullName(r), email: r.email })),
  }
})
