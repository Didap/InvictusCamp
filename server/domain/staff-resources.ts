// «Risorse» of staff and v-team (docs/spec.md 3.6): the documents and links the administration puts there, for one
// team or both, to read and accept or only to consult. To accept: every approved person of the teams that see it is
// asked as with «Assegna» (assignDocument, one email each); whoever has no request yet (approved later, re-enabled,
// moved to the team, after a restore) gets it when they open the resource. Who no longer sees it, because its
// visibility or their team changed, loses the request still to answer. Explicit imports only, so the database tests
// can load it.
import { and, asc, eq, exists, inArray, isNotNull, isNull, ne, not, notInArray, or, type SQL } from 'drizzle-orm'
import type { MyStaffResource, VisibilityResult } from '../../shared/types/documents'
import {
  STAFF_STATUSES,
  VISIBLE_TEAMS,
  inStaffArea,
  type ResourceVisibility,
  type StaffResourceMode,
  type StaffTeam,
} from '../../shared/utils/constants'
import { documents, files, signatureRequests, staffProfiles, users } from '../db/schema'
import type { EmailContext, EmailMessage } from '../emails/types'
import { writeAudit } from './audit'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import { lockTeams, neededContract, requestSignatures } from './signature-requests'
import { CANCELLED_REQUEST, assertNotGenerated, assignDocument, requireDocument, sourceOf } from './signatures'
import type { Actor } from './users'

const NOT_FOUND = 'Risorsa non trovata'
const STAFF_AREA = STAFF_STATUSES.filter(inStaffArea)

// ─── Who sees it ────────────────────────────────────────────────────────────────────────────────────

/** The resource is in the «Risorse» of the profile's team (`documents` and `staff_profiles` joined). */
function ofTheirTeam(): SQL | undefined {
  return and(
    isNotNull(documents.staffResource),
    isNull(documents.archivedAt),
    or(eq(documents.visibility, 'both'), eq(documents.visibility, staffProfiles.team)),
  )
}

/** A staff member in the staff area sees the resource: what lets them open its file or its link. */
function seenBy(db: DbOrTx, userId: string): SQL {
  return exists(
    db
      .select({ id: staffProfiles.id })
      .from(staffProfiles)
      .where(and(eq(staffProfiles.userId, userId), inArray(staffProfiles.status, STAFF_AREA), ofTheirTeam())),
  )
}

/** Requests of staff and v-team still to answer, but for the contracts their sessions need. */
function staffPending(db: DbOrTx): SQL | undefined {
  return and(
    eq(signatureRequests.status, 'pending'),
    inArray(signatureRequests.userId, db.select({ id: users.id }).from(users).where(eq(users.role, 'staff'))),
    not(neededContract(db)),
  )
}

/** The requests that go when only `teams` are asked to accept the document: whoever is of none of them. */
function pendingOutside(db: DbOrTx, documentId: string, teams: readonly StaffTeam[]): SQL | undefined {
  return and(
    eq(signatureRequests.documentId, documentId),
    staffPending(db),
    teams.length
      ? notInArray(
          signatureRequests.userId,
          db
            .select({ id: staffProfiles.userId })
            .from(staffProfiles)
            .where(inArray(staffProfiles.team, [...teams])),
        )
      : undefined,
  )
}

// ─── The administration ─────────────────────────────────────────────────────────────────────────────

/**
 * Puts a resource in the «Risorse» of the teams that see it, to accept or to consult, or takes it out (both null).
 * To accept, the approved people of the teams that did not have to before are asked. Leaving «to accept», or leaving
 * out a team, cancels the requests of that team still to answer. `dryRun` only counts both.
 */
export async function setStaffResource(
  db: DbOrTx,
  input: {
    documentId: string
    visibility: ResourceVisibility | null
    mode: StaffResourceMode | null
    dryRun?: boolean
    ctx: EmailContext
    actor: Actor
  },
): Promise<{ result: VisibilityResult; messages: EmailMessage[] }> {
  if (!input.dryRun) await lockTeams(db)
  const document = await requireDocument(db, input.documentId, 'update')
  assertNotGenerated(document)
  if (document.archivedAt && input.visibility) throw new DomainError(409, 'La risorsa è archiviata: ripristinala prima')
  const dryRun = Boolean(input.dryRun)
  const nothing = { result: { asked: null, cancelled: 0, dryRun }, messages: [] }
  if (document.staffResource === input.mode && document.visibility === input.visibility) return nothing

  const teamsAsked = (mode: StaffResourceMode | null, visibility: ResourceVisibility | null): readonly StaffTeam[] =>
    mode === 'accept' && visibility ? VISIBLE_TEAMS[visibility] : []
  const before = teamsAsked(document.staffResource, document.visibility)
  const after = teamsAsked(input.mode, input.visibility)
  // Only the teams that did not have to: the others were asked already, and who was let off by hand stays so.
  const gained = after.filter(team => !before.includes(team))
  const asked = gained.length
    ? await assignDocument(db, input.ctx, {
        documentId: document.id,
        target: { type: 'all_staff', teams: gained },
        ...(input.visibility ? { visibility: input.visibility } : {}),
        dryRun,
        actor: input.actor,
      })
    : null
  // Asking first is safe: whoever was just asked is of a team that stays.
  const leaving = before.some(team => !after.includes(team))
  const outside = pendingOutside(db, document.id, after)
  let cancelled = 0
  if (leaving && dryRun) cancelled = await db.$count(signatureRequests, outside)
  else if (leaving) {
    const rows = await db
      .update(signatureRequests)
      .set(CANCELLED_REQUEST)
      .where(outside)
      .returning({ id: signatureRequests.id })
    cancelled = rows.length
  }
  const result = { asked: asked?.result ?? null, cancelled, dryRun }
  if (dryRun) return { result, messages: [] }

  await db
    .update(documents)
    .set({ staffResource: input.mode, visibility: input.visibility })
    .where(eq(documents.id, document.id))
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'document.staff_resource',
    entityType: 'document',
    entityId: document.id,
    data: {
      from: document.staffResource,
      to: input.mode,
      visibilityFrom: document.visibility,
      visibilityTo: input.visibility,
      cancelled,
    },
    ip: input.actor.ip ?? null,
  })
  return { result, messages: asked?.messages ?? [] }
}

