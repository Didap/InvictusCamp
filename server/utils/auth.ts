import { eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import type { AccountDto, SessionUser } from '#shared/types/api'
import { isAutomaticEmailKey, type AutomaticEmailKey } from '#shared/utils/automatic-emails'
import { AREA_REFUSAL, hasArea } from '#shared/utils/admin-areas'
import { inStaffArea, type AdminArea, type UserRole } from '#shared/utils/constants'
import { forwardedClientIp } from '../domain/client-ip'

type UserRow = typeof tables.users.$inferSelect

/** What goes in the session cookie. */
export function toSessionUser(user: Pick<UserRow, 'id' | 'role' | 'email' | 'firstName' | 'lastName'>): SessionUser {
  return { id: user.id, role: user.role, email: user.email, firstName: user.firstName, lastName: user.lastName }
}

/** GET/PATCH /api/account. */
export function toAccountDto(user: UserRow): AccountDto {
  return {
    ...toSessionUser(user),
    status: user.status,
    phone: user.phone,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  }
}

/** Signs the user in (sealed cookie). */
export async function signIn(event: H3Event, user: UserRow) {
  await replaceUserSession(event, { user: toSessionUser(user), loggedInAt: new Date().toISOString() })
}

/**
 * The signed-in user, read back from the database on every request: an account that is gone or
 * disabled, a session older than the last password change or signed in with another role (the account moved to
 * the administration) is refused and its cookie cleared.
 * Never return this row to the client as it is (it holds the password hash): map it to a DTO.
 */
export async function requireUser(event: H3Event): Promise<UserRow> {
  const session = await requireUserSession(event)
  const [user] = await useDb().select().from(tables.users).where(eq(tables.users.id, session.user.id)).limit(1)
  const signedInAt = session.loggedInAt ? Date.parse(session.loggedInAt) : Number.NaN
  const changedAt = user?.passwordChangedAt?.getTime()
  if (
    !user ||
    user.status !== 'active' ||
    user.role !== session.user.role ||
    (changedAt && !(signedInAt >= changedAt))
  ) {
    await clearUserSession(event)
    throw createError({ statusCode: 401, message: 'Sessione scaduta: accedi di nuovo' })
  }
  return user
}

/** The signed-in user if their role is one of `roles`, otherwise 403. */
export async function requireRole(event: H3Event, ...roles: UserRole[]): Promise<UserRow> {
  const user = await requireUser(event)
  if (!roles.includes(user.role)) {
    throw createError({ statusCode: 403, message: 'Non hai accesso a questa sezione' })
  }
  return user
}

/**
 * The signed-in admin, if one of their areas is among `areas` (docs/spec.md 3.18): every handler of /api/admin names
 * the areas it serves, all of them when it serves all; `general` always passes. Otherwise 403. The areas come from the
 * account read again at this request: a change counts from the next one. Rules on single records and lists are in
 * server/domain/admin-areas.ts.
 */
export async function requireAdmin(event: H3Event, ...areas: [AdminArea, ...AdminArea[]]): Promise<UserRow> {
  const user = await requireRole(event, 'admin')
  if (!hasArea(user.adminAreas, ...areas)) throw createError({ statusCode: 403, message: AREA_REFUSAL })
  return user
}

/** The signed-in family account and its family. */
export async function requireFamily(event: H3Event) {
  const user = await requireRole(event, 'family')
  const [family] = await useDb().select().from(tables.families).where(eq(tables.families.userId, user.id)).limit(1)
  if (!family) throw createError({ statusCode: 404, message: 'Famiglia non trovata' })
  return { user, family }
}

/**
 * The signed-in staff member and their profile, at the access the endpoint needs (spec 3.4): `area`, the
 * default, the pages beyond the home (approved or inactive); `approved`, availability and convocations;
 * `candidate`, anyone with a profile (the home and the CV of a person not approved yet).
 */
export async function requireStaff(event: H3Event, access: 'candidate' | 'area' | 'approved' = 'area') {
  const user = await requireRole(event, 'staff')
  const [profile] = await useDb()
    .select()
    .from(tables.staffProfiles)
    .where(eq(tables.staffProfiles.userId, user.id))
    .limit(1)
  if (!profile) throw createError({ statusCode: 404, message: 'Profilo staff non trovato' })
  if ((access === 'area' && !inStaffArea(profile.status)) || (access === 'approved' && profile.status !== 'approved')) {
    throw createError({ statusCode: 403, message: 'Disponibile dopo l’approvazione della candidatura' })
  }
  return { user, profile }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/** A route param that must be a uuid, or 404. */
export function requireUuidParam(event: H3Event, name: string): string {
  const value = getRouterParam(event, name)
  if (!isUuid(value)) throw createError({ statusCode: 404, message: 'Non trovato' })
  return value
}

/** The `:key` of an automatic email (shared/utils/automatic-emails.ts); any other value is a 404. */
export function requireAutomaticEmailKey(event: H3Event): AutomaticEmailKey {
  const value = getRouterParam(event, 'key') ?? ''
  if (!isAutomaticEmailKey(value)) throw createError({ statusCode: 404, message: 'Email non trovata' })
  return value
}

/** The address of the client: the entry the Coolify proxy appended to X-Forwarded-For, or the socket. */
export function clientIp(event: H3Event): string | null {
  return forwardedClientIp(getRequestHeader(event, 'x-forwarded-for'), getRequestIP(event))
}
