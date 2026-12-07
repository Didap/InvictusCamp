// «Risorse» (docs/spec.md 3.6): the documents and links the administration puts there, for one team, both or the
// families, to read and accept or only to consult. To accept: every approved person of the teams that see it, or every
// family, is asked as with «Assegna» (assignDocument, one email each); whoever has no request yet (approved or
// registered later, re-enabled, moved to the team, after a restore) gets it when they open the resource. Who no longer
// sees it, because its visibility or their team changed, loses the request still to answer. Explicit imports only, so
// the database tests can load it.
import { and, asc, eq, exists, inArray, isNotNull, isNull, ne, not, notInArray, or, sql, type SQL } from 'drizzle-orm'
import type { MyResource, VisibilityResult } from '../../shared/types/documents'
import {
  STAFF_STATUSES,
  VISIBLE_TO,
  inStaffArea,
  type DocumentAudience,
  type ResourceVisibility,
  type StaffResourceMode,
  type StaffTeam,
} from '../../shared/utils/constants'
import { documents, files, signatureRequests, staffProfiles, users } from '../db/schema'
import type { EmailContext, EmailMessage } from '../emails/types'
import { outsideAreas, requireDocumentAccess, VISIBILITY_AREA, visibilitiesOf, type Areas } from './admin-areas'
import { writeAudit } from './audit'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import { lockTeams, neededContract, requestSignatures } from './signature-requests'
import { assertNotGenerated, assignDocument, cancelRequests, requireDocument, sourceOf } from './signatures'
import type { Actor } from './users'

const NOT_FOUND = 'Risorsa non trovata'
const STAFF_AREA = STAFF_STATUSES.filter(inStaffArea)

/** Who is asking: what they see depends on their role, and for the staff on their team. */
interface Viewer {
  id: string
  role: string
}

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

/** The resource is in the «Risorse» of the families. */
const forFamilies = (): SQL | undefined =>
  and(eq(documents.visibility, 'family'), isNotNull(documents.staffResource), isNull(documents.archivedAt))

/** What lets a person open the file or the link of a resource because of who it is for; none for other roles. */
function visibleTo(db: DbOrTx, viewer: Viewer): SQL | undefined {
  if (viewer.role === 'staff') return seenBy(db, viewer.id)
  return viewer.role === 'family' ? forFamilies() : undefined
}

const requestsOf = (db: DbOrTx, role: 'staff' | 'family'): SQL =>
  inArray(signatureRequests.userId, db.select({ id: users.id }).from(users).where(eq(users.role, role)))

/**
 * The requests that go when the `left` groups are no longer asked to accept the document, and only `asked` are: of the
 * staff, whoever is of none of the teams asked, but for the contracts their sessions need.
 */
function pendingOutside(
  db: DbOrTx,
  documentId: string,
  left: readonly DocumentAudience[],
  asked: readonly DocumentAudience[],
): SQL {
  const isTeam = (group: DocumentAudience): group is StaffTeam => group !== 'family'
  const teams = asked.filter(isTeam)
  return and(
    eq(signatureRequests.documentId, documentId),
    eq(signatureRequests.status, 'pending'),
    // Nobody left out: nothing to cancel.
    or(
      sql`false`,
      left.some(isTeam)
        ? and(
            requestsOf(db, 'staff'),
            not(neededContract(db)),
            teams.length
              ? notInArray(
                  signatureRequests.userId,
                  db.select({ id: staffProfiles.userId }).from(staffProfiles).where(inArray(staffProfiles.team, teams)),
                )
              : undefined,
          )
        : undefined,
      left.includes('family') ? requestsOf(db, 'family') : undefined,
    ),
  )!
}

// ─── The administration ─────────────────────────────────────────────────────────────────────────────

/**
 * Puts a resource in the «Risorse» of who sees it (one team, both, the families), to accept or to consult, or takes it
 * out (both null). To accept, those who did not have to before are asked: the approved people of a team, every family.
 * Leaving «to accept», or leaving out a group, cancels its requests still to answer. `dryRun` only counts both.
 */
