// Accounts managed by the administration (docs/spec.md, 3.1): invite a person (family, staff or
// administration), send the invitation again, disable and enable an account (never your own), send a
// password reset link, make a family account an administrator. Every function returns the emails to deliver
// after the commit.
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import type { InviteUserInput, UserListQuery } from '../../shared/schemas/users'
import type { Paginated } from '../../shared/types/api'
import type { UserListItem } from '../../shared/types/users'
import { familyNameOf } from '../../shared/utils/format'
import {
  authTokens,
  contacts,
  documentViews,
  families,
  files,
  signatureRequests,
  staffProfiles,
  users,
} from '../db/schema'
import { inviteEmail, resetPasswordEmail } from '../emails/auth'
import type { EmailContext, EmailMessage } from '../emails/types'
import { writeAudit } from './audit'
import { enterRegistry } from './contacts'
import { auditFamilyRemoval, insertHolderCard } from './families'
import type { DbOrTx } from './db'
import { leaveOpenSessions } from './staff'
import { issueToken } from './tokens'
import { DomainError } from './errors'

type UserRow = typeof users.$inferSelect

export function httpError(statusCode: number, message: string): DomainError {
  return new DomainError(statusCode, message)
}

/** Who acts, for the audit log. */
export interface Actor {
  userId: string
  ip?: string | null
}

const notFound = () => httpError(404, 'Account non trovato')

async function findUser(db: DbOrTx, userId: string): Promise<UserRow> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user) throw notFound()
  return user
}

function recipientOf(user: UserRow) {
  return { to: user.email, toUserId: user.id, firstName: user.firstName }
}

export const duplicateEmail = () => httpError(409, 'Esiste già un account con questa email: cercalo nell’elenco')

/**
 * Creates an invited account (no password) and its invitation (7 days). A family gets its record and
 * the person as first member and referent; staff gets the profile, `registered` or `approved`.
 */
export async function inviteUser(
  db: DbOrTx,
  ctx: EmailContext,
  input: InviteUserInput,
  actor: Actor,
): Promise<{ user: UserRow; messages: EmailMessage[] }> {
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email)).limit(1)
  if (existing) throw duplicateEmail()
  const now = new Date()
  const [user] = await db
    .insert(users)
    .values({
      email: input.email,
      role: input.role,
      status: 'invited',
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone || null,
    })
    .returning()
  if (input.role === 'family') {
    const [family] = await db
      .insert(families)
      .values({
        userId: user!.id,
        name: familyNameOf(input.familyName?.trim() || input.lastName),
        phone: input.phone || null,
      })
      .returning({ id: families.id })
    await insertHolderCard(db, family!.id, user!)
  }
  const staffStatus = input.role === 'staff' ? (input.staffStatus ?? 'registered') : null
  if (staffStatus) {
    await db.insert(staffProfiles).values({
      userId: user!.id,
      status: staffStatus,
      ...(staffStatus === 'approved' ? { reviewedAt: now, reviewedBy: actor.userId } : {}),
    })
  }
  const token = await issueToken(db, user!.id, 'invite', now)
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: 'user.invite',
    entityType: 'user',
    entityId: user!.id,
    data: { role: input.role, ...(staffStatus ? { staffStatus } : {}) },
    ip: actor.ip,
  })
  return { user: user!, messages: [inviteEmail(ctx, { ...recipientOf(user!), role: user!.role, token })] }
}

/** A new invitation link (the old one stops working). Only for accounts still invited. */
export async function resendInvite(
  db: DbOrTx,
  ctx: EmailContext,
  userId: string,
  actor: Actor,
): Promise<{ user: UserRow; messages: EmailMessage[] }> {
  const user = await findUser(db, userId)
  if (user.status !== 'invited') {
    throw httpError(
      409,
      user.status === 'disabled'
        ? 'L’account è disattivato: riattivalo prima di inviare l’invito'
        : 'L’account è già attivo: se serve, invia il link per reimpostare la password',
    )
  }
  const token = await issueToken(db, user.id, 'invite')
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: 'user.invite_resend',
    entityType: 'user',
    entityId: user.id,
    ip: actor.ip,
  })
  return { user, messages: [inviteEmail(ctx, { ...recipientOf(user), role: user.role, token })] }
}

/** The pending links of an account (invitation, password reset) stop working. */
async function expireLinks(db: DbOrTx, userId: string, now: Date): Promise<void> {
  await db
    .update(authTokens)
    .set({ usedAt: now })
    .where(and(eq(authTokens.userId, userId), isNull(authTokens.usedAt)))
}

