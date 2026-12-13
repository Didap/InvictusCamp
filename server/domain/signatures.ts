// The resources area (docs/spec.md 3.6): documents and links of the administration, who they go to, reminders,
// cancellations, the archive, and the signature itself: a simple electronic signature (FES) confirmed
// by a one-time code sent by email. Signing records time, IP, user agent, the typed name and the
// SHA-256 of the original, then stores the signed copy: the original with a certificate page appended.
// A document "to read" (requiresSignature false) is confirmed with a tick, without a code or a copy; a link is
// always to read, and has neither file nor SHA-256. Who sees a resource in «Risorse» is staff-resources.ts.
import { and, asc, desc, eq, inArray, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm'
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type {
  AssignablePerson,
  AssignResult,
  AssignTarget,
  DocumentDetail,
  DocumentListItem,
  DocumentOptions,
  DocumentOwner,
  MySignatureItem,
  ResourceSource,
  SignatureCodeState,
  SignaturePage,
  SignatureRequestRow,
} from '../../shared/types/documents'
import {
  DOCUMENT_AUDIENCES,
  LOCALE,
  RELEASE_APPROVALS,
  TIME_ZONE,
  VISIBLE_TEAMS,
  VISIBLE_TO,
  type DocumentArea,
  type DocumentAudience,
  type DocumentCategory,
  type DocumentFormat,
  type ResourceVisibility,
  type StaffTeam,
} from '../../shared/utils/constants'
import { hasArea, isGeneral } from '../../shared/utils/admin-areas'
import { todayIso } from '../../shared/utils/dates'
import { fullName } from '../../shared/utils/format'
import {
  campSessions,
  documents,
  families,
  familyMembers,
  files,
  sessionFamilies,
  sessionStaff,
  signatureRequests,
  staffProfiles,
  users,
} from '../db/schema'
import { signatureSignedEmail } from '../emails/documents'
import { signatureOtpEmail } from '../emails/signatures'
import type { EmailContext, EmailMessage } from '../emails/types'
import {
  accountOfAreas,
  areaOfUser,
  documentsSeenBy,
  newDocumentArea,
  outsideAreas,
  ownedDocuments,
  requestAccess,
  requestsOfAreas,
  requireAccountOfAreas,
  requireDocumentAccess,
  requireTargetOfAreas,
  type Areas,
} from './admin-areas'
import { writeAudit } from './audit'
import { otpCode, safeEqualHex, sha256 } from './crypto'
import type { DbOrTx } from './db'
import { withdrawRequestEmails } from './email-quota'
import { activeFamily, approvedStaff, viewSummaries } from './document-views'
import { isSignatureLinkToken } from './signature-links'
import {
  lockTeams,
  requestAccountId,
  requestSignatures,
  signatureRequestEmails,
  signerContact,
} from './signature-requests'
import { cleanName, deleteStoredFile, readStoredFile, storeFile, type FileRow } from './storage'
import { DomainError } from './errors'
import { toWinAnsi, wrap } from './pdf'

/** A code is valid 10 minutes, a new one can be asked after 60 seconds, 5 attempts per code. */
export const CODE_TTL_MS = 10 * 60_000
export const CODE_RESEND_MS = 60_000
export const CODE_MAX_ATTEMPTS = 5
export const SIGNATURE_METHOD = 'Firma elettronica semplice con codice OTP inviato via email'

// ─── Errors ─────────────────────────────────────────────────────────────────────────────────────────

function fail(statusCode: number, message: string, data?: Record<string, unknown>): DomainError {
  return new DomainError(statusCode, message, data)
}

interface Actor {
  userId: string
  ip?: string | null
}

// ─── Documents ──────────────────────────────────────────────────────────────────────────────────────

type DocumentRow = typeof documents.$inferSelect

/**
 * Document locks, held until the end of the transaction: what changes the file, whether it is to sign
 * or whether it is archived takes `update`; signing and assigning take `share`. So a replacement waits
 * for the signatures in progress and counts them, and a signature never lands on a file being replaced.
 */
type DocumentLock = 'update' | 'share'

export async function requireDocument(db: DbOrTx, documentId: string, lock?: DocumentLock): Promise<DocumentRow> {
  const query = db.select().from(documents).where(eq(documents.id, documentId)).limit(1)
  const [row] = lock ? await query.for(lock) : await query
  if (!row) throw fail(404, 'Risorsa non trovata')
  return row
}

/** A PDF or a link: exactly one of the two, by the CHECK of the table. */
export function formatOf(document: Pick<DocumentRow, 'url'>): DocumentFormat {
  return document.url === null ? 'pdf' : 'link'
}

/** What a person opens, as its DTOs say it: the address of a link only by its site (ResourceSource). */
export function sourceOf(document: Pick<DocumentRow, 'url'>, file: FileRow | null): ResourceSource {
  return {
    format: formatOf(document),
    file: file && {
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      createdAt: file.createdAt.toISOString(),
    },
    linkHost: document.url && new URL(document.url).host.replace(/^www\./, ''),
  }
}

// A document the gestionale prepares for one person has its owner: a family's release (releases.ts) or a staff
// member's sheet (staff-sheets.ts). Never changed, assigned or restored by hand.
const NOT_GENERATED = and(isNull(documents.familyId), isNull(documents.staffUserId))
const GENERATED = sql<boolean>`not ${NOT_GENERATED}`
/** Whose it is, from the document: the requests of an archived one are cancelled and say nothing. */
function whoseIs(document: Pick<DocumentRow, 'familyId' | 'staffUserId'>) {
  const owner: DocumentOwner | null = document.familyId ? 'family' : document.staffUserId ? 'staff' : null
  return { generated: owner !== null, owner }
}

/** A request no longer to answer: its code goes too. */
const CANCELLED_REQUEST = { status: 'cancelled', otpHash: null, otpExpiresAt: null, otpAttempts: 0 } as const

/**
 * Cancels the requests still to answer among these: what was signed stays. No email leaves, and those still in the
 * queue that ask for them are taken back.
 */
export async function cancelRequests(
  db: DbOrTx,
  which: SQL,
): Promise<{ id: string; documentId: string; userId: string | null }[]> {
  const rows = await db
    .update(signatureRequests)
    .set(CANCELLED_REQUEST)
    .where(and(eq(signatureRequests.status, 'pending'), which))
    .returning({
      id: signatureRequests.id,
      documentId: signatureRequests.documentId,
      userId: signatureRequests.userId,
    })
  await withdrawRequestEmails(
    db,
    rows.map(row => row.id),
  )
  return rows
}

export function assertNotGenerated(document: { familyId: string | null; staffUserId: string | null }) {
  if (document.familyId) throw fail(409, 'È la liberatoria di una famiglia: la prepara e la aggiorna il gestionale')
  if (document.staffUserId) {
    throw fail(409, 'È la scheda personale di una persona dello staff: la prepara e la aggiorna il gestionale')
  }
}

async function requireSession(db: DbOrTx, sessionId: string): Promise<void> {
  const [row] = await db
    .select({ id: campSessions.id })
    .from(campSessions)
    .where(eq(campSessions.id, sessionId))
    .limit(1)
  if (!row) throw fail(400, 'Sessione non trovata')
}

/** A PDF that pdf-lib can open (the certificate page is appended to it): not encrypted, not broken. */
export async function assertReadablePdf(data: Uint8Array): Promise<void> {
  try {
    await PDFDocument.load(data, { updateMetadata: false })
  } catch {
    throw fail(422, 'Non riesco a leggere questo PDF: se è protetto da password, carica una copia senza protezione')
  }
}

export interface DocumentFields {
  title: string
  category: DocumentCategory
  description?: string | null
  requiresSignature: boolean
  sessionId?: string | null
  /** The area chosen for a resource only for who it is assigned to (newDocumentArea); changed only by the general area. */
  area?: DocumentArea | null
}

/** A new resource goes in the «Risorse» of the teams that see it only to consult: nobody is asked anything. */
function resourceColumns(visibility: ResourceVisibility | null | undefined) {
  return visibility ? ({ visibility, staffResource: 'consult' } as const) : {}
}

/** Stores an uploaded PDF and records the document. Returns its id. */
export async function createDocument(
  db: DbOrTx,
  uploadsDir: string,
  input: {
    data: Uint8Array
    filename: string
    fields: DocumentFields & { visibility?: ResourceVisibility | null }
    /** The areas of who makes it: the area of the resource, and who it may be shown to (R4). */
    areas: Areas
    actor: Actor
  },
): Promise<string> {
  const area = newDocumentArea(input.areas, input.fields)
  await assertReadablePdf(input.data)
  if (input.fields.sessionId) await requireSession(db, input.fields.sessionId)
  const file = await storeFile(db, uploadsDir, {
    data: input.data,
    originalName: input.filename,
    mimeType: 'application/pdf',
    purpose: 'document',
    ownerUserId: null,
    uploadedBy: input.actor.userId,
  })
  const [row] = await db
    .insert(documents)
    .values({
      title: input.fields.title,
      category: input.fields.category,
      description: input.fields.description || null,
      requiresSignature: input.fields.requiresSignature,
      sessionId: input.fields.sessionId ?? null,
      fileId: file.id,
      area,
      createdBy: input.actor.userId,
      ...resourceColumns(input.fields.visibility),
    })
    .returning({ id: documents.id })
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'document.create',
    entityType: 'document',
    entityId: row!.id,
    data: {
      title: input.fields.title,
      requiresSignature: input.fields.requiresSignature,
      visibility: input.fields.visibility ?? null,
      area,
    },
    ip: input.actor.ip,
  })
  return row!.id
}

