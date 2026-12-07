// The staff area (docs/spec.md 3.4, 3.5): the application and its review, availability, convocations to
// sessions and the contract that follows an accepted convocation. Explicit imports only, so the database
// tests load this module directly. Functions take the client or a transaction; those that produce emails
// return them, and the handler delivers them after the commit. A decision on an application sends its outcome
// with it; "Comunica l’esito" (staffOutcomeEmails) is left for the outcomes that never left.
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, max, ne, not, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { ConvocationSendInput } from '../../shared/schemas/convocations'
import {
  canMoveStaff,
  isReviewMove,
  REQUIRED_STAFF_DOCUMENTS,
  STAFF_DOCUMENT_TYPES,
  type ConvocationAddInput,
  type RequiredStaffDocument,
  type SheetAnswerFilter,
} from '../../shared/schemas/staff'
import type { FileDto } from '../../shared/types/api'
import type { FormDto } from '../../shared/types/forms'
import type {
  AvailabilitySession,
  AvailableStaff,
  ContractState,
  MyAvailability,
  MyConvocation,
  SessionConvocation,
  SessionStaffData,
  StaffConvocationSummary,
  StaffDetail,
  StaffDocumentDto,
  StaffHome,
  StaffListItem,
  StaffTrainingDetail,
  StaffTrainingItem,
  StaffOutcomeTemplate,
  MyStaffDocuments,
  StaffSheetDto,
  StaffSheetSaved,
  StaffSheetSignature,
} from '../../shared/types/staff'
import {
  OPEN_CONVOCATIONS,
  STAFF_TEAMS,
  VISIBLE_TEAMS,
  inStaffArea,
  type ConvocationStatus,
  type SignatureStatus,
  type StaffRole,
  type StaffStatus,
  type StaffTeam,
  type UserStatus,
} from '../../shared/utils/constants'
import { CONTRACT_QUESTION } from '../../shared/content/staff-form'
import { HEALTH_DOCUMENT_CATEGORIES } from '../../shared/schemas/families'
import { TRAINING_DOCUMENTS, isGeneral } from '../../shared/utils/admin-areas'
import { todayIso } from '../../shared/utils/dates'
import {
  SESSION_EDITABLE_STATUSES,
  isConvocationWaiting,
  isSessionAhead,
  isSessionEditable,
} from '../../shared/utils/session-status'
import {
  auditLog,
  availabilityConfirmations,
  campSessions,
  documents,
  emailLog,
  files,
  personalDocuments,
  sessionStaff,
  sessionAvailability,
  signatureRequests,
  staffProfiles,
  staffRoles,
  users,
} from '../db/schema'
import {
  availabilityReopenedEmail,
  convocationCancelledEmail,
  convocationEmail,
  convocationMessage,
  outcomeProposal,
  staffOutcomeEmail,
} from '../emails/staff'
import type { EmailContext, EmailMessage } from '../emails/types'
import { TRAINING_STATUSES, teamsOfAreas, type Areas } from './admin-areas'
import { loadEmailSettings } from './automatic-emails'
import { writeAudit } from './audit'
import { enterRegistry, moveContactKind } from './contacts'
import { notDeleted, type DbOrTx } from './db'
import { withdrawQueuedEmails } from './email-quota'
import { toFileDto } from './storage'
import { lockTeams, neededContract, requestSignatures, signatureRequestEmails } from './signature-requests'
import { cancelRequests } from './signatures'
import { answerFiles, removeOwnDocument } from './form-files'
import { getForm, formView } from './questionnaires'
import { peopleAnswering, profileOf, readSheet, sheetMissingOf, sheetVersion } from './staff-form'
import { checkLabels, checkRoles } from './staff-labels'
import { staffSheetDetail } from './staff-sheets'
import { trainingInterestsOf } from './training'
import { createError } from './errors'

/** What a convocation declined or withdrawn lets go: its activity group and its lodging. */
const LEAVE_SESSION = { activityGroup: null, lodgingId: null } as const

type ProfileRow = typeof staffProfiles.$inferSelect

/** Who acts, for the audit log. */
export interface Actor {
  userId: string
  ip?: string | null
}

const BEFORE_APPROVAL = 'Potrai indicare la tua disponibilità dopo l’approvazione della candidatura'
const AVAILABILITY_LOCKED = 'Hai già confermato la tua disponibilità: per cambiarla chiedi il reset'

/** The profile of approved staff, the only ones who answer about availability; `lock` until the commit. */
async function approvedProfile(db: DbOrTx, userId: string, options: { lock?: boolean } = {}): Promise<ProfileRow> {
  const profile = await profileOf(db, userId, options)
  if (profile.status !== 'approved') throw createError({ statusCode: 403, message: BEFORE_APPROVAL })
  return profile
}

/**
 * The last «Conferma le preferenze» among the sessions still open for availability: what the person sees fixed, can
 * ask to reopen, and the administration reopens. Null when none is fixed.
 */
async function lastOpenConfirmation(db: DbOrTx, userId: string, today: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: max(availabilityConfirmations.createdAt) })
    .from(availabilityConfirmations)
    .innerJoin(campSessions, eq(campSessions.id, availabilityConfirmations.sessionId))
    .where(and(eq(availabilityConfirmations.userId, userId), openForAvailability(today)))
  return row?.at ?? null
}

/** New dates for a session: the staff confirmed other ones, so their answers are open again (sessions.ts). */
export async function reopenSessionAvailability(db: DbOrTx, sessionId: string): Promise<void> {
  await db.delete(availabilityConfirmations).where(eq(availabilityConfirmations.sessionId, sessionId))
}
const SESSION_CLOSED = 'La sessione è conclusa o annullata: le convocazioni non si possono più cambiare'

const iso = (value: Date | null | undefined) => value?.toISOString() ?? null

/** The fields of a session the availability pages show. */
const availabilitySession = {
  id: campSessions.id,
  title: campSessions.title,
  startDate: campSessions.startDate,
  endDate: campSessions.endDate,
}

// ─── Contract and confirmation (derived, never stored) ─────────────────────────────────────────────

/** The contract of a convocation, from the session's contract and the person's request for it. */
export function contractState(
  contractDocumentId: string | null,
  request: { status: SignatureStatus } | undefined,
): ContractState {
  if (!contractDocumentId) return 'none'
  if (request?.status === 'signed') return 'signed'
  if (request?.status === 'pending') return 'pending'
  return 'missing'
}

/** "Confermata": accepted and, if the session has a contract, signed. */
export function isConfirmed(status: ConvocationStatus, contract: ContractState): boolean {
  return status === 'accepted' && (contract === 'none' || contract === 'signed')
}

/** The signature requests of (document, person) pairs, keyed "documentId:userId". */
async function contractRequests(
  db: DbOrTx,
  pairs: { documentId: string; userId: string }[],
): Promise<Map<string, { id: string; status: SignatureStatus }>> {
  const map = new Map<string, { id: string; status: SignatureStatus }>()
  if (!pairs.length) return map
  const rows = await db
    .select({
      id: signatureRequests.id,
      status: signatureRequests.status,
      documentId: signatureRequests.documentId,
      userId: signatureRequests.userId,
    })
    .from(signatureRequests)
    .where(
      and(
        inArray(signatureRequests.documentId, [...new Set(pairs.map(pair => pair.documentId))]),
        inArray(signatureRequests.userId, [...new Set(pairs.map(pair => pair.userId))]),
      ),
    )
  for (const row of rows) map.set(`${row.documentId}:${row.userId}`, { id: row.id, status: row.status })
  return map
}

// ─── Application ───────────────────────────────────────────────────────────────────────────────────

/**
 * Sends the application (spec 3.4): registered → applied, once the address is confirmed and the CV is
 * there. `cvFileId` is the CV that comes with it: an account made before the CV was asked at registration,
 * or invited, uploads it from its home. Sends nothing; false when there was nothing to send.
 */
export async function applyWithCv(
  db: DbOrTx,
  userId: string,
  actor: Partial<Actor> = {},
  cvFileId?: string,
): Promise<boolean> {
  const [applied] = await db
    .update(staffProfiles)
    .set({ status: 'applied', appliedAt: new Date(), ...(cvFileId ? { cvFileId } : {}) })
    .where(
      and(
        eq(staffProfiles.userId, userId),
        eq(staffProfiles.status, 'registered'),
        cvFileId ? undefined : isNotNull(staffProfiles.cvFileId),
      ),
    )
    .returning({ id: staffProfiles.id })
  if (!applied) return false
  await writeAudit(db, {
    actorUserId: userId,
    action: 'staff.apply',
    entityType: 'user',
    entityId: userId,
    ip: actor.ip ?? null,
  })
  return true
}

// ─── Review ────────────────────────────────────────────────────────────────────────────────────────

/** The audit of each outcome email, written with it in the transaction (outcomeEmails, outcomeSent). */
const OUTCOME_SENT = 'staff.outcome_sent'

