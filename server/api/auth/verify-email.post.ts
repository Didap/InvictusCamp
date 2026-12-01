import { and, eq } from 'drizzle-orm'
import { verifyEmailSchema } from '#shared/schemas/auth'
import { ROLE_HOME } from '#shared/utils/routes'
import { confirmAddress } from '../../domain/contacts'
import { applyWithCv } from '../../domain/staff'
import { consumeToken } from '../../domain/tokens'

/** The link of the confirmation email: confirms the address and signs the user in. */
export default defineEventHandler(async event => {
  const { token } = await parseBody(event, verifyEmailSchema)
  rateLimit(`verify:${clientIp(event)}`, 30, 60 * 60_000)
  const invalid = () =>
    createError({ statusCode: 400, message: 'Il link non è valido o è scaduto: chiedine uno nuovo' })
  const user = await useDb().transaction(async tx => {
    const userId = await consumeToken(tx, token, 'verify_email')
    if (!userId) throw invalid()
    await confirmAddress(tx, userId)
    const [user] = await tx
      .select()
      .from(tables.users)
      .where(and(eq(tables.users.id, userId), eq(tables.users.status, 'active')))
    if (!user) throw invalid()
    // A candidate's application, CV included, reaches the administration with the confirmed address.
    if (user.role === 'staff') await applyWithCv(tx, user.id, { ip: clientIp(event) })
    return user
  })
  await signIn(event, user)
  return { redirectTo: ROLE_HOME[user.role] }
})