/** Records a link: always to read. Returns its id. */
export async function createLink(
  db: DbOrTx,
  input: {
    url: string
    fields: Omit<DocumentFields, 'requiresSignature'> & { visibility: ResourceVisibility | null }
    areas: Areas
    actor: Actor
  },
): Promise<string> {
  const area = newDocumentArea(input.areas, input.fields)
  if (input.fields.sessionId) await requireSession(db, input.fields.sessionId)
  const [row] = await db
    .insert(documents)
    .values({
      title: input.fields.title,
      category: input.fields.category,
      description: input.fields.description || null,
      requiresSignature: false,
      sessionId: input.fields.sessionId ?? null,
      url: input.url,
      area,
      createdBy: input.actor.userId,
      ...resourceColumns(input.fields.visibility),
    })
    .returning({ id: documents.id })
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'document.create',
    entityType: 'document',
    entityId: row!.id,
    data: { title: input.fields.title, url: input.url, visibility: input.fields.visibility, area },
    ip: input.actor.ip,
  })
  return row!.id
}

/**
 * Stores the PDF the gestionale prepared for one person, records it with its owner and the digest of what it was
 * written from, and asks `accountId` to sign it, or (`selfSigned`) the person of the release, without an account.
 * The caller archives the one it replaces first, audits, and emails the requests (signatureRequestEmails).
 */
export async function createGeneratedDocument(
  db: DbOrTx,
  uploadsDir: string,
  input: {
    owner: { familyId: string; memberId: string } | { staffUserId: string }
    /** The account the PDF belongs to: the family's, or the staff member's. */
    accountId: string
    /** The release of who signs their own without an account (cardSigner `self`): they sign it, not the account. */
    selfSigned?: boolean
    title: string
    description: string
    category: DocumentCategory
    pdf: Uint8Array
    sourceDigest: string
  },
): Promise<{ documentId: string; requestIds: string[] }> {
  const file = await storeFile(db, uploadsDir, {
    data: input.pdf,
    originalName: `${input.title}.pdf`,
    mimeType: 'application/pdf',
    purpose: 'document',
    ownerUserId: input.accountId,
  })
  const [document] = await db
    .insert(documents)
    .values({
      ...input.owner,
      title: input.title,
      description: input.description,
      category: input.category,
      fileId: file.id,
      requiresSignature: true,
      sourceDigest: input.sourceDigest,
      area: 'familyId' in input.owner ? 'family' : await sheetArea(db, input.owner.staffUserId),
    })
    .returning({ id: documents.id })
  if (input.selfSigned && 'memberId' in input.owner) {
    const [request] = await db
      .insert(signatureRequests)
      .values({ documentId: document!.id, memberId: input.owner.memberId })
      .returning({ id: signatureRequests.id })
    return { documentId: document!.id, requestIds: [request!.id] }
  }
  const requests = await requestSignatures(db, { documentId: document!.id, userIds: [input.accountId] })
  return { documentId: document!.id, requestIds: requests.map(request => request.id) }
}

/** The area of the personal sheet of a person: the one of their team (R4); setStaffTeam moves it with them. */
export async function sheetArea(db: DbOrTx, staffUserId: string): Promise<DocumentArea> {
  // A person of staff or v-team is of the general area or of the v-team's (R3), never of the families'.
  return (await areaOfUser(db, staffUserId)) ?? 'general'
}

async function signedCount(db: DbOrTx, documentId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(signatureRequests)
    .where(and(eq(signatureRequests.documentId, documentId), eq(signatureRequests.status, 'signed')))
  return row?.count ?? 0
}

/**
 * Edits the details. Whether it must be signed, and the address of a link, change only while nobody has signed or
 * read it. A PDF stays a PDF and a link a link.
 */
export async function updateDocument(
  db: DbOrTx,
  input: { documentId: string; fields: DocumentFields & { url?: string }; areas: Areas; actor: Actor },
): Promise<void> {
  await requireDocumentAccess(db, input.areas, input.documentId, 'owner')
  const document = await requireDocument(db, input.documentId, 'update')
  assertNotGenerated(document)
  const area = input.fields.area ?? document.area
  if (area !== document.area && !isGeneral(input.areas)) {
    throw outsideAreas('L’area di una risorsa la cambia solo chi ha l’area Generale')
  }
  const isLink = formatOf(document) === 'link'
  if (isLink && input.fields.requiresSignature) throw fail(400, 'Un link si legge soltanto: non si firma')
  if (!isLink && input.fields.url) throw fail(400, 'È un PDF: non ha un indirizzo')
  const url = isLink ? (input.fields.url ?? document.url) : null
  const changed = url !== document.url
  if (
    (changed || document.requiresSignature !== input.fields.requiresSignature) &&
    (await signedCount(db, document.id)) > 0
  ) {
    throw fail(
      409,
      changed
        ? 'Qualcuno ha già confermato di averlo letto: aggiungi un link nuovo invece di cambiare l’indirizzo'
        : 'Qualcuno lo ha già firmato o letto: non puoi più cambiare se va firmato',
    )
  }
  if (input.fields.sessionId) await requireSession(db, input.fields.sessionId)
  await db
    .update(documents)
    .set({
      title: input.fields.title,
      category: input.fields.category,
      description: input.fields.description || null,
      requiresSignature: input.fields.requiresSignature,
      sessionId: input.fields.sessionId ?? null,
      url,
      area,
    })
    .where(eq(documents.id, document.id))
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'document.update',
    entityType: 'document',
    entityId: document.id,
    data: {
      title: input.fields.title,
      ...(changed ? { url, previousUrl: document.url } : {}),
      ...(area !== document.area ? { area, previousArea: document.area } : {}),
    },
    ip: input.actor.ip,
  })
}