/** The outcome email the status calls for. */
export function outcomeTemplate(status: StaffStatus): StaffOutcomeTemplate | null {
  if (status === 'approved') return 'staff.approved'
  if (status === 'rejected') return 'staff.rejected'
  return null
}

interface OutcomeRecipient {
  userId: string
  email: string
  firstName: string
  accountStatus: UserStatus
}

const outcomeRecipient = {
  userId: users.id,
  email: users.email,
  firstName: users.firstName,
  accountStatus: users.status,
}

/**
 * The outcome emails of a decision, recorded in the audit in one insert: with the texts of Comunicazioni ›
 * Automatiche, or the message kept in "Comunica l’esito". None for a disabled account, which receives nothing.
 */
async function outcomeEmails(
  db: DbOrTx,
  ctx: EmailContext,
  input: { to: OutcomeRecipient[]; template: StaffOutcomeTemplate; message?: string; actor: Actor },
): Promise<EmailMessage[]> {
  const { template, message, actor } = input
  const to = input.to.filter(person => person.accountStatus !== 'disabled')
  await writeAudit(
    db,
    to.map(person => ({
      actorUserId: actor.userId,
      action: OUTCOME_SENT,
      entityType: 'user',
      entityId: person.userId,
      data: { template },
      ip: actor.ip ?? null,
    })),
  )
  return to.map(person =>
    staffOutcomeEmail(ctx, {
      to: person.email,
      toUserId: person.userId,
      firstName: person.firstName,
      template,
      message,
    }),
  )
}

/**
 * The outcome of the decision on an application. None for a person invited as already approved, who never applied:
 * nothing to tell them, and «Comunica l’esito» is not offered.
 */
function applicationOutcome(profile: { status: StaffStatus; appliedAt: Date | null }): StaffOutcomeTemplate | null {
  return profile.appliedAt ? outcomeTemplate(profile.status) : null
}

/**
 * Whether the outcome of this kind left for the person, and when; undefined while it never did. It left with a line of
 * the log that waits in the queue, was simulated, or has a `sent_at` (it left or may have left: sending, sent, or failed
 * with no answer from the provider or interrupted). It is leaving when the audit has more outcomes than the log has lines, one of them in
 * the last ten minutes: a request committed a moment ago, whose line deliver() writes after the commit (one audit row
 * per email, outcomeEmails). Older than that, a send that never reached the log. All on the database clock.
 */
async function outcomeSent(
  db: DbOrTx,
  userId: string,
  template: StaffOutcomeTemplate,
): Promise<{ at: Date; queued: boolean } | undefined> {
  const ofOutcome = and(eq(emailLog.toUserId, userId), eq(emailLog.template, template))
  const [line] = await db
    .select({ at: emailLog.createdAt, status: emailLog.status })
    .from(emailLog)
    .where(and(ofOutcome, or(inArray(emailLog.status, ['simulated', 'queued']), isNotNull(emailLog.sentAt))))
    .orderBy(desc(emailLog.createdAt))
    .limit(1)
  if (line) return { at: line.at, queued: line.status === 'queued' }
  const [audit] = await db
    .select({
      at: max(auditLog.createdAt),
      leaving: sql<boolean>`max(${auditLog.createdAt}) > now() - interval '10 minutes'
        and count(*) > (select count(*) from ${emailLog} where ${ofOutcome})`,
    })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityType, 'user'),
        eq(auditLog.entityId, userId),
        eq(auditLog.action, OUTCOME_SENT),
        sql`${auditLog.data}->>'template' = ${template}`,
      ),
    )
  return audit?.leaving && audit.at ? { at: audit.at, queued: true } : undefined
}

/**
 * A move of the administration (STAFF_STATUS_MOVES): approve or reject an application, deactivate or
 * reactivate approved staff. Notes, when given, are saved with it. A decision on the application returns its
 * outcome email (`staff.approved` / `staff.rejected`); deactivating and reactivating send nothing.
 */
export async function changeStaffStatus(
  db: DbOrTx,
  ctx: EmailContext,
  input: { userId: string; status: StaffStatus; notes?: string | null; actor: Actor },
): Promise<EmailMessage[]> {
  const profile = await profileOf(db, input.userId, { lock: true })
  if (!canMoveStaff(profile.status, input.status)) {
    throw createError({
      statusCode: 409,
      message:
        profile.status === 'registered'
          ? 'La candidatura non è ancora stata inviata: non si può valutare'
          : 'Questo cambio di stato non è possibile',
    })
  }
  const review = isReviewMove(profile.status, input.status)
  // Out of the approved staff the availability starts over: back in, nothing of it is fixed.
  const leaving = profile.status === 'approved'
  if (leaving) await db.delete(availabilityConfirmations).where(eq(availabilityConfirmations.userId, input.userId))
  await db
    .update(staffProfiles)
    .set({
      status: input.status,
      ...(leaving ? { availabilityResetRequestedAt: null } : {}),
      ...(input.notes !== undefined ? { reviewNotes: input.notes?.trim() || null } : {}),
      ...(review ? { reviewedAt: new Date(), reviewedBy: input.actor.userId } : {}),
    })
    .where(eq(staffProfiles.id, profile.id))
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: review ? 'staff.review' : 'staff.status',
    entityType: 'user',
    entityId: input.userId,
    data: { from: profile.status, to: input.status },
    ip: input.actor.ip ?? null,
  })
  if (input.status === 'approved') await enterRegistry(db, [input.userId])
  const template = review ? outcomeTemplate(input.status) : null
  if (!template) return []
  const to = await db.select(outcomeRecipient).from(users).where(eq(users.id, input.userId))
  return outcomeEmails(db, ctx, { to, template, actor: input.actor })
}

/**
 * Approves several applications at once, each with its outcome email (`staff.approved`); the ones no longer
 * waiting are left as they are.
 */
export async function approveApplications(
  db: DbOrTx,
  ctx: EmailContext,
  input: { userIds: string[]; actor: Actor },
): Promise<{ approved: number; skipped: number; emails: EmailMessage[] }> {
  const userIds = [...new Set(input.userIds)]
  const waiting = await db
    .select({ id: staffProfiles.id, ...outcomeRecipient })
    .from(staffProfiles)
    .innerJoin(users, eq(users.id, staffProfiles.userId))
    .where(and(inArray(staffProfiles.userId, userIds), eq(staffProfiles.status, 'applied')))
    .for('update', { of: staffProfiles })
  const skipped = userIds.length - waiting.length
  if (!waiting.length) return { approved: 0, skipped, emails: [] }
  await db
    .update(staffProfiles)
    .set({ status: 'approved', reviewedAt: new Date(), reviewedBy: input.actor.userId })
    .where(
      inArray(
        staffProfiles.id,
        waiting.map(row => row.id),
      ),
    )
  await writeAudit(
    db,
    waiting.map(row => ({
      actorUserId: input.actor.userId,
      action: 'staff.review',
      entityType: 'user',
      entityId: row.userId,
      data: { from: 'applied', to: 'approved', bulk: true },
      ip: input.actor.ip ?? null,
    })),
  )
  await enterRegistry(
    db,
    waiting.map(row => row.userId),
  )
  const emails = await outcomeEmails(db, ctx, { to: waiting, template: 'staff.approved', actor: input.actor })
  return { approved: waiting.length, skipped, emails }
}

/**
 * Moves a person between staff and v-team. The roles of the team they leave go, also from their convocations in the
 * sessions still open, and who passes to the v-team leads no activity group. The requests still to answer of resources the new team does not see are cancelled (docs/spec.md 3.6), without emails; those it sees are asked
 * when the person opens them.
 */
export async function setStaffTeam(
  db: DbOrTx,
  input: { userId: string; team: StaffTeam; actor: Actor },
): Promise<boolean> {
  await lockTeams(db)
  const profile = await profileOf(db, input.userId, { lock: true })
  if (profile.team === input.team) return false
  // The formula a staff member chose does not follow them, either way: the handler makes the sheet's PDF again.
  const roles = await rolesOfTeam(db, input.team, profile.roles)
  await db
    .update(staffProfiles)
    .set({ team: input.team, contractType: null, roles })
    .where(eq(staffProfiles.id, profile.id))
  await leaveTeamRoles(db, input)
  await moveContactKind(db, input.userId, STAFF_TEAMS, input.team)
  // Their personal sheets, archived ones too, pass to the area of the new team (docs/spec.md 3.18, R4).
  await db
    .update(documents)
    .set({ area: input.team === 'volunteer' ? 'volunteer' : 'general' })
    .where(eq(documents.staffUserId, input.userId))
  const dropped = profile.roles.filter(id => !roles.includes(id))
  const cancelled = await cancelUnseenResources(db, input)
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'staff.team',
    entityType: 'user',
    entityId: input.userId,
    data: {
      from: profile.team,
      to: input.team,
      ...(dropped.length ? { dropped } : {}),
      ...(cancelled ? { cancelled } : {}),
    },
    ip: input.actor.ip ?? null,
  })
  return true
}

