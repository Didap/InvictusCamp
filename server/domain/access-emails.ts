// An access email that waited in the queue (server/domain/email-quota.ts) is written again when it leaves: its link
// is never stored, and a fresh one gives the full time to whoever receives it the next day. Null when nobody needs it
// any more: the address is already confirmed, the account was deleted, the release was signed or withdrawn.
import { eq } from 'drizzle-orm'
import { documents, signatureRequests, users } from '../db/schema'
import { inviteEmail, resetPasswordEmail, verifyEmailEmail } from '../emails/auth'
import type { EmailContext, EmailMessage } from '../emails/types'
import type { DbOrTx } from './db'
import { signatureRequestEmails } from './signature-requests'
import { issueToken } from './tokens'

export interface WaitingAccessEmail {
  template: string
  toUserId?: string | null
  signatureRequestId?: string | null
}

export async function rewriteAccessEmail(
  db: DbOrTx,
  ctx: EmailContext,
  email: WaitingAccessEmail,
): Promise<EmailMessage | null> {
  if (email.signatureRequestId) {
    // A release archived or replaced while its link waited is no longer in force: its link would open nothing.
    const [release] = await db
      .select({ archivedAt: documents.archivedAt })
      .from(signatureRequests)
      .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
      .where(eq(signatureRequests.id, email.signatureRequestId))
    if (!release || release.archivedAt) return null
    const reminder = email.template === 'release.self_reminder'
    const [message] = await signatureRequestEmails(db, ctx, [email.signatureRequestId], { reminder })
    return message ?? null
  }
  if (!email.toUserId) return null
  const [user] = await db.select().from(users).where(eq(users.id, email.toUserId)).limit(1)
  if (!user || user.status === 'disabled') return null
  const recipient = { to: user.email, toUserId: user.id, firstName: user.firstName }
  if (email.template === 'auth.verify_email') {
    if (user.emailVerifiedAt || user.status !== 'active' || !user.passwordHash) return null
    return verifyEmailEmail(ctx, { ...recipient, token: await issueToken(db, user.id, 'verify_email') })
  }
  // A reset link or an invitation, as «Password dimenticata» decides; an invitation the account no longer needs (its
  // password was chosen meanwhile) does not turn into a reset link nobody asked for.
  const invitation = user.status === 'invited' || !user.passwordHash
  if (invitation) {
    return inviteEmail(ctx, { ...recipient, role: user.role, token: await issueToken(db, user.id, 'invite') })
  }
  if (email.template !== 'auth.reset_password') return null
  return resetPasswordEmail(ctx, { ...recipient, token: await issueToken(db, user.id, 'reset_password') })
}