/** Replaces the PDF of a document nobody has signed yet. Codes already sent stop working. */
export async function replaceDocumentFile(
  db: DbOrTx,
  uploadsDir: string,
  input: { documentId: string; data: Uint8Array; filename: string; areas: Areas; actor: Actor },
): Promise<{ oldFileId: string }> {
  await requireDocumentAccess(db, input.areas, input.documentId, 'owner')
  const document = await requireDocument(db, input.documentId, 'update')
  assertNotGenerated(document)
  const oldFileId = document.fileId
  if (!oldFileId) throw fail(409, 'È un link: cambia il suo indirizzo da «Modifica i dettagli»')
  if ((await signedCount(db, document.id)) > 0) {
    throw fail(409, 'Qualcuno lo ha già firmato o letto: aggiungi una risorsa nuova invece di sostituirlo')
  }
  await assertReadablePdf(input.data)
  const file = await storeFile(db, uploadsDir, {
    data: input.data,
    originalName: input.filename,
    mimeType: 'application/pdf',
    purpose: 'document',
    ownerUserId: null,
    uploadedBy: input.actor.userId,
  })
  await db.update(documents).set({ fileId: file.id }).where(eq(documents.id, document.id))
  await db
    .update(signatureRequests)
    .set({ otpHash: null, otpExpiresAt: null, otpAttempts: 0 })
    .where(and(eq(signatureRequests.documentId, document.id), eq(signatureRequests.status, 'pending')))
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'document.replace_file',
    entityType: 'document',
    entityId: document.id,
    data: { sha256: file.sha256 },
    ip: input.actor.ip,
  })
  return { oldFileId }
}

/** Removes the bytes of a replaced file (call after the transaction that replaced it). */
export async function removeReplacedFile(db: DbOrTx, uploadsDir: string, fileId: string): Promise<void> {
  await deleteStoredFile(db, uploadsDir, fileId)
}

/**
 * Archives (or restores) a document. Archiving cancels the requests still to sign, without emails:
 * an archived document cannot be signed nor assigned. Restoring does not reopen them.
 */
export async function setDocumentArchived(
  db: DbOrTx,
  input: { documentId: string; archived: boolean; areas: Areas; actor: Actor },
): Promise<{ cancelled: number }> {
  await requireDocumentAccess(db, input.areas, input.documentId, 'owner')
  const document = await requireDocument(db, input.documentId, 'update')
  if (Boolean(document.archivedAt) === input.archived) return { cancelled: 0 }
  // A release replaced or withdrawn stays so: the gestionale prepares the one in force.
  if (!input.archived) assertNotGenerated(document)
  await db
    .update(documents)
    .set({ archivedAt: input.archived ? new Date() : null })
    .where(eq(documents.id, document.id))
  let cancelled = 0
  if (input.archived) {
    cancelled = (await cancelRequests(db, eq(signatureRequests.documentId, document.id))).length
  }
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: input.archived ? 'document.archive' : 'document.restore',
    entityType: 'document',
    entityId: document.id,
    data: { cancelled },
    ip: input.actor.ip,
  })
  return { cancelled }
}

// ─── Assignment, reminders, cancellation ────────────────────────────────────────────────────────────

/**
 * The active accounts a target resolves to, without duplicates: chosen family or staff accounts, all
 * families, all approved staff, the titolari of a session invited or confirmed, its accepted staff. `teams`
 * keeps the staff targets to those teams.
 */
export async function resolveAssignees(
  db: DbOrTx,
  target: AssignTarget,
  teams?: readonly StaffTeam[],
): Promise<string[]> {
  const active = eq(users.status, 'active')
  const ofTeams = teams ? inArray(staffProfiles.team, [...teams]) : undefined
  let rows: { id: string }[]
  switch (target.type) {
    case 'users':
      if (!target.userIds.length) return []
      rows = await db
        .select({ id: users.id })
        .from(users)
        .where(and(inArray(users.id, target.userIds), active, inArray(users.role, ['family', 'staff'])))
      break
    case 'all_families':
      rows = await db
        .select({ id: users.id })
        .from(users)
        .innerJoin(families, eq(families.userId, users.id))
        .where(activeFamily)
      break
    case 'all_staff':
      rows = await db
        .select({ id: users.id })
        .from(users)
        .innerJoin(staffProfiles, eq(staffProfiles.userId, users.id))
        .where(and(approvedStaff, ofTeams))
      break
    case 'session_families':
      await requireSession(db, target.sessionId)
      rows = await db
        .select({ id: users.id })
        .from(sessionFamilies)
        .innerJoin(families, eq(families.id, sessionFamilies.familyId))
        .innerJoin(users, eq(users.id, families.userId))
        .where(
          and(
            eq(sessionFamilies.sessionId, target.sessionId),
            eq(sessionFamilies.kind, 'slot'),
            inArray(sessionFamilies.status, ['invited', 'confirmed']),
            active,
          ),
        )
      break
    case 'session_staff':
      await requireSession(db, target.sessionId)
      rows = await db
        .select({ id: users.id })
        .from(sessionStaff)
        .innerJoin(users, eq(users.id, sessionStaff.userId))
        .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
        .where(and(eq(sessionStaff.sessionId, target.sessionId), eq(sessionStaff.status, 'accepted'), active, ofTeams))
      break
  }
  return [...new Set(rows.map(row => row.id))]
}

/** The teams a staff target is kept to: the ones it names, if any, among those that see the resource. */
function teamsOf(target: AssignTarget, visibility: ResourceVisibility | null): readonly StaffTeam[] | undefined {
  if (target.type !== 'all_staff' && target.type !== 'session_staff') return undefined
  const named = target.teams
  const visible = visibility ? VISIBLE_TEAMS[visibility] : undefined
  return named && visible ? named.filter(team => visible.includes(team)) : (named ?? visible)
}

/**
 * Assigns a document to a target: one request per person (idempotent, cancelled ones reopen) and one
 * email per new request. `dryRun` only counts, for the confirmation ("Partiranno N email"). The staff, or the staff of
 * a session, of a resource one team sees are the people of that team (`teams`: of those that are about to); chosen
 * people are always the administration's.
 */
export async function assignDocument(
  db: DbOrTx,
  ctx: EmailContext,
  input: {
    documentId: string
    target: AssignTarget
    teams?: readonly StaffTeam[]
    dueDate?: string | null
    dryRun?: boolean
    /** The areas of who assigns: they own the resource, and the people are theirs (R4). */
    areas: Areas
    actor: Actor
  },
): Promise<{ result: AssignResult; messages: EmailMessage[] }> {
  await requireDocumentAccess(db, input.areas, input.documentId, 'owner')
  await requireTargetOfAreas(db, input.areas, input.target)
  if (input.target.type === 'all_staff' && !input.dryRun) await lockTeams(db)
  const document = await requireDocument(db, input.documentId, 'share')
  if (document.archivedAt) throw fail(409, 'La risorsa è archiviata: ripristinala prima di assegnarla')
  assertNotGenerated(document)
  if (input.dueDate && input.dueDate < todayIso()) throw fail(400, 'La scadenza non può essere nel passato')
  const teams = input.teams ?? teamsOf(input.target, document.visibility)
  const userIds = await resolveAssignees(db, input.target, teams)
  const existing = userIds.length
    ? await db
        .select({ userId: signatureRequests.userId })
        .from(signatureRequests)
        .where(
          and(
            eq(signatureRequests.documentId, document.id),
            inArray(signatureRequests.userId, userIds),
            ne(signatureRequests.status, 'cancelled'),
          ),
        )
    : []
  const counts = { recipients: userIds.length, alreadyAssigned: existing.length }
  if (input.dryRun) {
    return { result: { ...counts, created: userIds.length - existing.length, dryRun: true }, messages: [] }
  }
  const sessionId = 'sessionId' in input.target ? input.target.sessionId : document.sessionId
  const created = await requestSignatures(db, {
    documentId: document.id,
    userIds,
    sessionId,
    requestedBy: input.actor.userId,
    dueDate: input.dueDate ?? null,
  })
  const messages = await signatureRequestEmails(
    db,
    ctx,
    created.map(row => row.id),
  )
  if (created.length) {
    await writeAudit(db, {
      actorUserId: input.actor.userId,
      action: 'signature.assign',
      entityType: 'document',
      entityId: document.id,
      data: { target: input.target.type, ...(teams ? { teams } : {}), sessionId, created: created.length },
      ip: input.actor.ip,
    })
  }
  return { result: { ...counts, created: created.length, dryRun: false }, messages }
}

