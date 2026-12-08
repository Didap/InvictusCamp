import { eq } from 'drizzle-orm'
import { resendVerificationSchema } from '#shared/schemas/auth'
import { verificationEmail } from '../../domain/access-emails'

/**
 * A new confirmation link. Always answers ok, so it does not reveal which addresses have an account; `later`, when the
 * day's emails are over and the link waits in the queue, is the same for every address.
 */
export default defineEventHandler(async event => {
  const { email } = await parseBody(event, resendVerificationSchema)
  rateLimit(`resend:ip:${clientIp(event)}`, 10, 60 * 60_000)
  rateLimit(`resend:email:${email}`, 3, 60 * 60_000)
  const db = useDb()
  const [later, [user]] = await Promise.all([
    accessEmailLater(),
    db.select().from(tables.users).where(eq(tables.users.email, email)).limit(1),
  ])
  const message = user && (await verificationEmail(db, await emailContext(), user))
  if (message) await deliver(message)
  return { ok: true, later }
})