/** The roles among `ids` the people of a team can have, in their order. */
async function rolesOfTeam(db: DbOrTx, team: StaffTeam, ids: readonly string[]): Promise<string[]> {
  if (!ids.length) return []
  const rows = await db.select({ id: staffRoles.id }).from(staffRoles).where(eq(staffRoles.team, team))
  return ids.filter(id => rows.some(row => row.id === id))
}

/** In the sessions still open, takes away the roles the new team does not have and, from the v-team, the group led. */
async function leaveTeamRoles(db: DbOrTx, input: { userId: string; team: StaffTeam }): Promise<void> {
  const open = db
    .select({ id: campSessions.id })
    .from(campSessions)
    .where(inArray(campSessions.status, [...SESSION_EDITABLE_STATUSES]))
  const theirs = and(eq(sessionStaff.userId, input.userId), inArray(sessionStaff.sessionId, open))
  const otherRoles = db.select({ id: staffRoles.id }).from(staffRoles).where(ne(staffRoles.team, input.team))
  await db
    .update(sessionStaff)
    .set({ role: null })
    .where(and(theirs, inArray(sessionStaff.role, otherRoles)))
  if (input.team === 'volunteer') await db.update(sessionStaff).set({ activityGroup: null }).where(theirs)
}

/** Cancels what a person still has to accept of the resources their team does not see; how many. */
async function cancelUnseenResources(db: DbOrTx, input: { userId: string; team: StaffTeam }): Promise<number> {
  const pending = and(eq(signatureRequests.userId, input.userId), eq(signatureRequests.status, 'pending'))
  // Locked: a change of their visibility at the same moment waits, and finds the person in the new team.
  const asked = await db
    .select({ id: documents.id, visibility: documents.visibility })
    .from(documents)
    .where(
      and(
        eq(documents.staffResource, 'accept'),
        inArray(documents.id, db.select({ id: signatureRequests.documentId }).from(signatureRequests).where(pending)),
      ),
    )
    .for('share')
  const unseen = asked.filter(
    // One of the families, assigned to them by hand, has nothing to do with their team.
    ({ visibility }) => visibility && visibility !== 'family' && !VISIBLE_TEAMS[visibility].includes(input.team),
  )
  if (!unseen.length) return 0
  const rows = await cancelRequests(
    db,
    and(
      pending,
      inArray(
        signatureRequests.documentId,
        unseen.map(document => document.id),
      ),
      not(neededContract(db)),
    )!,
  )
  return rows.length
}

/** The roles the administration gives a person, of their team (docs/spec.md 3.4). Convocations keep the role they have. */
export async function setStaffRoles(
  db: DbOrTx,
  input: { userId: string; roles: string[]; actor: Actor },
): Promise<void> {
  const profile = await profileOf(db, input.userId, { lock: true })
  await saveLabels(db, profile, 'roles', await checkRoles(db, profile.team, input.roles), input.actor)
}

/** The «Valutazione»: tags of the administration, never shown to the person. */
export async function setStaffTags(db: DbOrTx, input: { userId: string; tags: string[]; actor: Actor }): Promise<void> {
  const profile = await profileOf(db, input.userId, { lock: true })
  await saveLabels(db, profile, 'tags', await checkLabels(db, 'tag', input.tags), input.actor)
}

async function saveLabels(db: DbOrTx, profile: ProfileRow, field: 'roles' | 'tags', next: string[], actor: Actor) {
  const before = profile[field]
  if (before.length === next.length && before.every(id => next.includes(id))) return
  await db
    .update(staffProfiles)
    .set({ [field]: next })
    .where(eq(staffProfiles.id, profile.id))
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: `staff.${field}`,
    entityType: 'user',
    entityId: profile.userId,
    data: { from: before, to: next },
    ip: actor.ip ?? null,
  })
}

/** Internal notes of the review, never shown to the person. */
export async function saveReviewNotes(db: DbOrTx, userId: string, notes: string): Promise<void> {
  const profile = await profileOf(db, userId)
  await db
    .update(staffProfiles)
    .set({ reviewNotes: notes.trim() || null })
    .where(eq(staffProfiles.id, profile.id))
}

/**
 * "Comunica l’esito": the outcome email of the current status, with the message the administration kept, for a
 * decision whose email never left (taken before the outcome went with it, or not delivered); never to a person invited
 * as already approved (applicationOutcome). Never twice, also with two requests at once: the profile is locked
 * (outcomeSent).
 */
export async function staffOutcomeEmails(
  db: DbOrTx,
  ctx: EmailContext,
  input: { userId: string; message: string; actor: Actor },
): Promise<EmailMessage[]> {
  const [row] = await db
    .select({ status: staffProfiles.status, appliedAt: staffProfiles.appliedAt, ...outcomeRecipient })
    .from(staffProfiles)
    .innerJoin(users, eq(users.id, staffProfiles.userId))
    .where(eq(staffProfiles.userId, input.userId))
    .for('update', { of: staffProfiles })
  if (!row) throw createError({ statusCode: 404, message: 'Persona dello staff non trovata' })
  const template = applicationOutcome(row)
  if (!template) {
    throw createError({
      statusCode: 409,
      message: outcomeTemplate(row.status)
        ? 'Questa persona è stata invitata già approvata: non c’è una candidatura di cui comunicare l’esito'
        : 'L’esito si comunica dopo aver approvato o non selezionato la candidatura',
    })
  }
  if (row.accountStatus === 'disabled') {
    throw createError({ statusCode: 409, message: 'L’account è eliminato: non riceve email' })
  }
  if (await outcomeSent(db, input.userId, template)) {
    throw createError({ statusCode: 409, message: 'L’esito è già stato comunicato: ricarica la pagina' })
  }
  return outcomeEmails(db, ctx, { to: [row], template, message: input.message, actor: input.actor })
}

// ─── Availability ──────────────────────────────────────────────────────────────────────────────────

/** The sessions availability is asked for: not started yet, neither concluded nor cancelled. */
function openForAvailability(today: string) {
  return and(inArray(campSessions.status, [...SESSION_EDITABLE_STATUSES]), gt(campSessions.startDate, today))
}

/**
 * "Ci sono" for the whole of a session, or not any more (approved staff only, sessions not started yet).
 * Withdrawing keeps the convocations already received: the administration sees the change on them.
 */
export async function setAvailability(
  db: DbOrTx,
  input: { userId: string; sessionId: string; available: boolean },
  today: string = todayIso(),
): Promise<void> {
  // Locked: a confirmation at the same moment comes before or after this answer, never in between.
  await approvedProfile(db, input.userId, { lock: true })
  const session = await sessionFor(db, input.sessionId)
  if (!isSessionEditable(session.status) || session.startDate <= today) {
    throw createError({ statusCode: 409, message: 'La sessione è già iniziata, conclusa o annullata' })
  }
  const [confirmed] = await db
    .select({ id: availabilityConfirmations.id })
    .from(availabilityConfirmations)
    .where(
      and(eq(availabilityConfirmations.userId, input.userId), eq(availabilityConfirmations.sessionId, input.sessionId)),
    )
  if (confirmed) throw createError({ statusCode: 409, message: AVAILABILITY_LOCKED })
  if (input.available) {
    await db
      .insert(sessionAvailability)
      .values({ sessionId: input.sessionId, userId: input.userId })
      .onConflictDoNothing()
  } else {
    await db
      .delete(sessionAvailability)
      .where(and(eq(sessionAvailability.sessionId, input.sessionId), eq(sessionAvailability.userId, input.userId)))
  }
}

/**
 * «Conferma le preferenze» for the sessions the person was shown (`sessionIds`, those still open among them): their
 * answers are fixed until the administration reopens them. A session not among them stays to answer and confirm.
 * The audit keeps the sessions confirmed and those the person is in for.
 */
export async function confirmAvailability(
  db: DbOrTx,
  input: { userId: string; sessionIds: string[]; actor: Actor },
  today: string = todayIso(),
): Promise<void> {
  const profile = await approvedProfile(db, input.userId, { lock: true })
  const shown = new Set(input.sessionIds)
  const confirmed = (await myAvailability(db, profile, today)).sessions.filter(
    session => !session.locked && shown.has(session.id),
  )
  if (!confirmed.length) return
  await db
    .insert(availabilityConfirmations)
    .values(confirmed.map(session => ({ sessionId: session.id, userId: input.userId })))
    .onConflictDoNothing()
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'staff.availability_confirm',
    entityType: 'user',
    entityId: input.userId,
    data: {
      sessions: confirmed.map(session => session.id),
      available: confirmed.filter(session => session.available).map(session => session.id),
    },
    ip: input.actor.ip,
  })
}

/** «Chiedi il reset»: once something is confirmed, the person asks the administration to reopen it. */
export async function requestAvailabilityReset(
  db: DbOrTx,
  input: { userId: string; actor: Actor },
  today: string = todayIso(),
): Promise<void> {
  const profile = await approvedProfile(db, input.userId, { lock: true })
  if (!(await lastOpenConfirmation(db, input.userId, today))) {
    throw createError({ statusCode: 409, message: 'Non hai ancora confermato la disponibilità: puoi cambiarla tu' })
  }
  if (profile.availabilityResetRequestedAt) return
  await db
    .update(staffProfiles)
    .set({ availabilityResetRequestedAt: sql`now()` })
    .where(eq(staffProfiles.id, profile.id))
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'staff.availability_reset_request',
    entityType: 'user',
    entityId: input.userId,
    ip: input.actor.ip,
  })
}

