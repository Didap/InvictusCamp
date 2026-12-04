// Assigning a document to people. Used by the documents area (assign to users, roles, a session) and
// by the staff area (the contract of a session after a convocation is accepted). Idempotent: an
// existing request is kept as it is; a cancelled one is reopened for the session asking now.
import { and, eq, exists, inArray, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { SESSION_EDITABLE_STATUSES } from '../../shared/utils/session-status'
import { campSessions, documents, families, familyMembers, sessionStaff, signatureRequests, users } from '../db/schema'
import { documentRequestEmail, selfReleaseEmail } from '../emails/signatures'
import type { EmailContext, EmailMessage } from '../emails/types'
import type { DbOrTx } from './db'

/**
 * Who answers a request, by the account it is for or, signing without one, by their card: to select with `users`
 * and `family_members` left joined on the request.
 */
export const signerColumns = {
  email: sql<string>`coalesce(${users.email}, ${familyMembers.email}, '')`,
  firstName: sql<string>`coalesce(${users.firstName}, ${familyMembers.firstName}, '')`,
  lastName: sql<string>`coalesce(${users.lastName}, ${familyMembers.lastName}, '')`,
}

/** The account of the family of who signs without one. */
const holders = alias(users, 'holders')

/**
 * The team of a person and what a team is asked change one at a time, until the end of the transaction: somebody
 * moved while their old team is being asked would keep the request of a resource they no longer see. To take before
 * any row.
 */
export async function lockTeams(db: DbOrTx): Promise<void> {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext('staff_teams'))`)
}

export interface RequestSignaturesInput {
  documentId: string
  userIds: string[]
  sessionId?: string | null
  requestedBy?: string | null
  dueDate?: string | null
}

/**
 * A request for the contract of a session the person accepted (`signature_requests` in the outer query): the
 * convocation needs it, also when the contract is a resource they no longer see.
 */
export function neededContract(db: DbOrTx): SQL {
  return exists(
    db
      .select({ id: sessionStaff.id })
      .from(sessionStaff)
      .innerJoin(campSessions, eq(campSessions.id, sessionStaff.sessionId))
      .where(
        and(
          eq(sessionStaff.userId, signatureRequests.userId),
          eq(sessionStaff.status, 'accepted'),
          eq(campSessions.contractDocumentId, signatureRequests.documentId),
          inArray(campSessions.status, SESSION_EDITABLE_STATUSES),
        ),
      ),
  )
}

/** Creates (or reopens) the requests of these accounts and returns the ones that need an email. */
export async function requestSignatures(
  db: DbOrTx,
  input: RequestSignaturesInput,
): Promise<{ id: string; userId: string }[]> {
  const userIds = [...new Set(input.userIds)]
  if (!userIds.length) return []
  const rows = await db
    .insert(signatureRequests)
    .values(
      userIds.map(userId => ({
        documentId: input.documentId,
        userId,
        sessionId: input.sessionId ?? null,
        requestedBy: input.requestedBy ?? null,
        dueDate: input.dueDate ?? null,
        status: 'pending' as const,
      })),
    )
    .onConflictDoUpdate({
      target: [signatureRequests.documentId, signatureRequests.userId],
      set: {
        status: 'pending',
        sessionId: input.sessionId ?? null,
        requestedAt: sql`now()`,
        requestedBy: input.requestedBy ?? null,
        dueDate: input.dueDate ?? null,
        otpHash: null,
        otpExpiresAt: null,
        otpAttempts: 0,
      },
      where: eq(signatureRequests.status, 'cancelled'),
    })
    .returning({ id: signatureRequests.id, userId: signatureRequests.userId })
  return rows.map(row => ({ id: row.id, userId: row.userId! }))
}

/**
 * The email of each pending request (or its reminder): "to sign" or "to read" as the document says; to who signs their
 * own release without an account, the link that opens it (server/domain/signature-links.ts). Disabled accounts get
 * none, nor who signs alone in a family whose account is disabled.
 */
export async function signatureRequestEmails(
  db: DbOrTx,
  ctx: EmailContext,
  requestIds: string[],
  options: { reminder?: boolean } = {},
): Promise<EmailMessage[]> {
  if (!requestIds.length) return []
  const rows = await db
    .select({
      id: signatureRequests.id,
      dueDate: signatureRequests.dueDate,
      sessionId: signatureRequests.sessionId,
      userId: signatureRequests.userId,
      memberId: signatureRequests.memberId,
      ...signerColumns,
      disabled: sql<boolean>`coalesce(${users.status}, ${holders.status}) = 'disabled'`,
      familyName: families.name,
      title: documents.title,
      requiresSignature: documents.requiresSignature,
    })
    .from(signatureRequests)
    .leftJoin(users, eq(users.id, signatureRequests.userId))
    .leftJoin(familyMembers, eq(familyMembers.id, signatureRequests.memberId))
    .leftJoin(families, eq(families.id, familyMembers.familyId))
    .leftJoin(holders, eq(holders.id, families.userId))
    .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
    .where(and(inArray(signatureRequests.id, requestIds), eq(signatureRequests.status, 'pending')))
  return rows
    .filter(row => !row.disabled)
    .map(row => {
      const input = {
        to: row.email,
        firstName: row.firstName,
        documentTitle: row.title,
        requestId: row.id,
        dueDate: row.dueDate,
        sessionId: row.sessionId,
        reminder: options.reminder,
      }
      if (row.userId === null) return selfReleaseEmail(ctx, { ...input, familyName: row.familyName ?? '' })
      return documentRequestEmail(ctx, { ...input, toUserId: row.userId, requiresSignature: row.requiresSignature })
    })
}
