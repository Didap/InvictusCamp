// Accounts managed by the administration (docs/spec.md, 3.1): invite a person (family, staff or
// administration), send the invitation again, delete an account (never your own) and restore it, send a
// password reset link, make a family account an administrator. Every function returns the emails to deliver
// after the commit.
import { and, asc, count, desc, eq, ilike, inArray, ne, or, sql, type SQL } from 'drizzle-orm'
import type { DeleteUserInput, InviteUserInput, UserListQuery } from '../../shared/schemas/users'
import { isGeneral, savedAdminAreas } from '../../shared/utils/admin-areas'
import type { Paginated } from '../../shared/types/api'
import type { AccountDeletion, DeletionKeep, UserListItem } from '../../shared/types/users'
import { OPEN_CONVOCATIONS, type AdminArea } from '../../shared/utils/constants'
import { familyNameOf } from '../../shared/utils/format'
import { SESSION_EDITABLE_STATUSES } from '../../shared/utils/session-status'
import { ACTIVE_STATUSES } from '../../shared/utils/slots'
import {
  auditLog,
  authTokens,
  campSessions,
  documents,
  documentViews,
  families,
  files,
  personalDocuments,
  sessionFamilies,
  sessionStaff,
  signatureRequests,
  staffProfiles,
  users,
} from '../db/schema'
import { inviteEmail, resetPasswordEmail } from '../emails/auth'
import type { EmailContext, EmailMessage } from '../emails/types'
import {
  accountOfAreas,
  inTrainingView,
  lockGeneralAdmins,
  outsideAreas,
  requireAnotherGeneral,
  type Areas,
} from './admin-areas'
import { writeAudit } from './audit'
import { enterRegistry, leaveRegistry, moveContactKind } from './contacts'
import { withdrawQueuedEmails } from './email-quota'
import { deleteFamilyOf, insertHolderCard } from './families'
import { notDeleted, type DbOrTx } from './db'
import { cancelParticipation } from './sessions'
import { cancelRequests } from './signatures'
import { cancelConvocation } from './staff'
import { expireTokens, issueToken } from './tokens'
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
  const [existing] = await db.select({ status: users.status }).from(users).where(eq(users.email, input.email)).limit(1)
  if (existing?.status === 'disabled') {
    throw httpError(
      409,
      'L’email è di un account eliminato: lo trovi in Utenti con «Mostra gli eliminati» e lo ripristini da lì',
    )
  }
  if (existing) throw duplicateEmail()
  const now = new Date()
  // An admin works in the areas chosen, the general one when none is (docs/spec.md 3.18).
  const adminAreas = input.role === 'admin' ? savedAdminAreas(input.adminAreas ?? ['general']) : []
  const [user] = await db
    .insert(users)
    .values({
      email: input.email,
      role: input.role,
      status: 'invited',
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone || null,
      adminAreas,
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
    data: { role: input.role, ...(staffStatus ? { staffStatus } : {}), ...(adminAreas.length ? { adminAreas } : {}) },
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
        ? 'L’account è eliminato: ripristinalo prima di inviare l’invito'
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

/**
 * The account to delete, never your own nor one already deleted, and the administrator who deletes it, who must still
 * be active: so the last administrator never goes. Deleting (`lock`) locks both rows until the commit, in one order,
 * so two administrators deleting each other wait for one another and the second is refused.
 */
async function deletableUser(db: DbOrTx, userId: string, actor: Actor, lock: boolean): Promise<UserRow> {
  if (userId === actor.userId) throw httpError(400, 'Non puoi eliminare il tuo account')
  const both = db
    .select()
    .from(users)
    .where(inArray(users.id, [userId, actor.userId]))
    .orderBy(asc(users.id))
  const rows = await (lock ? both.for('no key update') : both)
  const user = rows.find(row => row.id === userId)
  if (!user) throw notFound()
  const by = rows.find(row => row.id === actor.userId)
  if (by?.role !== 'admin' || by.status !== 'active') {
    throw httpError(409, 'Solo un account attivo dell’amministrazione può eliminare un account')
  }
  if (user.status === 'disabled') throw httpError(409, 'L’account è già eliminato')
  return user
}

/**
 * What keeps the data of an account once deleted, for the five years of the privacy notice: a session that reached it,
 * as a family (invited, also if it declined or was removed after) or as staff (a convocation sent, also declined); a
 * signature; a document uploaded or made for it (a file of its own, a personal document, its release or its personal
 * sheet); for the administration, what it did in the gestionale (the audit log, its own sign-ins aside). A family only
 * selected, a convocation never sent, never reached the person: they go with it.
 */
async function deletionKeeps(db: DbOrTx, user: UserRow): Promise<DeletionKeep[]> {
  const id = user.id
  const ownFamily = sql`(select ${families.id} from ${families} where ${families.userId} = ${id})`
  const [row] = await db
    .select({
      sessions: sql<boolean>`exists (
          select 1 from ${sessionFamilies}
          where ${sessionFamilies.familyId} in ${ownFamily}
            and (${sessionFamilies.status} in ('invited', 'confirmed', 'declined') or ${sessionFamilies.invitedAt} is not null)
        )
        or exists (select 1 from ${sessionStaff} where ${sessionStaff.userId} = ${id} and ${sessionStaff.status} <> 'draft')`,
      signatures: sql<boolean>`exists (
        select 1 from ${signatureRequests} where ${signatureRequests.userId} = ${id} and ${signatureRequests.status} = 'signed'
      )`,
      documents: sql<boolean>`exists (select 1 from ${files} where ${files.ownerUserId} = ${id})
        or exists (select 1 from ${personalDocuments} where ${personalDocuments.userId} = ${id})
        or exists (
          select 1 from ${documents} where ${documents.staffUserId} = ${id} or ${documents.familyId} in ${ownFamily}
        )`,
      actions:
        user.role === 'admin'
          ? sql<boolean>`exists (
              select 1 from ${auditLog} where ${auditLog.actorUserId} = ${id}
                and not (${auditLog.entityType} = 'user' and ${auditLog.entityId} = ${id})
            )`
          : sql<boolean>`false`,
    })
    .from(users)
    .where(eq(users.id, id))
  return row ? (Object.keys(row) as DeletionKeep[]).filter(keep => row[keep]) : []
}

/** The places the account holds in the sessions still open: participations of its family, its convocations. */
async function openPlacesOf(db: DbOrTx, userId: string) {
  const open = inArray(campSessions.status, [...SESSION_EDITABLE_STATUSES])
  const session = { sessionId: campSessions.id, title: campSessions.title, startDate: campSessions.startDate }
  const [participations, convocations] = await Promise.all([
    db
      .select({ id: sessionFamilies.id, ...session })
      .from(sessionFamilies)
      .innerJoin(families, eq(families.id, sessionFamilies.familyId))
      .innerJoin(campSessions, eq(campSessions.id, sessionFamilies.sessionId))
      .where(and(eq(families.userId, userId), inArray(sessionFamilies.status, [...ACTIVE_STATUSES]), open)),
    db
      .select({ id: sessionStaff.id, ...session })
      .from(sessionStaff)
      .innerJoin(campSessions, eq(campSessions.id, sessionStaff.sessionId))
      .where(and(eq(sessionStaff.userId, userId), inArray(sessionStaff.status, [...OPEN_CONVOCATIONS]), open)),
  ])
  return { participations, convocations }
}

/** GET /api/admin/users/:id/deletion: what «Elimina l’account» would do, refused as the deletion would be. */
export async function accountDeletion(db: DbOrTx, userId: string, actor: Actor): Promise<AccountDeletion> {
  const user = await deletableUser(db, userId, actor, false)
  const [keeps, places] = await Promise.all([deletionKeeps(db, user), openPlacesOf(db, user.id)])
  const sessions = [...places.participations, ...places.convocations].sort((a, b) =>
    a.startDate.localeCompare(b.startDate),
  )
  return { erase: !keeps.length, keeps, openSessions: sessions.map(row => row.title) }
}

/**
 * «Elimina l’account» (docs/spec.md 3.1), never your own nor the last administrator. It leaves the sessions still open
 * (as «Togli» or «Annulla la convocazione» would, without emails) and the «Anagrafica», with its groups. With nothing
 * to keep (deletionKeeps) the account then goes with its data. Otherwise it is deleted: it cannot sign in, its links
 * stop working, its signatures still to give are cancelled and no list shows it but /admin/utenti with «Mostra gli
 * eliminati»; its data stay for the five years of the privacy notice. `erase` is what the confirmation said: if
 * meanwhile the outcome changed, nothing is done.
 */
export async function deleteUser(
  db: DbOrTx,
  ctx: EmailContext,
  userId: string,
  input: DeleteUserInput,
  actor: Actor,
): Promise<{ erased: boolean; messages: EmailMessage[] }> {
  // Before the rows, as every change of the general admins (R12): one order of locks, no deadlock.
  await lockGeneralAdmins(db)
  const user = await deletableUser(db, userId, actor, true)
  if (user.role === 'admin' && user.adminAreas.includes('general')) await requireAnotherGeneral(db, user.id)
  const keeps = await deletionKeeps(db, user)
  if (input.erase !== !keeps.length) {
    throw httpError(409, 'Nel frattempo i dati dell’account sono cambiati: riprova')
  }
  // First the status: the sessions it leaves then write it nothing.
  await db.update(users).set({ status: 'disabled' }).where(eq(users.id, user.id))
  const { participations, convocations } = await openPlacesOf(db, user.id)
  const messages: EmailMessage[] = []
  for (const row of participations) {
    const result = await cancelParticipation(db, ctx, { sessionId: row.sessionId, participationId: row.id, actor })
    messages.push(...result.emails)
  }
  for (const row of convocations) messages.push(...(await cancelConvocation(db, ctx, { id: row.id, actor })).emails)
  await leaveRegistry(db, user.id)
  const audit = { actorUserId: actor.userId, entityType: 'user', entityId: user.id, ip: actor.ip }
  if (input.erase) {
    await withdrawQueuedEmails(db, { toUserId: user.id })
    const familyId = await deleteFamilyOf(db, user.id, actor)
    await db.delete(users).where(eq(users.id, user.id))
    // The address stays in the log, to show the account was erased (privacy notice, «Contatti»).
    await writeAudit(db, { ...audit, action: 'user.erase', data: { email: user.email, role: user.role, familyId } })
    return { erased: true, messages }
  }
  await expireTokens(db, user.id)
  const signatures = await cancelRequests(db, eq(signatureRequests.userId, user.id))
  await writeAudit(db, {
    ...audit,
    action: 'user.delete',
    data: {
      from: user.status,
      keeps,
      sessions: participations.length + convocations.length,
      signatures: signatures.length,
    },
  })
  return { erased: false, messages }
}

/**
 * «Ripristina» a deleted account: back to `active`, or `invited` when it never chose a password (a new invitation
 * comes from the menu), and into the «Anagrafica». What it left when deleted, sessions and signatures, stays as it is.
 */
export async function restoreUser(db: DbOrTx, userId: string, actor: Actor): Promise<UserRow> {
  const user = await findUser(db, userId)
  if (user.status !== 'disabled') throw httpError(409, 'L’account non è eliminato')
  const status = user.passwordHash ? 'active' : 'invited'
  const [restored] = await db.update(users).set({ status }).where(eq(users.id, user.id)).returning()
  await enterRegistry(db, [user.id])
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: 'user.restore',
    entityType: 'user',
    entityId: user.id,
    data: { to: status },
    ip: actor.ip,
  })
  return restored!
}