/**
 * Disables or enables an account. A disabled account cannot sign in, its open sessions stop at the
 * next request and its pending links stop working; enabled again it goes back to `active`, or to
 * `invited` when it never chose a password. Never on your own account.
 */
export async function setUserEnabled(db: DbOrTx, userId: string, enabled: boolean, actor: Actor): Promise<UserRow> {
  if (userId === actor.userId) {
    throw httpError(400, 'Non puoi disattivare o riattivare il tuo account')
  }
  const user = await findUser(db, userId)
  if (enabled === (user.status !== 'disabled')) return user
  const now = new Date()
  const status = enabled ? (user.passwordHash ? 'active' : 'invited') : 'disabled'
  const [updated] = await db.update(users).set({ status }).where(eq(users.id, user.id)).returning()
  if (!enabled) {
    await expireLinks(db, user.id, now)
    // Out of the session staff: group and lodging of the open sessions go free, the closed keep theirs.
    await leaveOpenSessions(db, user.id)
  } else await enterRegistry(db, [user.id])
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: enabled ? 'user.enable' : 'user.disable',
    entityType: 'user',
    entityId: user.id,
    data: { from: user.status, to: status },
    ip: actor.ip,
  })
  return updated!
}

/**
 * Makes a family account an administrator, with the same email and password: the family goes with all it holds
 * (members, with their health audit, participations, questionnaires, documents, signatures, the files of the
 * account), as if the account were deleted and an administrator invited; in the Anagrafica the address passes from
 * «Famiglia» to «Altro». Open sessions and pending links stop, so the next sign-in carries the new role. Only family
 * accounts. The caller removes the bytes of the returned files after the commit.
 */
export async function promoteToAdmin(db: DbOrTx, userId: string, actor: Actor): Promise<{ storageKeys: string[] }> {
  const user = await findUser(db, userId)
  if (user.role !== 'family') throw httpError(409, 'Solo un account famiglia può passare all’amministrazione')
  const now = new Date()
  const [family] = await db.select({ id: families.id }).from(families).where(eq(families.userId, user.id)).limit(1)
  if (family) {
    await auditFamilyRemoval(db, family.id, actor)
    // Members, participations, questionnaires and the family's documents go with the family (cascade).
    await db.delete(families).where(eq(families.id, family.id))
  }
  await db.delete(signatureRequests).where(eq(signatureRequests.userId, user.id))
  await db.delete(documentViews).where(eq(documentViews.userId, user.id))
  // The personal documents go with their files (cascade).
  const removed = await db
    .delete(files)
    .where(eq(files.ownerUserId, user.id))
    .returning({ storageKey: files.storageKey })
  await db
    .update(contacts)
    .set({ kind: 'other' })
    .where(and(eq(contacts.email, user.email), eq(contacts.kind, 'family')))
  // The links sent to the family stop working: a new invitation, if needed, comes from the menu.
  await expireLinks(db, user.id, now)
  await db.update(users).set({ role: 'admin', passwordChangedAt: now }).where(eq(users.id, user.id))
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: 'user.role_change',
    entityType: 'user',
    entityId: user.id,
    data: { from: user.role, to: 'admin', familyId: family?.id ?? null, files: removed.length },
    ip: actor.ip,
  })
  return { storageKeys: removed.map(row => row.storageKey) }
}

/**
 * Sends a link to choose a new password (1 hour); to an account that never chose one, a fresh
 * invitation instead. Refused for disabled accounts.
 */
export async function sendPasswordReset(
  db: DbOrTx,
  ctx: EmailContext,
  userId: string,
  actor: Actor,
): Promise<{ user: UserRow; messages: EmailMessage[] }> {
  const user = await findUser(db, userId)
  if (user.status === 'disabled') {
    throw httpError(409, 'L’account è disattivato: riattivalo prima di inviare il link')
  }
  const invitation = user.status === 'invited' || !user.passwordHash
  const token = await issueToken(db, user.id, invitation ? 'invite' : 'reset_password')
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: invitation ? 'user.invite_resend' : 'user.reset_link',
    entityType: 'user',
    entityId: user.id,
    ip: actor.ip,
  })
  const message = invitation
    ? inviteEmail(ctx, { ...recipientOf(user), role: user.role, token })
    : resetPasswordEmail(ctx, { ...recipientOf(user), token })
  return { user, messages: [message] }
}