/**
 * «Riapri la disponibilità» (administration, approved staff with something fixed): the answers stay, the person
 * can change them and confirm again. Returns the email that tells them (none to a disabled account).
 */
export async function reopenAvailability(
  db: DbOrTx,
  input: { userId: string; actor: Actor; ctx: EmailContext },
  today: string = todayIso(),
): Promise<EmailMessage[]> {
  const profile = await profileOf(db, input.userId, { lock: true })
  if (profile.status !== 'approved') {
    throw createError({
      statusCode: 409,
      message: 'La persona non è nello staff approvato: non c’è niente da riaprire',
    })
  }
  if (!(await lastOpenConfirmation(db, input.userId, today))) {
    throw createError({ statusCode: 409, message: 'La disponibilità non è confermata: la persona può già cambiarla' })
  }
  await db.delete(availabilityConfirmations).where(eq(availabilityConfirmations.userId, input.userId))
  if (profile.availabilityResetRequestedAt) {
    await db.update(staffProfiles).set({ availabilityResetRequestedAt: null }).where(eq(staffProfiles.id, profile.id))
  }
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'staff.availability_reopen',
    entityType: 'user',
    entityId: input.userId,
    data: { requested: profile.availabilityResetRequestedAt !== null },
    ip: input.actor.ip,
  })
  const [user] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1)
  if (!user || user.status === 'disabled') return []
  return [availabilityReopenedEmail(input.ctx, { to: user.email, toUserId: user.id, firstName: user.firstName })]
}

// ─── Convocations ──────────────────────────────────────────────────────────────────────────────────

async function sessionFor(db: DbOrTx, sessionId: string, options: { editable?: boolean } = {}) {
  const [session] = await db.select().from(campSessions).where(eq(campSessions.id, sessionId)).limit(1)
  if (!session) throw createError({ statusCode: 404, message: 'Sessione non trovata' })
  if (options.editable && !isSessionEditable(session.status)) {
    throw createError({ statusCode: 409, message: SESSION_CLOSED })
  }
  return session
}

/**
 * Adds approved staff to a session as convocations to send (`draft`), each with a role of their team. A person whose
 * earlier convocation was declined or cancelled is convoked again; one already convoked is kept as is.
 */
export async function addConvocations(
  db: DbOrTx,
  input: ConvocationAddInput & { actor: Actor },
): Promise<{ added: number; kept: number }> {
  await sessionFor(db, input.sessionId, { editable: true })
  const people = [...new Map(input.people.map(person => [person.userId, person])).values()]
  const userIds = people.map(person => person.userId)
  // The profiles stay locked: a move to the other team waits, and finds the roles given here.
  const eligible = await db
    .select({ userId: staffProfiles.userId, team: staffProfiles.team })
    .from(staffProfiles)
    .innerJoin(users, eq(users.id, staffProfiles.userId))
    .where(and(inArray(staffProfiles.userId, userIds), eq(staffProfiles.status, 'approved'), notDeleted))
    .for('share', { of: staffProfiles })
  if (eligible.length !== userIds.length) {
    throw createError({
      statusCode: 409,
      message: 'Si possono convocare solo persone dello staff approvato con un account attivo',
    })
  }
  for (const team of STAFF_TEAMS) {
    const ofTeam = new Set(eligible.filter(person => person.team === team).map(person => person.userId))
    const given = people.flatMap(person => (person.role && ofTeam.has(person.userId) ? [person.role] : []))
    await checkRoles(db, team, given)
  }
  const existing = await db
    .select()
    .from(sessionStaff)
    .where(and(eq(sessionStaff.sessionId, input.sessionId), inArray(sessionStaff.userId, userIds)))
    .for('update')
  const byUser = new Map(existing.map(row => [row.userId, row]))
  const fresh = people.filter(person => !byUser.has(person.userId))
  const again = people.filter(person => {
    const status = byUser.get(person.userId)?.status
    return status === 'declined' || status === 'cancelled'
  })
  const inserted = fresh.length
    ? await db
        .insert(sessionStaff)
        .values(fresh.map(person => ({ sessionId: input.sessionId, userId: person.userId, role: person.role })))
        .onConflictDoNothing()
        .returning({ userId: sessionStaff.userId })
    : []
  for (const person of again) {
    await db
      .update(sessionStaff)
      .set({ status: 'draft', role: person.role, message: null, sentAt: null, respondedAt: null, declineReason: null })
      .where(eq(sessionStaff.id, byUser.get(person.userId)!.id))
  }
  const added = [...inserted.map(row => row.userId), ...again.map(person => person.userId)]
  if (added.length) {
    await writeAudit(db, {
      actorUserId: input.actor.userId,
      action: 'convocation.add',
      entityType: 'session',
      entityId: input.sessionId,
      data: { userIds: added },
      ip: input.actor.ip ?? null,
    })
  }
  return { added: added.length, kept: people.length - added.length }
}

/**
 * "Invia la convocazione": the chosen drafts become `sent` with the optional message, one
 * `staff.convocation` email each. Drafts of people no longer approved (or disabled) stay drafts.
 */
export async function sendConvocations(
  db: DbOrTx,
  ctx: EmailContext,
  input: ConvocationSendInput & { actor: Actor },
): Promise<{ emails: EmailMessage[]; sent: number; skipped: number }> {
  const session = await sessionFor(db, input.sessionId, { editable: true })
  const ids = [...new Set(input.ids)]
  const rows = await db
    .select({
      id: sessionStaff.id,
      status: sessionStaff.status,
      roleName: staffRoles.name,
      userId: users.id,
      email: users.email,
      firstName: users.firstName,
      accountStatus: users.status,
      profileStatus: staffProfiles.status,
    })
    .from(sessionStaff)
    .innerJoin(users, eq(users.id, sessionStaff.userId))
    .innerJoin(staffProfiles, eq(staffProfiles.userId, sessionStaff.userId))
    .leftJoin(staffRoles, eq(staffRoles.id, sessionStaff.role))
    .where(and(eq(sessionStaff.sessionId, session.id), inArray(sessionStaff.id, ids)))
    .for('update', { of: sessionStaff })
  if (rows.length !== ids.length) throw createError({ statusCode: 404, message: 'Convocazione non trovata' })
  const drafts = rows.filter(row => row.status === 'draft')
  const sendable = drafts.filter(row => row.profileStatus === 'approved' && row.accountStatus !== 'disabled')
  if (!sendable.length) {
    throw createError({
      statusCode: 409,
      message: drafts.length
        ? 'Queste persone non possono ricevere la convocazione: non sono più nello staff approvato'
        : 'Queste convocazioni sono già state inviate',
    })
  }
  const message = input.message || null
  await db
    .update(sessionStaff)
    .set({ status: 'sent', sentAt: new Date(), message })
    .where(
      inArray(
        sessionStaff.id,
        sendable.map(row => row.id),
      ),
    )
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'convocation.send',
    entityType: 'session',
    entityId: session.id,
    data: { convocationIds: sendable.map(row => row.id), withMessage: Boolean(message) },
    ip: input.actor.ip ?? null,
  })
  const emails = sendable.map(row =>
    convocationEmail(ctx, {
      to: row.email,
      toUserId: row.userId,
      firstName: row.firstName,
      session,
      roleName: row.roleName,
      message,
    }),
  )
  return { emails, sent: sendable.length, skipped: ids.length - sendable.length }
}

/** The role of a person in the session, one of their team or none (null), while the convocation is open. */
export async function setConvocationRole(
  db: DbOrTx,
  input: { id: string; role: StaffRole | null; actor: Actor },
): Promise<void> {
  const [row] = await db
    .select({
      id: sessionStaff.id,
      userId: sessionStaff.userId,
      status: sessionStaff.status,
      sessionStatus: campSessions.status,
    })
    .from(sessionStaff)
    .innerJoin(campSessions, eq(campSessions.id, sessionStaff.sessionId))
    .where(eq(sessionStaff.id, input.id))
    .limit(1)
  if (!row) throw createError({ statusCode: 404, message: 'Convocazione non trovata' })
  if (!isSessionEditable(row.sessionStatus)) throw createError({ statusCode: 409, message: SESSION_CLOSED })
  if (row.status === 'declined' || row.status === 'cancelled') {
    throw createError({ statusCode: 409, message: 'La convocazione è chiusa: aggiungi di nuovo la persona' })
  }
  const { team } = await profileOf(db, row.userId, { lock: true })
  if (input.role) await checkRoles(db, team, [input.role])
  await db.update(sessionStaff).set({ role: input.role }).where(eq(sessionStaff.id, row.id))
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'convocation.role',
    entityType: 'session_staff',
    entityId: row.id,
    data: { role: input.role },
    ip: input.actor.ip ?? null,
  })
}

