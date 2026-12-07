import { isGeneral } from '#shared/utils/admin-areas'
import { inviteUserSchema } from '#shared/schemas/users'
import { duplicateEmail, inviteUser } from '../../../domain/users'
import { outsideAreas } from '../../../domain/admin-areas'

/** Invites a person: the account waits for its password, the invitation link lasts 7 days. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family')
  const input = await parseBody(event, inviteUserSchema)
  // Famiglie invites families (docs/spec.md 3.18); every other account is the general area's.
  if (!isGeneral(admin.adminAreas) && input.role !== 'family') throw outsideAreas('Puoi invitare solo famiglie')
  const ctx = await emailContext()
  const { user, messages } = await useDb()
    .transaction(tx => inviteUser(tx, ctx, input, { userId: admin.id, ip: clientIp(event) }))
    .catch(error => {
      throw isUniqueViolation(error) ? duplicateEmail() : error
    })
  const report = await deliver(messages)
  return { id: user.id, emails: messages.length, failed: report.failed }
})