/** Reminds one request, or every pending request of a document. */
export async function remindRequests(
  db: DbOrTx,
  ctx: EmailContext,
  input: { requestId?: string; documentId?: string; areas: Areas; actor: Actor },
): Promise<EmailMessage[]> {
  let ids: string[]
  if (input.requestId) {
    // Of a resource of theirs, or of one of their people.
    await requestAccess(db, input.areas, input.requestId)
    const [row] = await db
      .select({ status: signatureRequests.status })
      .from(signatureRequests)
      .where(eq(signatureRequests.id, input.requestId))
      .limit(1)
    if (!row) throw fail(404, 'Richiesta non trovata')
    if (row.status !== 'pending') throw fail(409, 'Si può sollecitare solo chi deve ancora firmare')
    ids = [input.requestId]
  } else if (input.documentId) {
    // Who does not own the resource reminds only their people.
    const access = await requireDocumentAccess(db, input.areas, input.documentId, 'people')
    const rows = await db
      .select({ id: signatureRequests.id })
      .from(signatureRequests)
      .where(
        and(
          eq(signatureRequests.documentId, input.documentId),
          eq(signatureRequests.status, 'pending'),
          access === 'people' ? requestsOfAreas(input.areas) : undefined,
        ),
      )
    ids = rows.map(row => row.id)
  } else return []
  if (!ids.length) return []
  await db.update(signatureRequests).set({ remindedAt: new Date() }).where(inArray(signatureRequests.id, ids))
  const messages = await signatureRequestEmails(db, ctx, ids, { reminder: true })
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'signature.remind',
    entityType: input.requestId ? 'signature_request' : 'document',
    entityId: input.requestId ?? input.documentId,
    data: { emails: messages.length },
    ip: input.actor.ip,
  })
  return messages
}

/** Cancels a request still to sign: the person can no longer sign it. No email. */
export async function cancelRequest(
  db: DbOrTx,
  input: { requestId: string; areas: Areas; actor: Actor },
): Promise<void> {
  if (!(await requestAccess(db, input.areas, input.requestId))) {
    throw outsideAreas('La risorsa è di un’altra area: la richiesta la annulla chi la gestisce')
  }
  const [target] = await db
    .select({ familyId: documents.familyId, staffUserId: documents.staffUserId })
    .from(signatureRequests)
    .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
    .where(eq(signatureRequests.id, input.requestId))
  if (target) assertNotGenerated(target)
  const [row] = await cancelRequests(db, eq(signatureRequests.id, input.requestId))
  if (!row) {
    const [exists] = await db
      .select({ id: signatureRequests.id })
      .from(signatureRequests)
      .where(eq(signatureRequests.id, input.requestId))
      .limit(1)
    throw exists
      ? fail(409, 'Si può annullare solo una richiesta ancora da firmare')
      : fail(404, 'Richiesta non trovata')
  }
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'signature.cancel',
    entityType: 'signature_request',
    entityId: input.requestId,
    data: { documentId: row.documentId, userId: row.userId },
    ip: input.actor.ip,
  })
}

// ─── Signing ────────────────────────────────────────────────────────────────────────────────────────

function codeHash(requestId: string, code: string): string {
  return sha256(`${requestId}:${code}`)
}

function codeState(expiresAt: Date, attempts: number): SignatureCodeState {
  return {
    expiresAt: expiresAt.toISOString(),
    resendAt: new Date(expiresAt.getTime() - CODE_TTL_MS + CODE_RESEND_MS).toISOString(),
    attemptsLeft: Math.max(0, CODE_MAX_ATTEMPTS - attempts),
  }
}

/**
 * Who opens a request (server/utils/signature-link.ts, requireSigner): the signed-in account it is for, or whoever
 * has the link of a request signed without an account, its token checked with the server's key (signature-links.ts).
 */
export type SignerAccess = { userId: string } | { linkToken: string; linkKey: string }

/** Whether `access` opens this request: its account, or the link of a request signed without one. */
function opens(access: SignerAccess, request: { id: string; userId: string | null; memberId: string | null }) {
  return 'userId' in access
    ? request.userId === access.userId
    : request.memberId !== null && isSignatureLinkToken(access.linkKey, request.id, access.linkToken)
}

/**
 * A request with its document, file (none for a link) and who signs it: their name and email, and the account the
 * signed copy belongs to (theirs, or the family's for who signs without one).
 */
async function requestWithSigner(db: DbOrTx, requestId: string) {
  const [row] = await db
    .select({
      request: signatureRequests,
      document: documents,
      file: files,
      signer: { ...signerContact, ownerUserId: users.id },
    })
    .from(signatureRequests)
    .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
    .leftJoin(files, eq(files.id, documents.fileId))
    .innerJoin(users, eq(users.id, requestAccountId))
    .leftJoin(familyMembers, eq(familyMembers.id, signatureRequests.memberId))
    .where(eq(signatureRequests.id, requestId))
    .limit(1)
  return row
}

/**
 * 404 unless `access` opens the request. The link of who signs without an account opens nothing once the request is
 * cancelled or its release no longer in force.
 */
function assertOpens(access: SignerAccess, row: Awaited<ReturnType<typeof requestWithSigner>>): asserts row {
  if (
    !row ||
    !opens(access, row.request) ||
    (row.request.memberId && (row.request.status === 'cancelled' || row.document.archivedAt))
  ) {
    throw fail(404, 'Documento non trovato')
  }
}

/**
 * A request `access` opens (requestWithSigner); 404 for anybody else. With `lock`, the document is locked first
 * (requireDocument), so what follows reads the file it has now.
 */
export async function requireSignerRequest(db: DbOrTx, requestId: string, access: SignerAccess, lock?: DocumentLock) {
  if (lock) {
    const [own] = await db
      .select({
        id: signatureRequests.id,
        documentId: signatureRequests.documentId,
        userId: signatureRequests.userId,
        memberId: signatureRequests.memberId,
      })
      .from(signatureRequests)
      .where(eq(signatureRequests.id, requestId))
      .limit(1)
    if (own && opens(access, own)) await requireDocument(db, own.documentId, lock)
  }
  const row = await requestWithSigner(db, requestId)
  assertOpens(access, row)
  return row
}

function assertPending(status: string): void {
  if (status === 'signed') throw fail(409, 'Hai già firmato questo documento')
  if (status === 'cancelled') throw fail(409, 'Questa richiesta è stata annullata: non serve più rispondere')
}

/** An archived document is no longer signed nor read: archiving cancels its requests still to sign. */
function assertNotArchived(document: DocumentRow): void {
  if (!document.archivedAt) return
  throw fail(
    409,
    document.requiresSignature
      ? 'Il documento è stato archiviato: non serve più firmarlo'
      : 'Il documento è stato archiviato: non serve più confermarne la lettura',
  )
}