/**
 * Makes a family account an administrator with the same sign-in, as if the account were deleted and an
 * administrator invited. Only family accounts. The caller removes the bytes of the returned files after the commit.
 */
export async function promoteToAdmin(
  db: DbOrTx,
  userId: string,
  actor: Actor,
  areas: readonly AdminArea[] = ['general'],
): Promise<{ storageKeys: string[] }> {
  const adminAreas = savedAdminAreas(areas)
  const user = await findUser(db, userId)
  if (user.role !== 'family') throw httpError(409, 'Solo un account famiglia può passare all’amministrazione')
  // Its data stay for the privacy notice: moving it would delete them.
  if (user.status === 'disabled') throw httpError(409, 'L’account è eliminato: ripristinalo prima di spostarlo')
  const familyId = await deleteFamilyOf(db, user.id, actor)
  await db.delete(signatureRequests).where(eq(signatureRequests.userId, user.id))
  await db.delete(documentViews).where(eq(documentViews.userId, user.id))
  // The personal documents go with their files (cascade).
  const removed = await db
    .delete(files)
    .where(eq(files.ownerUserId, user.id))
    .returning({ storageKey: files.storageKey })
  await moveContactKind(db, user.id, ['family'], 'other')
  // The links sent to the family stop working: a new invitation, if needed, comes from the menu. The open sessions,
  // of the old role, end at their next request (requireUser).
  await expireTokens(db, user.id)
  await db.update(users).set({ role: 'admin', adminAreas }).where(eq(users.id, user.id))
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: 'user.role_change',
    entityType: 'user',
    entityId: user.id,
    data: { from: user.role, to: 'admin', adminAreas, familyId, files: removed.length },
    ip: actor.ip,
  })
  return { storageKeys: removed.map(row => row.storageKey) }
}

