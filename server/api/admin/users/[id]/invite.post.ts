import { resendInvite } from '../../../../domain/users'
import { requireAccountOfAreas } from '../../../../domain/admin-areas'

/** Sends the invitation again with a new link (the previous one stops working). */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  const userId = requireUuidParam(event, 'id')
  // Famiglie on the families' accounts, V-team on the v-team's (docs/spec.md 3.18).
  await requireAccountOfAreas(useDb(), admin.adminAreas, userId, 'Account non trovato')
  const ctx = await emailContext()
  const { messages } = await useDb().transaction(tx =>
    resendInvite(tx, ctx, userId, { userId: admin.id, ip: clientIp(event) }),
  )
  const report = await deliver(messages)
  return { emails: messages.length, failed: report.failed }
})