/** GET /api/signatures/:id */
export async function signaturePage(
  db: DbOrTx,
  requestId: string,
  access: SignerAccess,
  now = new Date(),
): Promise<SignaturePage> {
  const { request, document, file, signer } = await requireSignerRequest(db, requestId, access)
  // A request left pending on an archived document can no longer be signed: nothing more to do.
  const status = request.status === 'pending' && document.archivedAt ? 'cancelled' : request.status
  const codeAlive = status === 'pending' && request.otpHash && request.otpExpiresAt && request.otpExpiresAt > now
  return {
    id: request.id,
    status,
    document: {
      id: document.id,
      title: document.title,
      description: document.description,
      category: document.category,
      requiresSignature: document.requiresSignature,
      ...sourceOf(document, file),
    },
    dueDate: request.dueDate,
    requestedAt: request.requestedAt.toISOString(),
    signedAt: request.signedAt?.toISOString() ?? null,
    signedName: request.signedName,
    email: signer.email,
    accountName: fullName(signer),
    code: codeAlive ? codeState(request.otpExpiresAt!, request.otpAttempts) : null,
    release: document.memberId !== null,
  }
}

/**
 * Sends a new six-digit code (10 minutes, 5 attempts). A new code at most every 60 seconds: the
 * condition sits in the update, so two requests at the same moment cannot both send one.
 */
export async function issueSignatureCode(
  db: DbOrTx,
  ctx: EmailContext,
  input: { requestId: string; now?: Date } & SignerAccess,
): Promise<{ code: string; message: EmailMessage; state: SignatureCodeState }> {
  const { request, document, signer } = await requireSignerRequest(db, input.requestId, input)
  assertPending(request.status)
  assertNotArchived(document)
  if (!document.requiresSignature) throw fail(409, 'Questo documento si legge soltanto: non serve un codice')
  const now = input.now ?? new Date()
  const code = otpCode()
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS)
  const sentLongEnoughAgo = new Date(now.getTime() + CODE_TTL_MS - CODE_RESEND_MS)
  const [updated] = await db
    .update(signatureRequests)
    .set({ otpHash: codeHash(request.id, code), otpExpiresAt: expiresAt, otpAttempts: 0 })
    .where(
      and(
        eq(signatureRequests.id, request.id),
        eq(signatureRequests.status, 'pending'),
        or(isNull(signatureRequests.otpExpiresAt), lte(signatureRequests.otpExpiresAt, sentLongEnoughAgo)),
      ),
    )
    .returning({ id: signatureRequests.id })
  if (!updated) {
    const wait = request.otpExpiresAt
      ? Math.max(1, Math.ceil((request.otpExpiresAt.getTime() - CODE_TTL_MS + CODE_RESEND_MS - now.getTime()) / 1000))
      : 60
    throw fail(429, `Ti abbiamo appena inviato un codice: puoi chiederne un altro tra ${wait} secondi`, {
      retryAfter: wait,
    })
  }
  const message = signatureOtpEmail(ctx, {
    to: signer.email,
    toUserId: request.userId,
    firstName: signer.firstName,
    documentTitle: document.title,
    code,
  })
  return { code, message, state: codeState(expiresAt, 0) }
}

export type SignOutcome =
  | { ok: true; signedAt: Date; signedFileId: string; message: EmailMessage }
  | { ok: false; reason: 'no_code' | 'expired' | 'locked' | 'wrong'; attemptsLeft: number }

/** What the signer reads when the code does not work. */
export const CODE_FAILURES: Record<Exclude<SignOutcome, { ok: true }>['reason'], string> = {
  no_code: 'Chiedi prima il codice: te lo inviamo via email',
  expired: 'Il codice è scaduto: chiedine uno nuovo',
  locked: 'Hai sbagliato il codice troppe volte: chiedine uno nuovo',
  wrong: 'Il codice non è corretto',
}

/**
 * Signs with the code. A wrong, expired or exhausted code is an outcome, not an exception, so the
 * attempt counted here is committed with the transaction of the handler (which then answers 400).
 * On success: SHA-256 of the original, the signed copy stored as `signed_copy` owned by the signer,
 * the request completed, audit `signature.sign`, and the `signature.signed` email to send.
 */
export async function signRequest(
  db: DbOrTx,
  ctx: EmailContext,
  uploadsDir: string,
  input: {
    requestId: string
    code: string
    name: string
    /** Of a release: the boxes ticked before the code. */
    approvals?: readonly string[]
    ip: string | null
    userAgent: string | null
    now?: Date
  } & SignerAccess,
): Promise<SignOutcome> {
  const { request, document, file, signer } = await requireSignerRequest(db, input.requestId, input, 'share')
  assertPending(request.status)
  assertNotArchived(document)
  // A link is never to sign, by the CHECK of the table: what is to sign has its PDF.
  if (!document.requiresSignature || !file) {
    throw fail(409, 'Questo documento si legge soltanto: conferma la lettura')
  }
  // A release asks each signature of the Fondazione's form, the clauses of artt. 1341-1342 among them.
  const approvals = document.memberId ? RELEASE_APPROVALS : []
  if (approvals.some(approval => !input.approvals?.includes(approval.id))) {
    throw fail(400, 'Spunta tutte le caselle prima di firmare')
  }
  if (!request.otpHash) return { ok: false, reason: 'no_code', attemptsLeft: 0 }
  const now = input.now ?? new Date()

  // One attempt counted per try, atomically: a sixth try finds no row.
  const [attempt] = await db
    .update(signatureRequests)
    .set({ otpAttempts: sql`${signatureRequests.otpAttempts} + 1` })
    .where(
      and(
        eq(signatureRequests.id, request.id),
        eq(signatureRequests.status, 'pending'),
        lte(signatureRequests.otpAttempts, CODE_MAX_ATTEMPTS - 1),
      ),
    )
    .returning({
      otpHash: signatureRequests.otpHash,
      otpExpiresAt: signatureRequests.otpExpiresAt,
      otpAttempts: signatureRequests.otpAttempts,
    })
  if (!attempt) {
    // No pending row with attempts left: signed (or cancelled) meanwhile, or the attempts are over.
    const [current] = await db
      .select({ status: signatureRequests.status })
      .from(signatureRequests)
      .where(eq(signatureRequests.id, request.id))
    assertPending(current?.status ?? 'cancelled')
    return { ok: false, reason: 'locked', attemptsLeft: 0 }
  }
  const attemptsLeft = Math.max(0, CODE_MAX_ATTEMPTS - attempt.otpAttempts)
  if (!attempt.otpHash || !attempt.otpExpiresAt) return { ok: false, reason: 'no_code', attemptsLeft: 0 }
  if (attempt.otpExpiresAt <= now) return { ok: false, reason: 'expired', attemptsLeft }
  if (!safeEqualHex(codeHash(request.id, input.code.trim()), attempt.otpHash)) {
    return { ok: false, reason: attemptsLeft > 0 ? 'wrong' : 'locked', attemptsLeft }
  }

  const original = await readStoredFile(uploadsDir, file)
  const documentSha256 = sha256(original)
  const signedName = input.name.trim()
  const userAgent = input.userAgent?.slice(0, 500) || null
  const copy = await storeSignedCopy(db, uploadsDir, {
    original,
    ownerUserId: signer.ownerUserId,
    originalName: file.originalName,
    certificate: {
      documentTitle: document.title,
      signedName,
      accountName: fullName(signer),
      email: signer.email,
      withoutAccount: request.userId === null,
      signedAt: now,
      ip: input.ip,
      userAgent,
      sha256: documentSha256,
      requestId: request.id,
      approvals: approvals.map(approval => approval.label),
    },
  })
  const [signed] = await db
    .update(signatureRequests)
    .set({
      status: 'signed',
      signedAt: now,
      signedName,
      signedIp: input.ip,
      signedUserAgent: userAgent,
      documentSha256,
      signedFileId: copy.id,
      otpHash: null,
      otpExpiresAt: null,
    })
    .where(and(eq(signatureRequests.id, request.id), eq(signatureRequests.status, 'pending')))
    .returning({ id: signatureRequests.id })
  if (!signed) {
    await deleteStoredFile(db, uploadsDir, copy.id)
    throw fail(409, 'Hai già firmato questo documento')
  }
  // Signed: an email still waiting that asks to sign it would only confuse who already did.
  await withdrawRequestEmails(db, [request.id])
  await writeAudit(db, {
    actorUserId: request.userId,
    action: 'signature.sign',
    entityType: 'signature_request',
    entityId: request.id,
    data: {
      documentId: document.id,
      sha256: documentSha256,
      // Signed without an account: who, by their card, and where the code went.
      ...(request.memberId ? { memberId: request.memberId, email: signer.email } : {}),
      ...(approvals.length ? { approvals: approvals.map(approval => approval.id) } : {}),
    },
    ip: input.ip,
  })
  const message = signatureSignedEmail(ctx, {
    to: signer.email,
    toUserId: request.userId,
    firstName: signer.firstName,
    documentTitle: document.title,
    requestId: request.id,
    withoutAccount: request.userId === null,
    signedAt: now,
    sessionId: request.sessionId,
  })
  return { ok: true, signedAt: now, signedFileId: copy.id, message }
}