/** A LIKE pattern that matches `text` anywhere, with the wildcards of the text escaped. */
export function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`
}

/**
 * The order of the accounts page: the chosen column (roles and statuses in the order of their enum,
 * never signed in last), then by name, so that pages never overlap.
 */
function userListOrder(query: UserListQuery): SQL[] {
  const direction = query.order === 'desc' ? desc : asc
  const byName = (order: typeof asc) => [
    order(users.lastName),
    order(users.firstName),
    order(users.email),
    asc(users.id),
  ]
  switch (query.sort) {
    case 'role':
      return [direction(users.role), ...byName(asc)]
    case 'status':
      return [direction(users.status), ...byName(asc)]
    case 'lastLogin':
      return [sql`${users.lastLoginAt} ${sql.raw(query.order === 'desc' ? 'desc' : 'asc')} nulls last`, ...byName(asc)]
    default:
      return byName(direction)
  }
}

/** The accounts page: search by name, email or family name; filter by role and status; sortable columns. */
export async function listUsers(db: DbOrTx, query: UserListQuery): Promise<Paginated<UserListItem>> {
  const { page, pageSize } = query
  if (query.ids && !query.ids.length) return { items: [], total: 0, page, pageSize }
  const pattern = query.q ? containsPattern(query.q) : null
  const conditions: (SQL | undefined)[] = [
    query.role ? eq(users.role, query.role) : undefined,
    query.status ? eq(users.status, query.status) : undefined,
    query.ids ? inArray(users.id, query.ids) : undefined,
    pattern
      ? or(
          ilike(sql`${users.firstName} || ' ' || ${users.lastName}`, pattern),
          ilike(sql`${users.lastName} || ' ' || ${users.firstName}`, pattern),
          ilike(users.email, pattern),
          ilike(families.name, pattern),
        )
      : undefined,
  ]
  const where = and(...conditions)
  const inviteExpiresAt = sql`(
    select max(${authTokens.expiresAt}) from ${authTokens}
    where ${authTokens.userId} = ${users.id} and ${authTokens.purpose} = 'invite'
      and ${authTokens.usedAt} is null and ${authTokens.expiresAt} > now()
  )`.mapWith(authTokens.expiresAt)
  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        phone: users.phone,
        role: users.role,
        status: users.status,
        emailVerifiedAt: users.emailVerifiedAt,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        familyId: families.id,
        familyName: families.name,
        staffStatus: staffProfiles.status,
        staffTeam: staffProfiles.team,
        inviteExpiresAt,
      })
      .from(users)
      .leftJoin(families, eq(families.userId, users.id))
      .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
      .where(where)
      .orderBy(...userListOrder(query))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(users).leftJoin(families, eq(families.userId, users.id)).where(where),
  ])
  return {
    items: rows.map(row => ({
      id: row.id,
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      phone: row.phone,
      role: row.role,
      status: row.status,
      emailVerified: row.emailVerifiedAt !== null,
      lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      familyId: row.familyId,
      familyName: row.familyName,
      staffStatus: row.staffStatus,
      staffTeam: row.staffTeam,
      inviteExpiresAt: row.status === 'invited' ? (row.inviteExpiresAt?.toISOString() ?? null) : null,
    })),
    total: totals?.total ?? 0,
    page,
    pageSize,
  }
}

/**
 * The first administration account of a new installation (server/plugins/start.ts). Does nothing
 * while an active admin exists, and never takes over an address that belongs to another account. The
 * password is hashed only when the account is really created. Run it in a transaction.
 */
export async function ensureFirstAdmin(
  db: DbOrTx,
  input: { email: string; passwordHash: () => Promise<string> },
): Promise<'created' | 'admin-exists' | 'email-taken'> {
  const [admin] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.status, 'active')))
    .limit(1)
  if (admin) return 'admin-exists'
  const now = new Date()
  const [user] = await db
    .insert(users)
    .values({
      email: input.email,
      passwordHash: await input.passwordHash(),
      role: 'admin',
      status: 'active',
      firstName: 'Amministrazione',
      lastName: 'Invictus Camp',
      emailVerifiedAt: now,
      passwordChangedAt: now,
    })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id })
  if (!user) return 'email-taken'
  await writeAudit(db, {
    action: 'user.first_admin',
    entityType: 'user',
    entityId: user.id,
    data: { email: input.email },
  })
  return 'created'
}