/**
 * PUT /api/admin/users/:id/areas (docs/spec.md 3.18, §12): the areas of an admin, from their next request. Taking the
 * general area away needs another active admin with it (R12, under the lock). No email. Audited.
 */
export async function setAdminAreas(
  db: DbOrTx,
  userId: string,
  areas: readonly AdminArea[],
  actor: Actor,
): Promise<AdminArea[]> {
  await lockGeneralAdmins(db)
  const user = await findUser(db, userId)
  if (user.role !== 'admin') throw httpError(409, 'Le aree sono solo degli account dell’amministrazione')
  if (user.status === 'disabled') throw httpError(409, 'L’account è eliminato: ripristinalo prima di cambiare le aree')
  const adminAreas = savedAdminAreas(areas)
  if (!adminAreas.length) throw httpError(400, 'Scegli almeno un’area')
  const before = user.adminAreas
  if (before.join() === adminAreas.join()) return adminAreas
  if (before.includes('general') && !adminAreas.includes('general')) await requireAnotherGeneral(db, user.id)
  await db.update(users).set({ adminAreas }).where(eq(users.id, user.id))
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: 'user.admin_areas',
    entityType: 'user',
    entityId: user.id,
    data: { from: before, to: adminAreas },
    ip: actor.ip,
  })
  return adminAreas
}

