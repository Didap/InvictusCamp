import { eq } from 'drizzle-orm'
import { forgotPasswordSchema } from '#shared/schemas/auth'
import { passwordLinkEmail } from '../../domain/access-emails'

/**
 * Sends the reset link (or, to an invited user who never chose a password, a fresh invitation).
 * Always answers ok, so it does not reveal which addresses have an account; `later`, when the day's emails are over
 * and the link waits in the queue, is the same for every address.
 */
export default defineEventHandler(async event => {
  const { email } = await parseBody(event, forgotPasswordSchema)
  rateLimit(`forgot:ip:${clientIp(event)}`, 10, 60 * 60_000)
  rateLimit(`forgot:email:${email}`, 3, 60 * 60_000)
  const db = useDb()
  const [later, [user]] = await Promise.all([
    accessEmailLater(),
    db.select().from(tables.users).where(eq(tables.users.email, email)).limit(1),
  ])
  if (user && user.status !== 'disabled') await deliver(await passwordLinkEmail(db, await emailContext(), user))
  return { ok: true, later }
})
