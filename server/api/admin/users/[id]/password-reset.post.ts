import { sendPasswordReset } from '../../../../domain/users'
import { requireAccountOfAreas } from '../../../../domain/admin-areas'

/** Sends the link to choose a new password (an invitation to an account that never had one). */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family', 'volunteer')
  const userId = requireUuidParam(event, 'id')
  // Famiglie on the families' accounts, V-team on the v-team's (docs/spec.md 3.18).
  await requireAccountOfAreas(useDb(), admin.adminAreas, userId, 'Account non trovato')
  rateLimit(`admin-reset:${userId}`, 5, 60 * 60_000)
  const ctx = await emailContext()
  const { messages } = await useDb().transaction(tx =>
    sendPasswordReset(tx, ctx, userId, { userId: admin.id, ip: clientIp(event) }),
  )
  const report = await deliver(messages)
  return { emails: messages.length, failed: report.failed }
})