/**
 * A document to read: the person confirms the reading (time, IP, user agent, SHA-256), no code. Of a link, which
 * has no SHA-256, the audit keeps the address they confirmed.
 */
export async function confirmReading(
  db: DbOrTx,
  uploadsDir: string,
  input: { requestId: string; ip: string | null; userAgent: string | null; now?: Date } & SignerAccess,
): Promise<void> {
  const { request, document, file, signer } = await requireSignerRequest(db, input.requestId, input, 'share')
  if (request.status === 'signed') throw fail(409, 'Hai già confermato la lettura di questo documento')
  assertPending(request.status)
  assertNotArchived(document)
  if (document.requiresSignature) throw fail(409, 'Questo documento va firmato con il codice')
  const now = input.now ?? new Date()
  const documentSha256 = file ? sha256(await readStoredFile(uploadsDir, file)) : null
  const [row] = await db
    .update(signatureRequests)
    .set({
      status: 'signed',
      signedAt: now,
      signedName: fullName(signer),
      signedIp: input.ip,
      signedUserAgent: input.userAgent?.slice(0, 500) || null,
      documentSha256,
    })
    .where(and(eq(signatureRequests.id, request.id), eq(signatureRequests.status, 'pending')))
    .returning({ id: signatureRequests.id })
  if (!row) throw fail(409, 'Hai già confermato la lettura di questo documento')
  await withdrawRequestEmails(db, [request.id])
  await writeAudit(db, {
    actorUserId: request.userId,
    action: 'signature.read',
    entityType: 'signature_request',
    entityId: request.id,
    data: { documentId: document.id, ...(file ? { sha256: documentSha256 } : { url: document.url }) },
    ip: input.ip,
  })
}

// ─── The signed copy ────────────────────────────────────────────────────────────────────────────────

export interface CertificateData {
  documentTitle: string
  /** The full name typed by the signer. */
  signedName: string
  /** Of the account or, signing without one, of the card: where the code went. */
  accountName: string
  email: string
  /** Signed without an account, by the link of the email (who signs their own release). */
  withoutAccount?: boolean
  signedAt: Date
  ip: string | null
  userAgent: string | null
  sha256: string
  requestId: string
  /** What the signer approved ticking its box, besides signing: the signatures of a release. */
  approvals?: string[]
}

/** "Regolamento 2027 (firmato).pdf" */
function signedCopyName(originalName: string): string {
  return cleanName(`${originalName.replace(/\.pdf$/i, '')} (firmato).pdf`)
}

async function storeSignedCopy(
  db: DbOrTx,
  uploadsDir: string,
  input: { original: Uint8Array; ownerUserId: string; originalName: string; certificate: CertificateData },
): Promise<FileRow> {
  let data: Uint8Array
  try {
    data = await buildSignedPdf(input.original, input.certificate)
  } catch {
    throw fail(500, 'Non riesco a preparare la copia firmata di questo PDF: avvisa Invictus Camp')
  }
  return storeFile(db, uploadsDir, {
    data,
    originalName: signedCopyName(input.originalName),
    mimeType: 'application/pdf',
    purpose: 'signed_copy',
    ownerUserId: input.ownerUserId,
    uploadedBy: input.ownerUserId,
  })
}

/**
 * The signed copy of a signed request (to download): requests signed before copies existed (the
 * demo data) get theirs now, built from what the request recorded at signing.
 */
export async function ensureSignedCopy(
  db: DbOrTx,
  uploadsDir: string,
  requestId: string,
  /** Who asks for it, but the administration: 404 unless it opens the request. */
  access?: SignerAccess,
): Promise<FileRow> {
  const row = await requestWithSigner(db, requestId)
  if (access) assertOpens(access, row)
  if (!row?.file || row.request.status !== 'signed' || !row.document.requiresSignature) {
    throw fail(404, 'La copia firmata non è disponibile')
  }
  const fileById = async (id: string | null) =>
    id ? (await db.select().from(files).where(eq(files.id, id)).limit(1))[0] : undefined
  // The foreign key empties signedFileId when its file is removed, so a set id always has its row.
  const current = await fileById(row.request.signedFileId)
  if (current) return current

  const { request, document, file, signer } = row
  const copy = await storeSignedCopy(db, uploadsDir, {
    original: await readStoredFile(uploadsDir, file),
    ownerUserId: signer.ownerUserId,
    originalName: file.originalName,
    certificate: {
      documentTitle: document.title,
      signedName: request.signedName ?? fullName(signer),
      // The card of who signed without an account may be gone: the name they typed stays.
      accountName: fullName(signer) || (request.signedName ?? ''),
      email: signer.email,
      withoutAccount: request.userId === null,
      signedAt: request.signedAt ?? request.updatedAt,
      ip: request.signedIp,
      userAgent: request.signedUserAgent,
      sha256: request.documentSha256 ?? file.sha256,
      requestId: request.id,
    },
  })
  const [claimed] = await db
    .update(signatureRequests)
    .set({ signedFileId: copy.id })
    .where(and(eq(signatureRequests.id, request.id), isNull(signatureRequests.signedFileId)))
    .returning({ id: signatureRequests.id })
  if (claimed) return copy
  // Somebody else generated it at the same moment: keep theirs.
  await deleteStoredFile(db, uploadsDir, copy.id)
  const [again] = await db
    .select({ signedFileId: signatureRequests.signedFileId })
    .from(signatureRequests)
    .where(eq(signatureRequests.id, request.id))
  const theirs = await fileById(again?.signedFileId ?? null)
  if (!theirs) throw fail(404, 'La copia firmata non è disponibile')
  return theirs
}

const A4: [number, number] = [595.28, 841.89]
const MARGIN = 56
const INK = rgb(0.12, 0.11, 0.1)
const MUTED = rgb(0.36, 0.33, 0.27)
const BLUE = rgb(0.114, 0.373, 0.69)

const signatureTime = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

/** "29 ottobre 2026, 19:30:00 (ora italiana)" */
export function formatSignatureTime(date: Date): string {
  return `${signatureTime.format(date).replace(/ alle ore |, /, ', ')} (ora italiana)`
}

