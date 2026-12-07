// Who opened each resource (docs/spec.md 3.6): the log behind «Visualizzazioni» and the counts of the list. A row of
// document_views each time someone who is not an admin opens the PDF of a resource (GET /api/files/:id) or its link
// (GET /api/documents/:id/open); openings a few minutes apart are one, since a viewer may ask for the same file
// twice. Whoever signed or confirmed the reading counts as having seen it, also without an opening on record (on a
// phone the PDF opens by hand, and the log starts later than the signatures). Imports only the schema and the account
// behind a request (signature-requests.ts): the signing and the resources read it. Explicit imports only, so the
// database tests can load it.
import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm'
import type { ResourcePerson, ResourceViews, ViewSummary } from '../../shared/types/documents'
import { STAFF_STATUSES, VISIBLE_TEAMS, inStaffArea, type StaffTeam } from '../../shared/utils/constants'
import { fullName } from '../../shared/utils/format'
import {
  documentViews,
  documents,
  families,
  familyMembers,
  signatureRequests,
  staffProfiles,
  users,
} from '../db/schema'
import {
  accountArea,
  accountOfAreas,
  personAreasOf,
  requireDocumentAccess,
  type Areas,
  type PersonArea,
} from './admin-areas'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import { requestAccountId } from './signature-requests'

/** Openings of the same resource by the same person within this time are one. */
export const VIEW_GAP_MS = 10 * 60_000
/** The most recent openings the page of a resource lists one by one. */
const LOG_MAX = 300

/**
 * Records that someone opened a resource. One request of theirs at a time: the second click of a double click waits
 * for the first and finds its row.
 */