export async function setStaffResource(
  db: DbOrTx,
  input: {
    documentId: string
    visibility: ResourceVisibility | null
    mode: StaffResourceMode | null
    dryRun?: boolean
    ctx: EmailContext
    /** The areas of who changes it: they own it, and show it only to their people (R4). */
    areas: Areas
    actor: Actor
  },
): Promise<{ result: VisibilityResult; messages: EmailMessage[] }> {
  await requireDocumentAccess(db, input.areas, input.documentId, 'owner')
  const allowed = visibilitiesOf(input.areas)
  if (input.visibility && allowed && !allowed.includes(input.visibility)) {
    throw outsideAreas('Puoi mostrare la risorsa solo alle persone delle tue aree')
  }
  if (!input.dryRun) await lockTeams(db)
  const document = await requireDocument(db, input.documentId, 'update')
  assertNotGenerated(document)
  if (document.archivedAt && input.visibility) throw new DomainError(409, 'La risorsa è archiviata: ripristinala prima')
  const dryRun = Boolean(input.dryRun)
  const nothing = { result: { asked: null, cancelled: 0, dryRun }, messages: [] }
  if (document.staffResource === input.mode && document.visibility === input.visibility) return nothing

  const groupsAsked = (mode: StaffResourceMode | null, visibility: ResourceVisibility | null) =>
    mode === 'accept' && visibility ? VISIBLE_TO[visibility] : []
  const before = groupsAsked(document.staffResource, document.visibility)
  const after = groupsAsked(input.mode, input.visibility)
  // Only the groups that did not have to: the others were asked already, and who was let off by hand stays so.
  const gained = after.filter(group => !before.includes(group))
  const teams = gained.filter(group => group !== 'family')
  const asked = gained.length
    ? await assignDocument(db, input.ctx, {
        documentId: document.id,
        // Families and teams never see the same resource: one target says it all. The teams travel in the target,
        // where the check of the areas reads them, and as they are: the visibility changes only after this.
        target: teams.length ? { type: 'all_staff', teams } : { type: 'all_families' },
        teams: teams.length ? teams : undefined,
        dryRun,
        areas: input.areas,
        actor: input.actor,
      })
    : null
  // Asking first is safe: whoever was just asked is of a group that stays.
  const left = before.filter(group => !after.includes(group))
  const outside = pendingOutside(db, document.id, left, after)
  const cancelled = dryRun ? await db.$count(signatureRequests, outside) : (await cancelRequests(db, outside)).length
  const result = { asked: asked?.result ?? null, cancelled, dryRun }
  if (dryRun) return { result, messages: [] }

  // Shown to other people, it belongs to their area (R4); taken out of «Risorse», it stays where it is.
  await db
    .update(documents)
    .set({
      staffResource: input.mode,
      visibility: input.visibility,
      ...(input.visibility ? { area: VISIBILITY_AREA[input.visibility] } : {}),
    })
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

// ─── Who it is for ──────────────────────────────────────────────────────────────────────────────────

/**
 * «Leggi il documento» on a resource without a request yet: made (or reopened) now, no email; its id, for /firma. The
 * rows that say it is theirs are locked: a change of visibility, or of team, waits for this request and then finds it.
 */
export async function openResource(db: DbOrTx, input: { viewer: Viewer; documentId: string }): Promise<string> {
  const { viewer, documentId } = input
  const toAccept = and(eq(documents.id, documentId), eq(documents.staffResource, 'accept'))
  const [document] =
    viewer.role === 'family'
      ? await db.select({ id: documents.id }).from(documents).where(and(toAccept, forFamilies())).for('share')
      : await db
          .select({ id: documents.id })
          .from(documents)
          .innerJoin(staffProfiles, eq(staffProfiles.userId, viewer.id))
          .where(and(toAccept, inArray(staffProfiles.status, STAFF_AREA), ofTheirTeam()))
          .for('share')
  if (!document) throw new DomainError(404, NOT_FOUND)
  const [created] = await requestSignatures(db, { documentId, userIds: [viewer.id] })
  if (created) return created.id
  const [request] = await db
    .select({ id: signatureRequests.id })
    .from(signatureRequests)
    .where(and(eq(signatureRequests.documentId, documentId), eq(signatureRequests.userId, viewer.id)))
  return request!.id
}

/** The «Risorse» of the signed-in person, or family: each with their request, for those to accept. */
export async function myResources(db: DbOrTx, viewer: Viewer): Promise<MyResource[]> {
  const rows = await db
    .select({ document: documents, file: files, request: signatureRequests })
    .from(documents)
    .leftJoin(staffProfiles, eq(staffProfiles.userId, viewer.id))
    .leftJoin(files, eq(files.id, documents.fileId))
    .leftJoin(
      signatureRequests,
      and(
        eq(signatureRequests.documentId, documents.id),
        eq(signatureRequests.userId, viewer.id),
        ne(signatureRequests.status, 'cancelled'),
        eq(documents.staffResource, 'accept'),
      ),
    )
    .where(viewer.role === 'family' ? forFamilies() : ofTheirTeam())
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

/** The person sees the resource the file is of: a family, or a staff member in the staff area (GET /api/files/:id). */
export async function isResourceFile(db: DbOrTx, viewer: Viewer, fileId: string): Promise<boolean> {
  const visible = visibleTo(db, viewer)
  if (!visible) return false
  const [row] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.fileId, fileId), visible))
    .limit(1)
  return Boolean(row)
}

/**
 * The address of a link for someone who may open it, by the rules of a file (GET /api/files/:id): the
 * administration, whoever it is assigned to (also archived), the teams or the families that see it; 404 for anyone
 * else. Rule and address come from one query: a change in between cannot give the address to who no longer sees it.
 */
export async function linkFor(db: DbOrTx, input: { documentId: string; user: Viewer }): Promise<string> {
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
        role === 'admin' ? undefined : or(assigned, visibleTo(db, input.user)),
      ),
    )
    .limit(1)
  if (!row?.url) throw new DomainError(404, NOT_FOUND)
  return row.url
}