/** The original PDF with the signature certificate appended as its last page. */
export async function buildSignedPdf(
  original: Uint8Array,
  data: CertificateData,
  now = new Date(),
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(original, { updateMetadata: false })
  const page = pdf.addPage(A4)
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const mono = await pdf.embedFont(StandardFonts.Courier)
  const width = A4[0] - MARGIN * 2
  let y = A4[1] - MARGIN

  const draw = (target: PDFPage, text: string, font: PDFFont, size: number, color = INK, gap = 4) => {
    for (const line of wrap(font, toWinAnsi(font, text), size, width)) {
      y -= size
      target.drawText(line, { x: MARGIN, y, size, font, color })
      y -= gap
    }
  }

  draw(page, 'Invictus Camp', bold, 11, BLUE)
  y -= 14
  draw(page, 'Certificato di firma elettronica', bold, 20)
  y -= 6
  draw(
    page,
    'Questa pagina è stata aggiunta dal gestionale di Invictus Camp al documento originale, che la precede, e certifica la firma descritta qui sotto.',
    regular,
    10.5,
    MUTED,
  )
  y -= 18

  const rows: [string, string, PDFFont, number][] = [
    ['Documento', data.documentTitle, regular, 11.5],
    ['Firmato da (nome scritto da chi firma)', data.signedName, bold, 11.5],
    [
      data.withoutAccount ? 'Chi firma (senza account, dalla sua scheda)' : 'Account',
      `${data.accountName}, ${data.email}`,
      regular,
      11.5,
    ],
    ['Data e ora della firma', formatSignatureTime(data.signedAt), regular, 11.5],
    ['Indirizzo IP', data.ip || 'Non registrato', regular, 11.5],
    ['Dispositivo (user agent)', data.userAgent || 'Non registrato', regular, 10],
    ['Impronta SHA-256 del documento originale', data.sha256, mono, 10],
    ['Identificativo della richiesta di firma', data.requestId, mono, 10],
    ...(data.approvals?.length
      ? [
          ['Approvato spuntando ciascuna casella', data.approvals.join('; '), regular, 10] as [
            string,
            string,
            PDFFont,
            number,
          ],
        ]
      : []),
    ['Metodo', SIGNATURE_METHOD, regular, 11.5],
  ]
  for (const [label, value, font, size] of rows) {
    draw(page, label, bold, 9.5, MUTED, 3)
    draw(page, value, font, size)
    y -= 10
    page.drawLine({
      start: { x: MARGIN, y: y + 4 },
      end: { x: A4[0] - MARGIN, y: y + 4 },
      thickness: 0.5,
      color: rgb(0.9, 0.87, 0.8),
    })
    y -= 8
  }

  y -= 8
  draw(
    page,
    `Firma elettronica semplice (FES) ai sensi dell’art. 25 del Regolamento (UE) n. 910/2014 (eIDAS) e dell’art. 20 del Codice dell’amministrazione digitale (D.Lgs. 82/2005). Il codice monouso è stato inviato all’indirizzo email ${data.withoutAccount ? 'della scheda di chi firma' : 'dell’account'} e inserito da chi firma entro 10 minuti. L’impronta SHA-256 identifica il file originale: ricalcolandola su quel file si verifica che il documento firmato è proprio quello.`,
    regular,
    9.5,
    MUTED,
    3,
  )
  page.drawText(toWinAnsi(regular, `Pagina generata dal gestionale di Invictus Camp il ${formatSignatureTime(now)}.`), {
    x: MARGIN,
    y: MARGIN - 16,
    size: 8.5,
    font: regular,
    color: MUTED,
  })
  return pdf.save()
}

// ─── Reading: lists and details ─────────────────────────────────────────────────────────────────────

const STATUS_ORDER = sql`case ${signatureRequests.status} when 'pending' then 0 when 'signed' then 1 else 2 end`

/** Who signed without an account, once their card is removed and no name was typed (the request was never signed). */
const CARD_REMOVED = 'Persona tolta dalla famiglia'

/** Requests with their person (the account, or the card of who signs without one) and document, pending first. */
export async function signatureRows(
  db: DbOrTx,
  where: SQL | undefined,
  order: 'person' | 'recent' = 'person',
): Promise<SignatureRequestRow[]> {
  const rows = await db
    .select({
      request: {
        id: signatureRequests.id,
        userId: signatureRequests.userId,
        memberId: signatureRequests.memberId,
        status: signatureRequests.status,
        sessionId: signatureRequests.sessionId,
        requestedAt: signatureRequests.requestedAt,
        dueDate: signatureRequests.dueDate,
        remindedAt: signatureRequests.remindedAt,
        signedAt: signatureRequests.signedAt,
        signedName: signatureRequests.signedName,
      },
      person: {
        // Their account, their card or, the card removed, the request itself.
        id: sql<string>`coalesce(${signatureRequests.userId}, ${signatureRequests.memberId}, ${signatureRequests.id})`,
        ...signerContact,
        // Who signs without an account is a person of the family behind the request.
        role: users.role,
        team: staffProfiles.team,
      },
      familyName: families.name,
      document: {
        id: documents.id,
        title: documents.title,
        category: documents.category,
        requiresSignature: documents.requiresSignature,
        generated: GENERATED,
        area: documents.area,
      },
    })
    .from(signatureRequests)
    .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
    .innerJoin(users, eq(users.id, requestAccountId))
    .leftJoin(familyMembers, eq(familyMembers.id, signatureRequests.memberId))
    .leftJoin(families, eq(families.userId, users.id))
    .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
    .where(where)
    .orderBy(
      STATUS_ORDER,
      ...(order === 'recent'
        ? [desc(signatureRequests.requestedAt), asc(documents.title)]
        : [asc(signerContact.lastName), asc(signerContact.firstName)]),
    )
  return rows.map(({ request, person, familyName, document }) => ({
    id: request.id,
    status: request.status,
    person: {
      id: person.id,
      // The card of who signed without an account removed: the name typed in the signature.
      name: fullName(person) || request.signedName || CARD_REMOVED,
      email: person.email,
      role: person.role,
      team: person.team,
      familyName,
      withoutAccount: request.userId === null,
      cardRemoved: request.userId === null && request.memberId === null,
    },
    document,
    sessionId: request.sessionId,
    requestedAt: request.requestedAt.toISOString(),
    dueDate: request.dueDate,
    remindedAt: request.remindedAt?.toISOString() ?? null,
    signedAt: request.signedAt?.toISOString() ?? null,
    signedName: request.signedName,
    hasSignedCopy: request.status === 'signed' && document.requiresSignature,
  }))
}

/**
 * GET /api/admin/signatures: the requests of one account, most recent first and, of a family's, all those of its
 * releases: the adults who sign their own without an account too, also once their card is removed.
 */
export async function accountSignatureRows(db: DbOrTx, userId: string, areas: Areas): Promise<SignatureRequestRow[]> {
  await requireAccountOfAreas(db, areas, userId)
  // The releases first, written in: an OR with a subquery would read every request.
  const releases = await db
    .select({ id: documents.id })
    .from(documents)
    .innerJoin(families, eq(families.id, documents.familyId))
    .where(eq(families.userId, userId))
  const own = eq(signatureRequests.userId, userId)
  const where = releases.length
    ? or(
        own,
        inArray(
          signatureRequests.documentId,
          releases.map(release => release.id),
        ),
      )
    : own
  return signatureRows(db, where, 'recent')
}

/**
 * Every resource the areas see (R4), newest first, with its progress and who opened it: of one they do not own, only
 * the requests and the openings of their people. With `sessionId`: those of that session (its own, or assigned to
 * people for that session), counting only the requests of the session.
 */