export async function recordView(db: DbOrTx, input: { documentId: string; userId: string; now?: Date }): Promise<void> {
  const { documentId, userId, now = new Date() } = input
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`document_view:${documentId}:${userId}`}, 0))`)
    const [recent] = await tx
      .select({ id: documentViews.id })
      .from(documentViews)
      .where(
        and(
          eq(documentViews.documentId, documentId),
          eq(documentViews.userId, userId),
          gt(documentViews.viewedAt, new Date(now.getTime() - VIEW_GAP_MS)),
        ),
      )
      .limit(1)
    if (!recent) await tx.insert(documentViews).values({ documentId, userId, viewedAt: now })
  })
}

/** The document whose PDF a file is, if it is one (never the signed copies, nor what people upload). */
export async function documentOfFile(db: DbOrTx, fileId: string): Promise<string | null> {
  const [row] = await db.select({ id: documents.id }).from(documents).where(eq(documents.fileId, fileId)).limit(1)
  return row?.id ?? null
}

// ─── Who it is for ──────────────────────────────────────────────────────────────────────────────────

type Seen = Pick<typeof documents.$inferSelect, 'id' | 'visibility' | 'archivedAt'>

/** An archived resource is in nobody's «Risorse» any more. */
const teamsOf = (document: Seen): readonly StaffTeam[] =>
  document.visibility && !document.archivedAt ? VISIBLE_TEAMS[document.visibility] : []

/** Whether it is in the «Risorse» of the families. */
const forFamilies = (document: Seen) => document.visibility === 'family' && !document.archivedAt

/** The approved staff and v-team with an active account: who a visible team is made of. */
export const approvedStaff = and(
  eq(users.status, 'active'),
  eq(users.role, 'staff'),
  eq(staffProfiles.status, 'approved'),
)
/**
 * An account of a family, active and with a confirmed address: who «Solo famiglie» is made of. Who registered and never
 * confirmed it is written nothing, as in the communications.
 */
export const activeFamily = and(eq(users.status, 'active'), eq(users.role, 'family'), isNotNull(users.emailVerifiedAt))

/**
 * Seen by N of M, for each document: M is the approved people of the teams that see it, or every family, and whoever it
 * is assigned to, with an active account or signing without one, each once; N those of them who opened it, signed it or
 * confirmed the reading (who signs without an account opens it by the link, which records nothing). `peopleOnly`: the
 * documents an area sees only for its people in them (server/domain/admin-areas.ts, R4), counted on them alone.
 */
export async function viewSummaries(
  db: DbOrTx,
  list: Seen[],
  only?: { areas: Areas; peopleOnly: string[] },
): Promise<Map<string, ViewSummary>> {
  if (!list.length) return new Map()
  const ids = list.map(document => document.id)
  const [staff, everyFamily, asked, opened] = await Promise.all([
    db
      .select({ userId: users.id, team: staffProfiles.team })
      .from(users)
      .innerJoin(staffProfiles, eq(staffProfiles.userId, users.id))
      .where(approvedStaff),
    list.some(forFamilies)
      ? db
          .select({ userId: users.id })
          .from(users)
          .innerJoin(families, eq(families.userId, users.id))
          .where(activeFamily)
      : [],
    db
      .select({
        documentId: signatureRequests.documentId,
        // The account, the card of who signs without one or, the card removed, the request.
        userId: sql<string>`coalesce(${signatureRequests.userId}, ${signatureRequests.memberId}, ${signatureRequests.id})`,
        status: signatureRequests.status,
        area: sql<PersonArea>`coalesce(${accountArea(requestAccountId)}, 'general')`,
      })
      .from(signatureRequests)
      // Their account active or, signing without one, the family's.
      .innerJoin(users, eq(users.id, requestAccountId))
      .where(
        and(
          inArray(signatureRequests.documentId, ids),
          ne(signatureRequests.status, 'cancelled'),
          eq(users.status, 'active'),
        ),
      ),
    db
      .selectDistinct({ documentId: documentViews.documentId, userId: documentViews.userId })
      .from(documentViews)
      .where(inArray(documentViews.documentId, ids)),
  ])
  const askedOf = Map.groupBy(asked, row => row.documentId)
  const openedOf = Map.groupBy(opened, row => row.documentId)
  const peopleOnly = new Set(only?.peopleOnly)
  const seenAreas = only ? personAreasOf(only.areas) : null
  return new Map(
    list.map(document => {
      const teams = teamsOf(document)
      const requests = askedOf.get(document.id) ?? []
      const ofAreas = (area: PersonArea) => !peopleOnly.has(document.id) || !seenAreas || seenAreas.includes(area)
      const audience = new Set([
        ...staff
          .filter(
            person => teams.includes(person.team) && ofAreas(person.team === 'volunteer' ? 'volunteer' : 'general'),
          )
          .map(person => person.userId),
        ...(forFamilies(document) && ofAreas('family') ? everyFamily.map(family => family.userId) : []),
        ...requests.filter(request => ofAreas(request.area)).map(request => request.userId),
      ])
      const seen = new Set([
        ...(openedOf.get(document.id) ?? []).map(row => row.userId),
        ...requests.filter(request => request.status === 'signed').map(request => request.userId),
      ])
      return [document.id, { seen: [...audience].filter(id => seen.has(id)).length, audience: audience.size }]
    }),
  )
}

/** Whether the areas see the families (who signs without an account is of a family). */
const hasFamilies = (areas: Areas) => personAreasOf(areas)?.includes('family') ?? true

// ─── The log of one resource ────────────────────────────────────────────────────────────────────────

/**
 * GET /api/admin/documents/:id/views: who opened it, when and how many times, and who of its audience has not. An area
 * that does not own the resource sees only its people (R4).
 */
export async function documentViewLog(db: DbOrTx, documentId: string, areas: Areas): Promise<ResourceViews> {
  const access = await requireDocumentAccess(db, areas, documentId, 'people')
  const ofAreas = access === 'people' ? accountOfAreas(areas, users.id) : undefined
  const familiesSeen = access === 'owner' || hasFamilies(areas)
  const [document] = await db
    .select({ id: documents.id, visibility: documents.visibility, archivedAt: documents.archivedAt })
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1)
  if (!document) throw new DomainError(404, 'Risorsa non trovata')
  const teams = teamsOf(document)
  const ofTeam = teams.length ? inArray(staffProfiles.team, [...teams]) : sql`false`
  const ofFamilies: SQL | undefined = forFamilies(document) ? and(activeFamily, isNotNull(families.id)) : undefined
  const itsPeople: SQL | undefined = or(and(approvedStaff, ofTeam), ofFamilies)
  // Who is not active any more keeps the staff area, with its resources, but nobody waits for them.
  const inArea: SQL | undefined = or(
    and(
      eq(users.status, 'active'),
      eq(users.role, 'staff'),
      inArray(staffProfiles.status, STAFF_STATUSES.filter(inStaffArea)),
      ofTeam,
    ),
    ofFamilies,
  )

  const opened = db
    .select({ userId: documentViews.userId })
    .from(documentViews)
    .where(eq(documentViews.documentId, document.id))
  const [people, openings, withoutAccount] = await Promise.all([
    db
      .select({
        userId: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        role: users.role,
        status: users.status,
        team: staffProfiles.team,
        familyId: families.id,
        familyName: families.name,
        request: signatureRequests.status,
        signedAt: signatureRequests.signedAt,
        inTeam: sql<boolean>`coalesce(${itsPeople}, false)`,
        inArea: sql<boolean>`coalesce(${inArea}, false)`,
      })
      .from(users)
      .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
      .leftJoin(families, eq(families.userId, users.id))
      .leftJoin(
        signatureRequests,
        and(
          eq(signatureRequests.userId, users.id),
          eq(signatureRequests.documentId, document.id),
          ne(signatureRequests.status, 'cancelled'),
        ),
      )
      .where(
        and(
          ne(users.role, 'admin'),
          or(itsPeople, sql`${signatureRequests.id} is not null`, inArray(users.id, opened)),
          ofAreas,
        ),
      )
      .orderBy(users.lastName, users.firstName),
    db
      .select({ userId: documentViews.userId, viewedAt: documentViews.viewedAt })
      .from(documentViews)
      .where(eq(documentViews.documentId, document.id))
      .orderBy(desc(documentViews.viewedAt)),
    // Who signs their own release without an account, by their card or, once it is removed, by the name they typed:
    // asked, never on record as opening it (the link records nothing).
    db
      .select({
        id: sql<string>`coalesce(${signatureRequests.memberId}, ${signatureRequests.id})`,
        firstName: familyMembers.firstName,
        lastName: familyMembers.lastName,
        email: familyMembers.email,
        signedName: signatureRequests.signedName,
        familyId: families.id,
        familyName: families.name,
        request: signatureRequests.status,
        signedAt: signatureRequests.signedAt,
        familyActive: sql<boolean>`${users.status} = 'active'`,
      })
      .from(signatureRequests)
      .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
      .innerJoin(families, eq(families.id, documents.familyId))
      .innerJoin(users, eq(users.id, families.userId))
      .leftJoin(familyMembers, eq(familyMembers.id, signatureRequests.memberId))
      .where(
        and(
          eq(signatureRequests.documentId, document.id),
          isNull(signatureRequests.userId),
          ne(signatureRequests.status, 'cancelled'),
          familiesSeen ? undefined : sql`false`,
        ),
      ),
  ])

  const openingsOf = Map.groupBy(openings, row => row.userId)
  const rows = people.map(row => {
    const times = openingsOf.get(row.userId) ?? []
    const person: ResourcePerson = {
      id: row.userId,
      name: fullName(row),
      email: row.email,
      role: row.role === 'family' ? 'family' : 'staff',
      team: row.team,
      family: row.familyId && row.familyName ? { id: row.familyId, name: row.familyName } : null,
    }
    return {
      person,
      // Newest first: the first of the list is the last opening.
      firstAt: times.at(-1)?.viewedAt.toISOString() ?? null,
      lastAt: times[0]?.viewedAt.toISOString() ?? null,
      times: times.length,
      signedAt: row.request === 'signed' ? (row.signedAt?.toISOString() ?? null) : null,
      expected: row.inTeam || (row.request !== null && row.status === 'active'),
      sees: row.inArea || (row.request !== null && row.status === 'active'),
    }
  })
  for (const row of withoutAccount) {
    rows.push({
      person: {
        id: row.id,
        name: fullName(row) || (row.signedName ?? ''),
        email: row.email ?? '',
        role: 'family',
        team: null,
        family: { id: row.familyId, name: row.familyName },
      },
      firstAt: null,
      lastAt: null,
      times: 0,
      signedAt: row.request === 'signed' ? (row.signedAt?.toISOString() ?? null) : null,
      // As an account's request: counted while the family's account is active.
      expected: row.familyActive,
      sees: row.familyActive,
    })
  }
  const seen = rows.filter(row => row.times > 0 || row.signedAt)
  const latest = (row: (typeof rows)[number]) => row.lastAt ?? row.signedAt ?? ''
  const nameOf = new Map(rows.map(row => [row.person.id, row.person]))
  return {
    seen: seen.filter(row => row.expected).length,
    audience: rows.filter(row => row.expected).length,
    viewers: seen.sort((a, b) => (latest(a) < latest(b) ? 1 : -1)),
    missing: rows.filter(row => row.expected && !row.times && !row.signedAt).map(row => row.person),
    // Everyone who opened it is in `people`, but for an account that is an admin's now.
    log: openings
      .filter(row => nameOf.has(row.userId))
      .slice(0, LOG_MAX)
      .map(row => ({ userId: row.userId, at: row.viewedAt.toISOString() })),
    logged: openings.length,
  }
}