/** Who withdraws a convocation: a session move may come without an account (only the audit reads it). */
type CancelActor = Omit<Actor, 'userId'> & { userId: string | null }

/**
 * Cancels the person's request to sign a contract, if still pending, unless another accepted
 * convocation of theirs, in a session neither over nor cancelled, has the same contract: a request is
 * one per document and person, and a duplicated session keeps the contract of the original. The
 * request is locked first, so an acceptance in progress elsewhere is counted before deciding.
 */
async function releaseContract(db: DbOrTx, input: { documentId: string; userId: string }): Promise<void> {
  const [request] = await db
    .select({ id: signatureRequests.id })
    .from(signatureRequests)
    .where(
      and(
        eq(signatureRequests.documentId, input.documentId),
        eq(signatureRequests.userId, input.userId),
        eq(signatureRequests.status, 'pending'),
      ),
    )
    .for('update')
  if (!request) return
  const [stillNeeded] = await db
    .select({ id: sessionStaff.id })
    .from(sessionStaff)
    .innerJoin(campSessions, eq(campSessions.id, sessionStaff.sessionId))
    .where(
      and(
        eq(sessionStaff.userId, input.userId),
        eq(sessionStaff.status, 'accepted'),
        eq(campSessions.contractDocumentId, input.documentId),
        inArray(campSessions.status, SESSION_EDITABLE_STATUSES),
      ),
    )
    .limit(1)
  if (stillNeeded) return
  await db.update(signatureRequests).set({ status: 'cancelled' }).where(eq(signatureRequests.id, request.id))
}

/**
 * Withdraws a convocation. A draft (never sent) is simply removed. A sent or accepted one becomes
 * `cancelled` with `staff.convocation_cancelled`; the contract request still to sign is cancelled too,
 * unless another convocation of the person still needs it (releaseContract).
 */
export async function cancelConvocation(
  db: DbOrTx,
  ctx: EmailContext,
  input: { id: string; actor: CancelActor; sessionCancelled?: boolean },
): Promise<{ emails: EmailMessage[]; removed: boolean }> {
  const [row] = await db
    .select({
      convocation: sessionStaff,
      session: campSessions,
      email: users.email,
      firstName: users.firstName,
      accountStatus: users.status,
      roleName: staffRoles.name,
    })
    .from(sessionStaff)
    .innerJoin(campSessions, eq(campSessions.id, sessionStaff.sessionId))
    .innerJoin(users, eq(users.id, sessionStaff.userId))
    .leftJoin(staffRoles, eq(staffRoles.id, sessionStaff.role))
    .where(eq(sessionStaff.id, input.id))
    .limit(1)
    .for('update', { of: sessionStaff })
  if (!row) throw createError({ statusCode: 404, message: 'Convocazione non trovata' })
  const { convocation, session } = row
  if (!isSessionEditable(session.status)) throw createError({ statusCode: 409, message: SESSION_CLOSED })
  if (convocation.status === 'declined' || convocation.status === 'cancelled') {
    throw createError({ statusCode: 409, message: 'Questa convocazione è già chiusa' })
  }
  const audit = {
    actorUserId: input.actor.userId,
    entityType: 'session_staff',
    entityId: convocation.id,
    data: { sessionId: session.id, userId: convocation.userId, from: convocation.status },
    ip: input.actor.ip ?? null,
  }
  if (convocation.status === 'draft') {
    await db.delete(sessionStaff).where(eq(sessionStaff.id, convocation.id))
    await writeAudit(db, { ...audit, action: 'convocation.remove' })
    return { emails: [], removed: true }
  }
  await db
    .update(sessionStaff)
    .set({ status: 'cancelled', ...LEAVE_SESSION })
    .where(eq(sessionStaff.id, convocation.id))
  if (convocation.status === 'accepted' && session.contractDocumentId) {
    await releaseContract(db, { documentId: session.contractDocumentId, userId: convocation.userId })
  }
  await writeAudit(db, { ...audit, action: 'convocation.cancel' })
  // A convocation still waiting in the queue never reached the person: there is nothing to take back.
  const neverLeft = await withdrawQueuedEmails(db, {
    template: 'staff.convocation',
    toUserId: convocation.userId,
    sessionId: session.id,
  })
  if (neverLeft || row.accountStatus === 'disabled') return { emails: [], removed: false }
  return {
    emails: [
      convocationCancelledEmail(ctx, {
        to: row.email,
        toUserId: convocation.userId,
        firstName: row.firstName,
        session,
        roleName: row.roleName,
        sessionCancelled: input.sessionCancelled,
      }),
    ],
    removed: false,
  }
}

/** Convocations a cancelled session withdraws. */

/**
 * The session is being cancelled (server/domain/sessions.ts, transitionSession, before the status
 * changes): every convocation still open is withdrawn as cancelConvocation does one by one.
 */
export async function cancelSessionConvocations(
  db: DbOrTx,
  ctx: EmailContext,
  input: { sessionId: string; actor: CancelActor },
): Promise<EmailMessage[]> {
  const rows = await db
    .select({ id: sessionStaff.id })
    .from(sessionStaff)
    .where(and(eq(sessionStaff.sessionId, input.sessionId), inArray(sessionStaff.status, OPEN_CONVOCATIONS)))
    .for('update')
  const emails: EmailMessage[] = []
  for (const row of rows) {
    const result = await cancelConvocation(db, ctx, { id: row.id, actor: input.actor, sessionCancelled: true })
    emails.push(...result.emails)
  }
  return emails
}

/** The `staff.convocation_cancelled` emails cancelSessionConvocations would send now (the preview of the move). */
export async function sessionConvocationNotices(db: DbOrTx, sessionId: string): Promise<number> {
  const rows = await db
    .select({ id: sessionStaff.id })
    .from(sessionStaff)
    .innerJoin(users, eq(users.id, sessionStaff.userId))
    .where(and(eq(sessionStaff.sessionId, sessionId), inArray(sessionStaff.status, ['sent', 'accepted']), notDeleted))
  return rows.length
}

const ALREADY_ANSWERED: Record<ConvocationStatus, string> = {
  draft: 'Convocazione non trovata',
  sent: '',
  accepted: 'Hai già accettato questa convocazione',
  declined: 'Hai già rifiutato questa convocazione',
  cancelled: 'Questa convocazione è stata annullata',
}

/**
 * The staff member answers a sent convocation. Accepting, when the session has a contract that is not
 * archived, creates the signature request (requestSignatures) and returns its email; the request to
 * open on /firma/:id is returned too (also when it already existed).
 */
export async function answerConvocation(
  db: DbOrTx,
  ctx: EmailContext,
  input: { id: string; userId: string; answer: 'accept' | 'decline'; reason?: string | null; ip?: string | null },
): Promise<{ emails: EmailMessage[]; signatureRequestId: string | null }> {
  const [row] = await db
    .select({ convocation: sessionStaff, session: campSessions })
    .from(sessionStaff)
    .innerJoin(campSessions, eq(campSessions.id, sessionStaff.sessionId))
    .where(and(eq(sessionStaff.id, input.id), eq(sessionStaff.userId, input.userId)))
    .limit(1)
    .for('update', { of: sessionStaff })
  if (!row || row.convocation.status === 'draft') {
    throw createError({ statusCode: 404, message: 'Convocazione non trovata' })
  }
  const { convocation, session } = row
  if (convocation.status !== 'sent') {
    throw createError({ statusCode: 409, message: ALREADY_ANSWERED[convocation.status] })
  }
  if (!isSessionEditable(session.status)) {
    throw createError({ statusCode: 409, message: 'La sessione è conclusa o annullata: non serve più rispondere' })
  }
  const profile = await profileOf(db, input.userId)
  if (profile.status !== 'approved') {
    throw createError({ statusCode: 403, message: 'Il tuo profilo non è attivo: scrivi a Invictus Camp' })
  }
  const accept = input.answer === 'accept'
  await db
    .update(sessionStaff)
    .set({
      status: accept ? 'accepted' : 'declined',
      respondedAt: new Date(),
      declineReason: accept ? null : input.reason?.trim() || null,
      // Who declines leads no activity group and sleeps in no lodging.
      ...(!accept && LEAVE_SESSION),
    })
    .where(eq(sessionStaff.id, convocation.id))
  await writeAudit(db, {
    actorUserId: input.userId,
    action: accept ? 'convocation.accept' : 'convocation.decline',
    entityType: 'session_staff',
    entityId: convocation.id,
    data: { sessionId: session.id },
    ip: input.ip ?? null,
  })
  if (!accept || !session.contractDocumentId) return { emails: [], signatureRequestId: null }
  // An archived document is never requested (locked as the documents area does when assigning).
  const [contract] = await db
    .select({ archivedAt: documents.archivedAt })
    .from(documents)
    .where(eq(documents.id, session.contractDocumentId))
    .for('share')
  if (!contract || contract.archivedAt) return { emails: [], signatureRequestId: null }

  const created = await requestSignatures(db, {
    documentId: session.contractDocumentId,
    userIds: [input.userId],
    sessionId: session.id,
  })
  const emails = await signatureRequestEmails(
    db,
    ctx,
    created.map(request => request.id),
  )
  const [request] = await db
    .select({ id: signatureRequests.id, status: signatureRequests.status })
    .from(signatureRequests)
    .where(
      and(eq(signatureRequests.documentId, session.contractDocumentId), eq(signatureRequests.userId, input.userId)),
    )
    .limit(1)
  return { emails, signatureRequestId: request?.status === 'pending' ? request.id : null }
}