/**
 * Sends a link to choose a new password (1 hour); to an account that never chose one, a fresh
 * invitation instead. Refused for deleted accounts.
 */
export async function sendPasswordReset(
  db: DbOrTx,
  ctx: EmailContext,
  userId: string,
  actor: Actor,
): Promise<{ user: UserRow; messages: EmailMessage[] }> {
  const user = await findUser(db, userId)
  if (user.status === 'disabled') {
    throw httpError(409, 'L’account è eliminato: ripristinalo prima di inviare il link')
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

/**
 * The accounts page: search by name, email or family name; filter by role and status, the deleted accounts only when
 * asked; sortable columns.
 */
/**
 * The accounts of /admin/utenti, the general area's. The other areas ask only for the names of chosen people (`ids`,
 * the composer), and get only those of their areas: families, the v-team, staff and v-team of the training view.
 */
export async function listUsers(db: DbOrTx, query: UserListQuery, areas: Areas): Promise<Paginated<UserListItem>> {
  const { page, pageSize } = query
  const general = isGeneral(areas)
  if (!general && (!query.ids || query.q || query.deleted)) throw outsideAreas()
  if (query.ids && !query.ids.length) return { items: [], total: 0, page, pageSize }
  const pattern = query.q ? containsPattern(query.q) : null
  const conditions: (SQL | undefined)[] = [
    query.role ? eq(users.role, query.role) : undefined,
    // The deleted accounts only with «Mostra gli eliminati», or for the names of chosen people.
    query.status ? eq(users.status, query.status) : query.deleted || query.ids ? undefined : notDeleted,
    query.ids ? inArray(users.id, query.ids) : undefined,
    general
      ? undefined
      : or(
          accountOfAreas(areas, users.id),
          areas.includes('training') ? and(eq(users.role, 'staff'), inTrainingView) : undefined,
        ),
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
        adminAreas: users.adminAreas,
        inviteExpiresAt,
      })
      .from(users)
      .leftJoin(families, eq(families.userId, users.id))
      .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
      .where(where)
      .orderBy(...userListOrder(query))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ total: count() })
      .from(users)
      .leftJoin(families, eq(families.userId, users.id))
      .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
      .where(where),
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
      adminAreas: row.adminAreas,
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
  // An admin of the general area, who can give the areas: admins of other areas alone cannot (docs/spec.md 3.18).
  const [admin] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.status, 'active'), sql`'general' = any(${users.adminAreas})`))
    .limit(1)
  if (admin) return 'admin-exists'
  const now = new Date()
  const [user] = await db
    .insert(users)
    .values({
      email: input.email,
      passwordHash: await input.passwordHash(),
      role: 'admin',
      adminAreas: ['general'],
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