export async function listDocuments(
  db: DbOrTx,
  options: { sessionId?: string },
  areas: Areas,
): Promise<DocumentListItem[]> {
  const { sessionId } = options
  const owned = ownedDocuments(areas)
  const inSession = sql`${sessionId ? sql` and ${signatureRequests.sessionId} = ${sessionId}` : sql``}${
    owned ? sql` and (${owned} or ${requestsOfAreas(areas)})` : sql``
  }`
  const rows = await db
    .select({
      id: documents.id,
      title: documents.title,
      category: documents.category,
      requiresSignature: documents.requiresSignature,
      url: documents.url,
      familyId: documents.familyId,
      staffUserId: documents.staffUserId,
      visibility: documents.visibility,
      staffResource: documents.staffResource,
      createdAt: documents.createdAt,
      archivedAt: documents.archivedAt,
      area: documents.area,
      sessionId: campSessions.id,
      sessionTitle: campSessions.title,
      assigned: sql<number>`(count(${signatureRequests.id}) filter (where ${signatureRequests.status} <> 'cancelled'${inSession}))::int`,
      signed: sql<number>`(count(${signatureRequests.id}) filter (where ${signatureRequests.status} = 'signed'${inSession}))::int`,
      // Who the live requests went to (point 7: filter families / staff / v-team).
      audiences: sql<DocumentAudience[]>`coalesce(array_agg(distinct case
        when ${users.role} = 'family' then 'family' when ${staffProfiles.team} = 'volunteer' then 'volunteer' else 'staff' end)
        filter (where ${signatureRequests.status} <> 'cancelled' and ${users.role} <> 'admin'${inSession}), '{}')`,
    })
    .from(documents)
    .leftJoin(campSessions, eq(campSessions.id, documents.sessionId))
    .leftJoin(signatureRequests, eq(signatureRequests.documentId, documents.id))
    .leftJoin(users, eq(users.id, requestAccountId))
    .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
    .where(
      and(
        sessionId
          ? or(
              eq(documents.sessionId, sessionId),
              inArray(
                documents.id,
                db
                  .select({ id: signatureRequests.documentId })
                  .from(signatureRequests)
                  .where(eq(signatureRequests.sessionId, sessionId)),
              ),
            )
          : undefined,
        documentsSeenBy(areas),
      ),
    )
    .groupBy(documents.id, campSessions.id)
    .orderBy(desc(documents.createdAt))
  const isOwned = (row: { area: DocumentArea }) => hasArea(areas, row.area)
  const views = await viewSummaries(db, rows, {
    areas,
    peopleOnly: rows.filter(row => !isOwned(row)).map(row => row.id),
  })
  return rows.map(row => ({
    ...whoseIs(row),
    id: row.id,
    title: row.title,
    category: row.category,
    format: formatOf(row),
    requiresSignature: row.requiresSignature,
    session: row.sessionId && row.sessionTitle ? { id: row.sessionId, title: row.sessionTitle } : null,
    progress: { assigned: row.assigned, signed: row.signed },
    audiences: DOCUMENT_AUDIENCES.filter(
      audience => row.audiences.includes(audience) || (row.visibility && VISIBLE_TO[row.visibility].includes(audience)),
    ),
    visibility: row.visibility,
    staffResource: row.staffResource,
    views: views.get(row.id)!,
    createdAt: row.createdAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    area: row.area,
    owned: isOwned(row),
  }))
}

/** GET /api/admin/documents/:id: of a resource the areas do not own, only the requests of their people (R4). */
export async function documentDetail(db: DbOrTx, documentId: string, areas: Areas): Promise<DocumentDetail> {
  const access = await requireDocumentAccess(db, areas, documentId, 'people')
  const [row] = await db
    .select({
      document: documents,
      file: files,
      session: { id: campSessions.id, title: campSessions.title },
      author: { firstName: users.firstName, lastName: users.lastName },
    })
    .from(documents)
    .leftJoin(files, eq(files.id, documents.fileId))
    .leftJoin(campSessions, eq(campSessions.id, documents.sessionId))
    .leftJoin(users, eq(users.id, documents.createdBy))
    .where(eq(documents.id, documentId))
    .limit(1)
  if (!row) throw fail(404, 'Risorsa non trovata')
  const { document, file, session, author } = row
  const requests = await signatureRows(
    db,
    and(eq(signatureRequests.documentId, document.id), access === 'people' ? requestsOfAreas(areas) : undefined),
  )
  const live = requests.filter(r => r.status !== 'cancelled')
  return {
    id: document.id,
    title: document.title,
    category: document.category,
    format: formatOf(document),
    requiresSignature: document.requiresSignature,
    session: session?.id ? { id: session.id, title: session.title } : null,
    progress: { assigned: live.length, signed: live.filter(r => r.status === 'signed').length },
    createdAt: document.createdAt.toISOString(),
    archivedAt: document.archivedAt?.toISOString() ?? null,
    description: document.description,
    ...whoseIs(document),
    familyId: document.familyId,
    visibility: document.visibility,
    staffResource: document.staffResource,
    file: file && {
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      createdAt: file.createdAt.toISOString(),
      sha256: file.sha256,
    },
    url: document.url,
    createdBy: author?.firstName ? fullName(author) : null,
    locked: live.some(r => r.status === 'signed'),
    requests,
    area: document.area,
    owned: access === 'owner',
  }
}

/** GET /api/admin/documents/options: the people of the areas, the resources they own. */
export async function documentOptions(db: DbOrTx, areas: Areas): Promise<DocumentOptions> {
  const sessions = await db
    .select({
      id: campSessions.id,
      title: campSessions.title,
      startDate: campSessions.startDate,
      endDate: campSessions.endDate,
      status: campSessions.status,
    })
    .from(campSessions)
    .where(ne(campSessions.status, 'cancelled'))
    .orderBy(desc(campSessions.startDate))
  const people = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      role: users.role,
      familyName: families.name,
    })
    .from(users)
    .leftJoin(families, eq(families.userId, users.id))
    .where(and(eq(users.status, 'active'), inArray(users.role, ['family', 'staff']), accountOfAreas(areas, users.id)))
    .orderBy(asc(users.lastName), asc(users.firstName))
  const docs = await db
    .select({
      id: documents.id,
      title: documents.title,
      url: documents.url,
      requiresSignature: documents.requiresSignature,
      sessionId: documents.sessionId,
      visibility: documents.visibility,
    })
    .from(documents)
    .where(and(isNull(documents.archivedAt), NOT_GENERATED, ownedDocuments(areas)))
    .orderBy(desc(documents.createdAt))
  return {
    sessions,
    people: people.map((p): AssignablePerson => ({
      id: p.id,
      name: fullName(p),
      email: p.email,
      role: p.role === 'family' ? 'family' : 'staff',
      familyName: p.familyName,
    })),
    documents: docs.map(({ url, ...document }) => ({ ...document, format: formatOf({ url }) })),
  }
}

/**
 * GET /api/signatures: the documents of one account, to sign first; cancelled ones left out, and so
 * are those still to sign of an archived document (signaturePage shows them as cancelled).
 */
export async function mySignatures(db: DbOrTx, userId: string): Promise<MySignatureItem[]> {
  const rows = await db
    .select({
      id: signatureRequests.id,
      status: signatureRequests.status,
      requestedAt: signatureRequests.requestedAt,
      dueDate: signatureRequests.dueDate,
      signedAt: signatureRequests.signedAt,
      title: documents.title,
      category: documents.category,
      url: documents.url,
      requiresSignature: documents.requiresSignature,
    })
    .from(signatureRequests)
    .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
    .where(
      and(
        eq(signatureRequests.userId, userId),
        ne(signatureRequests.status, 'cancelled'),
        or(ne(signatureRequests.status, 'pending'), isNull(documents.archivedAt)),
      ),
    )
    .orderBy(STATUS_ORDER, sql`${signatureRequests.dueDate} asc nulls last`, desc(signatureRequests.requestedAt))
  return rows.map(row => ({
    id: row.id,
    status: row.status,
    document: {
      title: row.title,
      category: row.category,
      format: formatOf(row),
      requiresSignature: row.requiresSignature,
    },
    requestedAt: row.requestedAt.toISOString(),
    dueDate: row.dueDate,
    signedAt: row.signedAt?.toISOString() ?? null,
  }))
}

/** Development only: the last code sent for each request, for scripts that sign (GET /api/dev/otp/:id). */
export const devCodes = new Map<string, string>()