// ─── Reads: administration ─────────────────────────────────────────────────────────────────────────

/**
 * Every staff account with its application, for /admin/staff and /admin/v-team (with `team`, one of the
 * two), the deleted ones aside: how many sessions not started yet each person can come to and, with `sessionId`,
 * whether they can come to that one (P1: filter by session). With `sheet`, only who answers so in the sheet of the team.
 */
export async function staffList(
  db: DbOrTx,
  options: { today?: string; sessionId?: string; statuses?: readonly StaffStatus[] } & (
    { team?: StaffTeam; sheet?: undefined } | { team: StaffTeam; sheet: SheetAnswerFilter }
  ) = {},
): Promise<StaffListItem[]> {
  const today = options.today ?? todayIso()
  const session = options.sessionId ? await sessionFor(db, options.sessionId) : null
  const people = db
    .select({
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      phone: users.phone,
      accountStatus: users.status,
      status: staffProfiles.status,
      team: staffProfiles.team,
      roles: staffProfiles.roles,
      tags: staffProfiles.tags,
      city: staffProfiles.city,
      birthDate: staffProfiles.birthDate,
      appliedAt: staffProfiles.appliedAt,
    })
    .from(staffProfiles)
    .innerJoin(users, eq(users.id, staffProfiles.userId))
    .where(
      and(
        notDeleted,
        options.team ? eq(staffProfiles.team, options.team) : undefined,
        options.statuses ? inArray(staffProfiles.status, [...options.statuses]) : undefined,
      ),
    )
    .orderBy(asc(users.lastName), asc(users.firstName))
  const answered = db
    .select({ userId: sessionAvailability.userId, count: sql<number>`count(*)::int` })
    .from(sessionAvailability)
    .innerJoin(campSessions, eq(campSessions.id, sessionAvailability.sessionId))
    .where(openForAvailability(today))
    .groupBy(sessionAvailability.userId)
  const [rows, counts, forSession, matching] = await Promise.all([
    people,
    answered,
    session ? availableFor(db, session.id) : null,
    options.sheet ? peopleAnswering(db, options.team, options.sheet) : null,
  ])
  const countOf = new Map(counts.map(row => [row.userId, row.count]))
  return rows
    .filter(row => !matching || matching.has(row.userId))
    .map(row => ({
      ...row,
      appliedAt: iso(row.appliedAt),
      availableSessions: countOf.get(row.userId) ?? 0,
      available: forSession ? forSession.has(row.userId) : null,
    }))
}

/** The people who said they can come to a session. */
async function availableFor(db: DbOrTx, sessionId: string): Promise<Set<string>> {
  const rows = await db
    .select({ userId: sessionAvailability.userId })
    .from(sessionAvailability)
    .where(eq(sessionAvailability.sessionId, sessionId))
  return new Set(rows.map(row => row.userId))
}

/** The CV on a profile, as a file to show or download. */
async function cvFileOf(db: DbOrTx, cvFileId: string | null): Promise<FileDto | null> {
  if (!cvFileId) return null
  const [cv] = await db.select().from(files).where(eq(files.id, cvFileId)).limit(1)
  return cv ? toFileDto(cv) : null
}

/**
 * The required documents not there yet, in the staff area: each among the documents in a format it is taken in (PDF);
 * the CV sent with the application counts as the CV.
 */
function requiredDocumentsMissing(
  profile: Pick<ProfileRow, 'status' | 'cvFileId'>,
  documents: StaffDocumentDto[],
): RequiredStaffDocument[] {
  if (!inStaffArea(profile.status)) return []
  const there = (category: RequiredStaffDocument) =>
    (category === 'cv' && profile.cvFileId !== null) ||
    documents.some(
      d => d.category === category && (STAFF_DOCUMENT_TYPES as readonly string[]).includes(d.file.mimeType),
    )
  return REQUIRED_STAFF_DOCUMENTS.filter(category => !there(category))
}

/** The documents page of the signed-in person: the CV on the profile, the documents uploaded, what is missing. */
export async function myStaffDocuments(
  db: DbOrTx,
  profile: Pick<ProfileRow, 'userId' | 'status' | 'cvFileId'>,
): Promise<MyStaffDocuments> {
  const [cv, documents] = await Promise.all([cvFileOf(db, profile.cvFileId), staffDocuments(db, profile.userId)])
  return { cv, documents, documentsMissing: requiredDocumentsMissing(profile, documents) }
}

/**
 * Deletes one of the person's own personal documents with its file record, and returns the storage key of the file,
 * whose bytes go after the commit: 404 for anyone else's, 409 while it is the answer of a question of the sheet, which
 * is where it changes (form-files.ts).
 */
export function removeStaffDocument(db: DbOrTx, input: { userId: string; documentId: string }): Promise<string[]> {
  return removeOwnDocument(db, input, async () => {
    const profile = await profileOf(db, input.userId)
    return {
      answers: profile.formAnswers,
      form: await getForm(db, profile.team),
      refusal: label =>
        `È il file della domanda «${label}» della tua scheda: per cambiarlo o toglierlo vai alla Scheda personale.`,
    }
  })
}

/** Personal documents of an account, newest first. */
export async function staffDocuments(db: DbOrTx, userId: string): Promise<StaffDocumentDto[]> {
  const rows = await db
    .select({ document: personalDocuments, file: files })
    .from(personalDocuments)
    .innerJoin(files, eq(files.id, personalDocuments.fileId))
    .where(eq(personalDocuments.userId, userId))
    .orderBy(desc(personalDocuments.createdAt))
  return rows.map(({ document, file }) => ({
    id: document.id,
    title: document.title,
    category: document.category,
    file: toFileDto(file),
    createdAt: document.createdAt.toISOString(),
  }))
}

/**
 * The training area's list (docs/spec.md 3.18, §8): approved and inactive people of one team or both, with contacts,
 * team and state only. With `sheet`, only who answers so (never the contract formula: the handler refuses it).
 */
export async function staffTrainingList(
  db: DbOrTx,
  options: { team?: StaffTeam; sheet?: SheetAnswerFilter },
): Promise<StaffTrainingItem[]> {
  const { team, sheet } = options
  const list = await staffList(
    db,
    team && sheet ? { team, sheet, statuses: TRAINING_STATUSES } : { team, statuses: TRAINING_STATUSES },
  )
  return list.map(({ userId, firstName, lastName, email, phone, accountStatus, status, team }) => ({
    userId,
    firstName,
    lastName,
    email,
    phone,
    accountStatus,
    status,
    team,
  }))
}

/**
 * The page of one person: contacts, application, review, availability, convocations, documents. Out of the general
 * area (V-team on its people) without the health part: no health documents, no reserved section.
 */
