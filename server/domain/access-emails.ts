// The emails with the link that lets an account in, as they leave: when asked for, and when one that waited in the
// queue (server/domain/email-quota.ts) leaves. Its link is never stored, so it is written again with a fresh one,
// which gives the full time to whoever receives it at night; or not at all when nobody needs it any more.
import { eq } from 'drizzle-orm'
import { users } from '../db/schema'
import { inviteEmail, resetPasswordEmail, verifyEmailEmail } from '../emails/auth'
import type { EmailContext, EmailMessage } from '../emails/types'
import type { DbOrTx } from './db'
import { signatureRequestEmails } from './signature-requests'
import { issueToken } from './tokens'

type Account = typeof users.$inferSelect

/** An account that never chose its password gets an invitation, not a reset link. */
export const needsInvitation = (user: Account) => user.status === 'invited' || !user.passwordHash

const recipientOf = (user: Account) => ({ to: user.email, toUserId: user.id, firstName: user.firstName })

/** The link to choose a password: an invitation, or a reset link to who already has one («Password dimenticata»). */
export async function passwordLinkEmail(db: DbOrTx, ctx: EmailContext, user: Account): Promise<EmailMessage> {
  if (needsInvitation(user)) {
    return inviteEmail(ctx, { ...recipientOf(user), role: user.role, token: await issueToken(db, user.id, 'invite') })
  }
  return resetPasswordEmail(ctx, { ...recipientOf(user), token: await issueToken(db, user.id, 'reset_password') })
}

/** The link that confirms the address of an account that signed up by itself; null once it is confirmed. */
export async function verificationEmail(db: DbOrTx, ctx: EmailContext, user: Account): Promise<EmailMessage | null> {
  if (user.emailVerifiedAt || user.status !== 'active' || !user.passwordHash) return null
  return verifyEmailEmail(ctx, { ...recipientOf(user), token: await issueToken(db, user.id, 'verify_email') })
}

/** An access email that waited in the queue, written again as it leaves. */
export async function rewriteAccessEmail(
  db: DbOrTx,
  ctx: EmailContext,
  email: Pick<EmailMessage, 'template' | 'toUserId' | 'signatureRequestId'>,
): Promise<EmailMessage | null> {
  if (email.signatureRequestId) {
    const reminder = email.template === 'release.self_reminder'
    const [message] = await signatureRequestEmails(db, ctx, [email.signatureRequestId], { reminder })
    return message ?? null
  }
  if (!email.toUserId) return null
  const [user] = await db.select().from(users).where(eq(users.id, email.toUserId)).limit(1)
  if (!user || user.status === 'disabled') return null
  if (email.template === 'auth.verify_email') return verificationEmail(db, ctx, user)
  // An invitation whose password was chosen meanwhile does not turn into a reset link nobody asked for.
  if (!needsInvitation(user) && email.template !== 'auth.reset_password') return null
  return passwordLinkEmail(db, ctx, user)
}