// ─── Staff and v-team ───────────────────────────────────────────────────────────────────────────────

/** «Leggi il documento» on a resource without a request yet: made (or reopened) now, no email; its id, for /firma. */
export async function openStaffResource(db: DbOrTx, input: { userId: string; documentId: string }): Promise<string> {
  // Both rows locked: a change of visibility, or of team, waits for this request and then finds it.
  const [document] = await db
    .select({ id: documents.id })
    .from(documents)
    .innerJoin(staffProfiles, eq(staffProfiles.userId, input.userId))
    .where(
      and(
        eq(documents.id, input.documentId),
        eq(documents.staffResource, 'accept'),
        inArray(staffProfiles.status, STAFF_AREA),
        ofTheirTeam(),
      ),
    )
    .for('share')
  if (!document) throw new DomainError(404, NOT_FOUND)
  const [created] = await requestSignatures(db, { documentId: document.id, userIds: [input.userId] })
  if (created) return created.id
  const [request] = await db
    .select({ id: signatureRequests.id })
    .from(signatureRequests)
    .where(and(eq(signatureRequests.documentId, document.id), eq(signatureRequests.userId, input.userId)))
  return request!.id
}

/** The «Risorse» of the signed-in person: each with their request, for those to accept. */
export async function myStaffResources(db: DbOrTx, userId: string): Promise<MyStaffResource[]> {
  const rows = await db
    .select({ document: documents, file: files, request: signatureRequests })
    .from(documents)
    .innerJoin(staffProfiles, eq(staffProfiles.userId, userId))
    .leftJoin(files, eq(files.id, documents.fileId))
    .leftJoin(
      signatureRequests,
      and(
        eq(signatureRequests.documentId, documents.id),
        eq(signatureRequests.userId, userId),
        ne(signatureRequests.status, 'cancelled'),
        eq(documents.staffResource, 'accept'),
      ),
    )
    .where(ofTheirTeam())
    .orderBy(asc(documents.title))
  return rows.map(({ document, file, request }) => ({
    id: document.id,
    title: document.title,
    description: document.description,
    category: document.category,
    mode: document.staffResource!,
    ...sourceOf(document, file),
    requiresSignature: document.requiresSignature,
    request: request && { id: request.id, status: request.status, signedAt: request.signedAt?.toISOString() ?? null },
  }))
}

/** A staff member in the staff area may open the file of a resource of their team (GET /api/files/:id). */
export async function isStaffResourceFile(db: DbOrTx, userId: string, fileId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.fileId, fileId), seenBy(db, userId)))
    .limit(1)
  return Boolean(row)
}

/**
 * The address of a link for someone who may open it, by the rules of a file (GET /api/files/:id): the
 * administration, whoever it is assigned to (also archived), the teams that see it; 404 for anyone else. Rule and
 * address come from one query: a change in between cannot give the address to who no longer sees it.
 */
export async function linkFor(
  db: DbOrTx,
  input: { documentId: string; user: { id: string; role: string } },
): Promise<string> {
  const { id: userId, role } = input.user
  const assigned = inArray(
    documents.id,
    db
      .select({ id: signatureRequests.documentId })
      .from(signatureRequests)
      .where(and(eq(signatureRequests.userId, userId), ne(signatureRequests.status, 'cancelled'))),
  )
  const [row] = await db
    .select({ url: documents.url })
    .from(documents)
    .where(
      and(
        eq(documents.id, input.documentId),
        isNotNull(documents.url),
        role === 'admin' ? undefined : or(assigned, role === 'staff' ? seenBy(db, userId) : undefined),
      ),
    )
    .limit(1)
  if (!row?.url) throw new DomainError(404, NOT_FOUND)
  return row.url
}