export async function staffDetail(db: DbOrTx, userId: string, areas: Areas): Promise<StaffDetail> {
  const reviewer = alias(users, 'reviewer')
  const [row] = await db
    .select({
      user: users,
      profile: staffProfiles,
      cv: files,
      reviewerFirstName: reviewer.firstName,
      reviewerLastName: reviewer.lastName,
    })
    .from(staffProfiles)
    .innerJoin(users, eq(users.id, staffProfiles.userId))
    .leftJoin(files, eq(files.id, staffProfiles.cvFileId))
    .leftJoin(reviewer, eq(reviewer.id, staffProfiles.reviewedBy))
    .where(eq(staffProfiles.userId, userId))
    .limit(1)
  if (!row) throw createError({ statusCode: 404, message: 'Persona dello staff non trovata' })
  const { user, profile, cv } = row

  const [availability, confirmedAt]: [AvailabilitySession[], Date | null] = await Promise.all([
    db
      .select(availabilitySession)
      .from(sessionAvailability)
      .innerJoin(campSessions, eq(campSessions.id, sessionAvailability.sessionId))
      .where(and(eq(sessionAvailability.userId, userId), ne(campSessions.status, 'cancelled')))
      .orderBy(asc(campSessions.startDate)),
    lastOpenConfirmation(db, userId, todayIso()),
  ])

  const convocationRows = await db
    .select({
      convocation: sessionStaff,
      session: {
        id: campSessions.id,
        title: campSessions.title,
        status: campSessions.status,
        startDate: campSessions.startDate,
        endDate: campSessions.endDate,
        contractDocumentId: campSessions.contractDocumentId,
      },
      roleName: staffRoles.name,
    })
    .from(sessionStaff)
    .innerJoin(campSessions, eq(campSessions.id, sessionStaff.sessionId))
    .leftJoin(staffRoles, eq(staffRoles.id, sessionStaff.role))
    .where(eq(sessionStaff.userId, userId))
    .orderBy(desc(campSessions.startDate))
  const requests = await contractRequests(
    db,
    convocationRows.flatMap(({ session }) =>
      session.contractDocumentId ? [{ documentId: session.contractDocumentId, userId }] : [],
    ),
  )
  const convocations: StaffConvocationSummary[] = convocationRows.map(({ convocation, session, roleName }) => {
    const contract = contractState(session.contractDocumentId, requests.get(`${session.contractDocumentId}:${userId}`))
    return {
      id: convocation.id,
      sessionId: session.id,
      sessionTitle: session.title,
      sessionStatus: session.status,
      startDate: session.startDate,
      endDate: session.endDate,
      roleName,
      status: convocation.status,
      sentAt: iso(convocation.sentAt),
      respondedAt: iso(convocation.respondedAt),
      declineReason: convocation.declineReason,
      contract,
      confirmed: isConfirmed(convocation.status, contract),
    }
  })

  const template = applicationOutcome(profile)
  // Proposed in «Comunica l’esito», only while the outcome never left: the server refuses it otherwise.
  const outcome = async () => {
    const sent = template ? await outcomeSent(db, userId, template) : undefined
    const proposal =
      template && !sent ? outcomeProposal((await loadEmailSettings(db)).texts, template, user.firstName) : null
    return { sent, proposal }
  }

  const { firstName, lastName, email, phone } = user
  const [documents, training, sheet, { sent, proposal }] = await Promise.all([
    staffDocuments(db, userId),
    trainingInterestsOf(db, userId),
    staffSheetDetail(db, { profile, account: { firstName, lastName, email, phone }, accountStatus: user.status }),
    outcome(),
  ])
  const general = isGeneral(areas)
  const shown = general ? documents : documents.filter(d => !HEALTH_DOCUMENT_CATEGORIES.includes(d.category))
  return {
    view: 'full',
    userId: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    accountStatus: user.status,
    createdAt: user.createdAt.toISOString(),
    status: profile.status,
    team: profile.team,
    sheet,
    healthConsentAt: general ? iso(profile.usefulInfoConsentAt) : null,
    roles: profile.roles,
    tags: profile.tags,
    cv: cv ? toFileDto(cv) : null,
    appliedAt: iso(profile.appliedAt),
    reviewedAt: iso(profile.reviewedAt),
    reviewedByName: row.reviewerFirstName ? `${row.reviewerFirstName} ${row.reviewerLastName ?? ''}`.trim() : null,
    reviewNotes: profile.reviewNotes,
    availability,
    availabilityConfirmedAt: iso(confirmedAt),
    availabilityResetRequestedAt: iso(profile.availabilityResetRequestedAt),
    convocations,
    documents: shown,
    documentsMissing: requiredDocumentsMissing(profile, documents),
    training,
    outcome: {
      template,
      subject: proposal?.subject ?? '',
      defaultMessage: proposal?.message ?? '',
      sentAt: iso(sent?.at),
      queued: sent?.queued ?? false,
    },
  }
}

/**
 * The page of a person as the training area reads it (docs/spec.md 3.18, §8; William, 07/12/2026): the sheet without
 * the health section (never in it) and without the contract formula, the identity document and the certificates.
 */
export async function staffTrainingDetail(db: DbOrTx, userId: string): Promise<StaffTrainingDetail> {
  const [row] = await db
    .select({ user: users, profile: staffProfiles })
    .from(staffProfiles)
    .innerJoin(users, eq(users.id, staffProfiles.userId))
    .where(eq(staffProfiles.userId, userId))
    .limit(1)
  if (!row) throw createError({ statusCode: 404, message: 'Persona dello staff non trovata' })
  const { user, profile } = row
  const { firstName, lastName, email, phone } = user
  const [documents, training, { move: _move, ...sheet }] = await Promise.all([
    staffDocuments(db, userId),
    trainingInterestsOf(db, userId),
    staffSheetDetail(db, { profile, account: { firstName, lastName, email, phone }, accountStatus: user.status }),
  ])
  const contract = sheet.form.sections.flatMap(section => section.questions).find(q => q.id === CONTRACT_QUESTION)
  const { [CONTRACT_QUESTION]: _contract, ...answers } = sheet.answers
  return {
    view: 'training',
    userId,
    firstName,
    lastName,
    email,
    phone,
    accountStatus: user.status,
    status: profile.status,
    team: profile.team,
    sheet: {
      ...sheet,
      answers,
      form: {
        ...sheet.form,
        sections: sheet.form.sections.map(section => ({
          ...section,
          questions: section.questions.filter(question => question.id !== CONTRACT_QUESTION),
        })),
      },
      hidden: sheet.hidden.filter(id => id !== CONTRACT_QUESTION),
      // The missing answers are said by label (readSheet).
      missing: sheet.missing.filter(label => !contract || label !== (contract.short ?? contract.label)),
    },
    documents: documents.filter(d => (TRAINING_DOCUMENTS as readonly string[]).includes(d.category)),
    training,
  }
}

const STATUS_ORDER: Record<ConvocationStatus, number> = { draft: 0, sent: 1, accepted: 2, declined: 3, cancelled: 4 }

/**
 * The Staff tab of a session: its convocations, and the approved people who can still be added, only
 * those who said they can come to it (spec 3.5). The server does not refuse the others: the rule is
 * about what the administration is offered, a convocation stays its decision.
 */
export async function sessionStaffData(db: DbOrTx, sessionId: string, areas: Areas): Promise<SessionStaffData> {
  // The convocations and the people to add of the teams the areas work on: the v-team alone for V-team. The general
  // area all of them, also a convocation whose profile is gone.
  const ofTeams = isGeneral(areas) ? undefined : inArray(staffProfiles.team, teamsOfAreas(areas))
  const [row] = await db
    .select({ session: campSessions, contractTitle: documents.title })
    .from(campSessions)
    .leftJoin(documents, eq(documents.id, campSessions.contractDocumentId))
    .where(eq(campSessions.id, sessionId))
    .limit(1)
  if (!row) throw createError({ statusCode: 404, message: 'Sessione non trovata' })
  const { session } = row

  const [convocationRows, availablePeople, availableIds] = await Promise.all([
    db
      .select({
        convocation: sessionStaff,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        phone: users.phone,
        accountStatus: users.status,
        profileStatus: staffProfiles.status,
        team: staffProfiles.team,
        staffRoles: staffProfiles.roles,
      })
      .from(sessionStaff)
      .innerJoin(users, eq(users.id, sessionStaff.userId))
      .leftJoin(staffProfiles, eq(staffProfiles.userId, sessionStaff.userId))
      // A deleted account stays where it came and, in a session still open, where it holds a place: «Annulla la
      // convocazione» frees it.
      .where(
        and(
          eq(sessionStaff.sessionId, sessionId),
          or(
            notDeleted,
            inArray(sessionStaff.status, isSessionEditable(session.status) ? OPEN_CONVOCATIONS : ['accepted']),
          ),
          ofTeams,
        ),
      )
      .orderBy(asc(users.lastName), asc(users.firstName)),
    // Approved people who said they can come to this session.
    db
      .select({
        userId: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        team: staffProfiles.team,
        roles: staffProfiles.roles,
        tags: staffProfiles.tags,
        city: staffProfiles.city,
        birthDate: staffProfiles.birthDate,
      })
      .from(staffProfiles)
      .innerJoin(users, eq(users.id, staffProfiles.userId))
      .innerJoin(
        sessionAvailability,
        and(eq(sessionAvailability.userId, staffProfiles.userId), eq(sessionAvailability.sessionId, sessionId)),
      )
      .where(and(eq(staffProfiles.status, 'approved'), notDeleted, ofTeams))
      .orderBy(asc(users.lastName), asc(users.firstName)),
    availableFor(db, sessionId),
  ])

  const contractId = session.contractDocumentId
  const requests = contractId
    ? await contractRequests(
        db,
        convocationRows.map(r => ({ documentId: contractId, userId: r.convocation.userId })),
      )
    : new Map<string, { id: string; status: SignatureStatus }>()

  const convocations: SessionConvocation[] = convocationRows
    .map(({ convocation, ...person }) => {
      const contract = contractState(contractId, requests.get(`${contractId}:${convocation.userId}`))
      return {
        id: convocation.id,
        userId: convocation.userId,
        firstName: person.firstName,
        lastName: person.lastName,
        email: person.email,
        phone: person.phone,
        team: person.team ?? 'staff',
        staffRoles: person.staffRoles ?? [],
        role: convocation.role,
        status: convocation.status,
        message: convocation.message,
        sentAt: iso(convocation.sentAt),
        respondedAt: iso(convocation.respondedAt),
        declineReason: convocation.declineReason,
        available: availableIds.has(convocation.userId),
        contract,
        confirmed: isConfirmed(convocation.status, contract),
        // Whether the next email reaches the person: the convocation needs approved staff, the notice
        // of its cancellation only an account that is not deleted (cancelConvocation).
        sendable:
          person.accountStatus !== 'disabled' &&
          (convocation.status !== 'draft' || person.profileStatus === 'approved'),
      }
    })
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])

  const open = new Set(convocations.filter(c => OPEN_CONVOCATIONS.includes(c.status)).map(c => c.userId))
  const previous = new Map(
    convocations.flatMap(c => (c.status === 'declined' || c.status === 'cancelled' ? [[c.userId, c.status]] : [])) as [
      string,
      'declined' | 'cancelled',
    ][],
  )
  const available: AvailableStaff[] = availablePeople
    .filter(person => !open.has(person.userId))
    .map(person => ({ ...person, previousStatus: previous.get(person.userId) ?? null }))

  return {
    session: {
      id: session.id,
      title: session.title,
      startDate: session.startDate,
      endDate: session.endDate,
      status: session.status,
      staffNeeded: session.staffNeeded,
      editable: isSessionEditable(session.status),
      contract: contractId ? { id: contractId, title: row.contractTitle ?? 'Contratto' } : null,
    },
    convocations,
    available,
  }
}

// ─── Reads: staff side ─────────────────────────────────────────────────────────────────────────────

/** The signature of the sheet's PDF in force (staff-sheets.ts). */
export async function sheetSignature(db: DbOrTx, userId: string): Promise<StaffSheetSignature | null> {
  const [row] = await db
    .select({ id: signatureRequests.id, status: signatureRequests.status, signedAt: signatureRequests.signedAt })
    .from(documents)
    .innerJoin(signatureRequests, eq(signatureRequests.documentId, documents.id))
    .where(and(eq(documents.staffUserId, userId), isNull(documents.archivedAt), eq(signatureRequests.userId, userId)))
    .limit(1)
  return row ? { ...row, signedAt: iso(row.signedAt) } : null
}

/** The sheet of a person as saved, with its PDF and the health answers. */
export async function savedSheet(db: DbOrTx, profile: ProfileRow): Promise<StaffSheetSaved> {
  return sheetDto(db, profile, await getForm(db, profile.team))
}

async function sheetDto(db: DbOrTx, profile: ProfileRow, form: FormDto): Promise<StaffSheetSaved> {
  const { sheet, answers, health, missing } = readSheet(form, profile)
  const [files, signature] = await Promise.all([
    answerFiles(db, profile.userId, [answers]),
    sheetSignature(db, profile.userId),
  ])
  return {
    sheet,
    answers,
    files,
    health: { answers: health, consentAt: iso(profile.usefulInfoConsentAt) },
    missing,
    signature,
    version: sheetVersion(profile),
  }
}

/**
 * The personal sheet of the signed-in person, from the rows `requireStaff` read: the account's details, the form of
 * the team, what they filled in with its PDF and the health answers.
 */
export async function myStaffSheet(
  db: DbOrTx,
  user: Pick<typeof users.$inferSelect, 'firstName' | 'lastName' | 'email' | 'phone'>,
  profile: ProfileRow,
): Promise<StaffSheetDto> {
  const form = await getForm(db, profile.team)
  return {
    account: { firstName: user.firstName, lastName: user.lastName, email: user.email, phone: user.phone },
    team: profile.team,
    form: formView(form),
    ...(await sheetDto(db, profile, form)),
  }
}

/**
 * The sessions availability is asked for, by date, with the person's answer: approved staff only. A
 * session they are convoked to (sent or accepted) says so.
 */
export async function myAvailability(
  db: DbOrTx,
  profile: Pick<ProfileRow, 'userId' | 'status' | 'availabilityResetRequestedAt'>,
  today: string = todayIso(),
): Promise<MyAvailability> {
  const resetRequestedAt = iso(profile.availabilityResetRequestedAt)
  // Only approved staff see the sessions: before approval (or after a rejection) they are not theirs to know.
  if (profile.status !== 'approved') return { canEdit: false, confirmedAt: null, resetRequestedAt, sessions: [] }
  const rows = await db
    .select({
      session: availabilitySession,
      answer: sessionAvailability.id,
      convocation: sessionStaff.status,
      confirmedAt: availabilityConfirmations.createdAt,
    })
    .from(campSessions)
    .leftJoin(
      sessionAvailability,
      and(eq(sessionAvailability.sessionId, campSessions.id), eq(sessionAvailability.userId, profile.userId)),
    )
    .leftJoin(
      availabilityConfirmations,
      and(
        eq(availabilityConfirmations.sessionId, campSessions.id),
        eq(availabilityConfirmations.userId, profile.userId),
      ),
    )
    .leftJoin(sessionStaff, and(eq(sessionStaff.sessionId, campSessions.id), eq(sessionStaff.userId, profile.userId)))
    .where(openForAvailability(today))
    .orderBy(asc(campSessions.startDate))
  const confirmedAt = rows.reduce<Date | null>(
    (last, row) => (row.confirmedAt && (!last || row.confirmedAt > last) ? row.confirmedAt : last),
    null,
  )
  return {
    canEdit: true,
    confirmedAt: iso(confirmedAt),
    resetRequestedAt,
    sessions: rows.map(row => ({
      ...row.session,
      available: row.answer !== null,
      convoked: row.convocation === 'sent' || row.convocation === 'accepted',
      locked: row.confirmedAt !== null,
    })),
  }
}

/**
 * The convocations of the signed-in person (never the drafts), by session date. Only approved staff can
 * answer: an inactive person still sees the ones waiting, without the buttons.
 */
export async function myConvocations(
  db: DbOrTx,
  userId: string,
  options: { approved: boolean },
): Promise<MyConvocation[]> {
  const rows = await db
    .select({
      convocation: sessionStaff,
      session: {
        id: campSessions.id,
        title: campSessions.title,
        description: campSessions.description,
        location: campSessions.location,
        startDate: campSessions.startDate,
        endDate: campSessions.endDate,
        status: campSessions.status,
        contractDocumentId: campSessions.contractDocumentId,
      },
      contractTitle: documents.title,
      roleName: staffRoles.name,
      firstName: users.firstName,
    })
    .from(sessionStaff)
    .innerJoin(users, eq(users.id, sessionStaff.userId))
    .innerJoin(campSessions, eq(campSessions.id, sessionStaff.sessionId))
    .leftJoin(documents, eq(documents.id, campSessions.contractDocumentId))
    .leftJoin(staffRoles, eq(staffRoles.id, sessionStaff.role))
    .where(and(eq(sessionStaff.userId, userId), ne(sessionStaff.status, 'draft')))
    .orderBy(asc(campSessions.startDate))
  const requests = await contractRequests(
    db,
    rows.flatMap(({ session }) =>
      session.contractDocumentId ? [{ documentId: session.contractDocumentId, userId }] : [],
    ),
  )
  return rows.map(({ convocation, session, contractTitle, roleName, firstName }) => {
    const { contractDocumentId, ...sessionFields } = session
    const request = contractDocumentId ? requests.get(`${contractDocumentId}:${userId}`) : undefined
    const contract = contractState(contractDocumentId, request)
    return {
      id: convocation.id,
      session: sessionFields,
      roleName,
      status: convocation.status,
      message: convocation.message && convocationMessage(convocation.message, firstName, session),
      sentAt: iso(convocation.sentAt),
      respondedAt: iso(convocation.respondedAt),
      declineReason: convocation.declineReason,
      contract,
      contractRequestId: request?.status === 'pending' ? request.id : null,
      contractTitle: contractTitle ?? null,
      confirmed: isConfirmed(convocation.status, contract),
      answerable: options.approved && isConvocationWaiting({ status: convocation.status, session }),
    }
  })
}

/** The home of the signed-in staff member, whatever the status of the application. */
export async function staffHome(db: DbOrTx, profile: ProfileRow, today: string = todayIso()): Promise<StaffHome> {
  // Before the approval the home is only where the application stands.
  if (!inStaffArea(profile.status)) {
    return {
      status: profile.status,
      toAnswer: [],
      upcoming: [],
      availability: { available: 0, total: 0, toConfirm: 0 },
      sheetMissing: [],
      team: profile.team,
      documentsMissing: [],
    }
  }
  const [convocations, { sessions }, documents, sheetMissing] = await Promise.all([
    myConvocations(db, profile.userId, { approved: profile.status === 'approved' }),
    myAvailability(db, profile, today),
    staffDocuments(db, profile.userId),
    sheetMissingOf(db, profile),
  ])
  const available = sessions.filter(session => session.available).length
  return {
    status: profile.status,
    toAnswer: convocations.filter(c => c.answerable),
    upcoming: convocations.filter(c => c.status === 'accepted' && isSessionAhead(c.session, today)),
    availability: { available, total: sessions.length, toConfirm: sessions.filter(session => !session.locked).length },
    sheetMissing,
    team: profile.team,
    documentsMissing: requiredDocumentsMissing(profile, documents),
  }
}
