// Who of the administration sees and does what (docs/spec.md 3.18): the rules on one record and the conditions of the
// lists, in one module, so that a list and the check on one of its rows never disagree. Every handler of /api/admin
// names the areas it serves (requireAdmin, server/utils/auth.ts); what depends on the record (a person, a resource, a
// request, a message, a template, an email, a file) is decided here. `general` sees and does everything.
import { and, eq, inArray, isNotNull, isNull, ne, not, notInArray, or, sql, type SQL } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { CONTRACT_QUESTION } from '../../shared/content/staff-form'
import type { AssignTarget } from '../../shared/types/documents'
import type { Audience } from '../../shared/types/domain'
import { AREA_REFUSAL, TRAINING_DOCUMENTS, hasArea, isGeneral } from '../../shared/utils/admin-areas'
import {
  STAFF_STATUSES,
  STAFF_TEAMS,
  inStaffArea,
  type AdminArea,
  type DocumentArea,
  type FilePurpose,
  type ResourceVisibility,
  type StaffTeam,
} from '../../shared/utils/constants'
import {
  communications,
  documents,
  messageTemplates,
  personalDocuments,
  sessionStaff,
  signatureRequests,
  staffProfiles,
  staffRoles,
  users,
} from '../db/schema'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import { healthDocument } from './health-documents'
import { requestAccountId } from './signature-requests'

export type Areas = readonly AdminArea[]
/**
 * The gestionale acting by itself (a release archived when a new one is made, a family sending its own link again):
 * not an admin, so every area.
 */
export const SYSTEM: Areas = ['general']
/** The area a person belongs to (R3): a family's account, a person of the v-team, or the rest (general). */
export type PersonArea = 'family' | 'volunteer' | 'general'

/** 403: a part, or something asked in a request, outside the areas (R8). Nothing is done. */
export function outsideAreas(message: string = AREA_REFUSAL): DomainError {
  return new DomainError(403, message)
}

/** 403 unless one of `wanted` is among the areas (`general` always is). */
export function requireArea(areas: Areas, ...wanted: AdminArea[]): void {
  if (!hasArea(areas, ...wanted)) throw outsideAreas()
}

// ─── People (R3) ───────────────────────────────────────────────────────────────────────────────────

/** The area of a person (R3) from their role and team, as SQL: the rule every list and check of people reads. */
export function personArea(role: SQL | AnyPgColumn, team: SQL | AnyPgColumn): SQL<PersonArea> {
  return sql<PersonArea>`case when ${role} = 'family' then 'family'
    when ${role} = 'staff' and ${team} = 'volunteer' then 'volunteer' else 'general' end`
}

/** The area of the account in `userId` (a column or an expression), as SQL; null when there is no account. */
export function accountArea(userId: SQL | AnyPgColumn): SQL<PersonArea | null> {
  return sql<PersonArea | null>`(select ${personArea(sql`acc.role`, sql`accp.team`)}
    from ${users} acc left join ${staffProfiles} accp on accp.user_id = acc.id where acc.id = ${userId})`
}

/** The areas of people an admin sees: null for `general` (everyone), otherwise families and v-team by area. */
export function personAreasOf(areas: Areas): PersonArea[] | null {
  if (isGeneral(areas)) return null
  return (['family', 'volunteer'] as const).filter(area => areas.includes(area))
}

/** Condition: the account in `userId` is a person of the areas; undefined when they see everyone. */
export function accountOfAreas(areas: Areas, userId: SQL | AnyPgColumn): SQL | undefined {
  const seen = personAreasOf(areas)
  if (!seen) return undefined
  return seen.length ? inArray(accountArea(userId), seen) : sql`false`
}

/** The area of an account; null when there is none. */
export async function areaOfUser(db: DbOrTx, userId: string): Promise<PersonArea | null> {
  const [row] = await db.select({ area: accountArea(sql`${userId}::uuid`) }).from(sql`(select 1) as one`)
  return row?.area ?? null
}

/** 404 unless the account is a person of the areas (a record of another area is not found, R8). */
export async function requireAccountOfAreas(
  db: DbOrTx,
  areas: Areas,
  userId: string,
  message = 'Non trovato',
): Promise<PersonArea> {
  const area = await areaOfUser(db, userId)
  const seen = personAreasOf(areas)
  if (!area || (seen && !seen.includes(area))) throw new DomainError(404, message)
  return area
}

// ─── Staff and v-team ──────────────────────────────────────────────────────────────────────────────

/** The teams whose people the areas work on (approvals, convocations, roles): both for general, the v-team for V. */
export function teamsOfAreas(areas: Areas): StaffTeam[] {
  if (isGeneral(areas)) return [...STAFF_TEAMS]
  return areas.includes('volunteer') ? ['volunteer'] : []
}

/** 403 unless the areas work on the team. */
export function requireTeam(areas: Areas, team: StaffTeam, message: string = AREA_REFUSAL): void {
  if (!teamsOfAreas(areas).includes(team)) throw outsideAreas(message)
}

/** The staff the training area reads (its view of Staff and V-team): both teams, approved or inactive (R3). */
export const TRAINING_STATUSES = STAFF_STATUSES.filter(inStaffArea)
export const inTrainingView = inArray(staffProfiles.status, TRAINING_STATUSES)
/** An account of the training view (`users` and `staff_profiles` in the query). */
export const trainingAccount = and(eq(users.role, 'staff'), inTrainingView)!

/** The staff of the teams the areas work on (`staff_profiles` in the query): undefined for `general`. */
export function staffOfAreas(areas: Areas, team: AnyPgColumn = staffProfiles.team): SQL | undefined {
  if (isGeneral(areas)) return undefined
  const teams = teamsOfAreas(areas)
  return teams.length ? inArray(team, teams) : sql`false`
}

/**
 * The access of the areas to one person of staff or v-team: `full` for who works on their team, `training` for the
 * training area on the people of its view; 404 for anyone else, and for an account that is not of staff.
 */
export async function staffAccess(db: DbOrTx, areas: Areas, userId: string): Promise<'full' | 'training'> {
  // The general area: the page itself says when there is nobody.
  if (isGeneral(areas)) return 'full'
  const [profile] = await db
    .select({ team: staffProfiles.team, status: staffProfiles.status })
    .from(staffProfiles)
    .where(eq(staffProfiles.userId, userId))
    .limit(1)
  if (profile && teamsOfAreas(areas).includes(profile.team)) return 'full'
  if (profile && areas.includes('training') && inStaffArea(profile.status)) return 'training'
  throw new DomainError(404, 'Persona dello staff non trovata')
}

/**
 * How the areas read the list of a team, or of both without one (GET /api/admin/staff and its export): whole for who
 * works on the team (the v-team for V-team without a team asked), the training view for Formazione; 403 otherwise.
 */
export function staffListAccess(
  areas: Areas,
  team?: StaffTeam,
): { access: 'full' | 'training'; team: StaffTeam | undefined } {
  const teams = teamsOfAreas(areas)
  if (team ? teams.includes(team) : teams.length) {
    return { access: 'full', team: team ?? (teams.length === 1 ? teams[0] : undefined) }
  }
  if (areas.includes('training')) return { access: 'training', team }
  throw outsideAreas()
}

/**
 * The filters of the lists of staff and v-team (and of their export) the training view takes (docs/spec.md 3.18, §8):
 * the search and «Risposta della scheda». The candidates, roles, age, availability and the contract formula are fields
 * it does not see: asking for them is a 403 (R11), never ignored.
 */
export function requireTrainingFilters(filters: {
  tab?: string
  role?: string | null
  age?: string | null
  availability?: string | null
  sessionId?: string | null
  question?: string | null
}): void {
  const { tab, role, age, availability, sessionId, question } = filters
  if (tab === 'review' || role || age || availability || sessionId || question === CONTRACT_QUESTION) {
    throw outsideAreas()
  }
}

/** 403 unless every person is of a team the areas work on (an action on several people: nothing is done). */
export async function requireStaffOfTeams(db: DbOrTx, areas: Areas, userIds: readonly string[]): Promise<void> {
  if (isGeneral(areas) || !userIds.length) return
  const teams = teamsOfAreas(areas)
  const [row] = await db
    .select({ outside: sql<number>`count(*)::int` })
    .from(staffProfiles)
    .where(
      and(
        inArray(staffProfiles.userId, [...userIds]),
        teams.length ? notInArray(staffProfiles.team, teams) : undefined,
      ),
    )
  if (row?.outside) throw outsideAreas('Puoi agire solo sulle persone della tua squadra')
}

/**
 * 404 unless every convocation exists and is of a person of a team the areas work on (a convocation of the other team
 * is not found, R8): nothing is done.
 */
export async function requireConvocationsOfAreas(db: DbOrTx, areas: Areas, ids: readonly string[]): Promise<void> {
  const unique = [...new Set(ids)]
  if (!unique.length || isGeneral(areas)) return
  const [row] = await db
    .select({ seen: sql<number>`count(*)::int` })
    .from(sessionStaff)
    .innerJoin(staffProfiles, eq(staffProfiles.userId, sessionStaff.userId))
    .where(and(inArray(sessionStaff.id, unique), staffOfAreas(areas)))
  if (row?.seen !== unique.length) throw new DomainError(404, 'Convocazione non trovata')
}

/** 404 for a role that does not exist, 403 for a role of a team the areas do not work on. */
export async function requireRoleOfAreas(db: DbOrTx, areas: Areas, roleId: string): Promise<void> {
  if (isGeneral(areas)) return
  const [role] = await db.select({ team: staffRoles.team }).from(staffRoles).where(eq(staffRoles.id, roleId)).limit(1)
  if (!role) throw new DomainError(404, 'Ruolo non trovato')
  requireTeam(areas, role.team, 'Il ruolo è dell’altra squadra')
}

/**
 * 404 unless the areas work on the team of this person (the actions of the page of a person, «per squadra»). Call it in
 * the transaction of the action: the profile stays locked, so a move to the other team waits for it.
 */
export async function requireStaffOfAreas(db: DbOrTx, areas: Areas, userId: string): Promise<void> {
  if (isGeneral(areas)) return
  const [profile] = await db
    .select({ team: staffProfiles.team })
    .from(staffProfiles)
    .where(eq(staffProfiles.userId, userId))
    .limit(1)
    // Not `share`: two actions on the same person would each wait for the other's to become an update.
    .for('no key update')
  if (!profile || !teamsOfAreas(areas).includes(profile.team)) {
    throw new DomainError(404, 'Persona dello staff non trovata')
  }
}

// ─── Resources (R4) ────────────────────────────────────────────────────────────────────────────────

/** The area of a new resource seen by these people in «Risorse». */
export const VISIBILITY_AREA: Record<ResourceVisibility, DocumentArea> = {
  both: 'general',
  staff: 'general',
  volunteer: 'volunteer',
  family: 'family',
}

/** The area of the personal sheet of a person of the team: it follows them when they move (R4). */
export const TEAM_AREA: Record<StaffTeam, DocumentArea> = { staff: 'general', volunteer: 'volunteer' }

/**
 * The area of a new resource: the one of who sees it; only for who it is assigned to, the one area among Famiglie and
 * V-team of who makes it, or the one chosen (general when nothing is chosen by the general area). 403 when the
 * visibility or the chosen area is not of who makes it, 400 when the area must be chosen.
 */
export function newDocumentArea(
  areas: Areas,
  input: { visibility?: ResourceVisibility | null; area?: DocumentArea | null },
): DocumentArea {
  const owned = personAreasOf(areas)
  const visibility = input.visibility ?? null
  if (visibility) {
    // Shown to the people of an area, it is of that area: the areas show it only to their own.
    if (!hasArea(areas, VISIBILITY_AREA[visibility])) {
      throw outsideAreas('Puoi mostrare la risorsa solo alle persone delle tue aree')
    }
    return VISIBILITY_AREA[visibility]
  }
  if (!owned) return input.area ?? 'general'
  if (input.area) {
    if (!owned.includes(input.area)) throw outsideAreas('Puoi creare risorse solo per le tue aree')
    return input.area
  }
  if (owned.length === 1) return owned[0]!
  if (!owned.length) throw outsideAreas()
  throw new DomainError(400, 'Scegli l’area della risorsa: Famiglie o V-team')
}

/** Requests (signature_requests in the query) of a person of the areas: undefined when they see everyone. */
export function requestsOfAreas(areas: Areas): SQL | undefined {
  return accountOfAreas(areas, requestAccountId)
}

/** Resources the areas own: undefined for `general`. */
export function ownedDocuments(areas: Areas): SQL | undefined {
  const owned = personAreasOf(areas)
  if (!owned) return undefined
  return owned.length ? inArray(documents.area, owned) : sql`false`
}

/**
 * Resources with people of the areas in (R4): a live request of one of theirs, or a resource in force shown to them
 * in «Risorse». Undefined for `general`.
 */
function documentsWithPeopleOf(areas: Areas): SQL | undefined {
  const seen = personAreasOf(areas)
  if (!seen) return undefined
  if (!seen.length) return sql`false`
  const shownTo: ResourceVisibility[] = [
    ...(seen.includes('family') ? (['family'] as const) : []),
    ...(seen.includes('volunteer') ? (['volunteer', 'both'] as const) : []),
  ]
  return or(
    and(isNull(documents.archivedAt), inArray(documents.visibility, shownTo)),
    sql`exists (select 1 from ${signatureRequests} where ${signatureRequests.documentId} = ${documents.id}
      and ${signatureRequests.status} <> 'cancelled' and ${requestsOfAreas(areas)})`,
  )
}

/** Resources the areas see (owned, or with their people in): undefined for `general`. */
export function documentsSeenBy(areas: Areas): SQL | undefined {
  const owned = ownedDocuments(areas)
  return owned && or(owned, documentsWithPeopleOf(areas))
}

/** `owner`: the area of the resource is among the areas; `people`: only their people are in it (read and remind). */
export type DocumentAccess = 'owner' | 'people'

async function documentAccess(db: DbOrTx, areas: Areas, documentId: string): Promise<DocumentAccess | null> {
  const people = documentsWithPeopleOf(areas)
  const [row] = await db
    .select({ area: documents.area, people: people ? sql<boolean>`(${people})` : sql<boolean>`true` })
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1)
  if (!row) return null
  if (hasArea(areas, row.area)) return 'owner'
  return row.people ? 'people' : null
}

/**
 * The access of the areas to a resource: 404 when it is of another area without their people in; 403 when they need
 * to own it (change it, assign it, archive it) and only their people are in it.
 */
export async function requireDocumentAccess(
  db: DbOrTx,
  areas: Areas,
  documentId: string,
  need: DocumentAccess,
): Promise<DocumentAccess> {
  const access = await documentAccess(db, areas, documentId)
  if (!access) throw new DomainError(404, 'Risorsa non trovata')
  if (need === 'owner' && access !== 'owner') {
    throw outsideAreas('La risorsa è di un’altra area: puoi vederla e sollecitare le tue persone')
  }
  return access
}

/**
 * One request the areas reach, by its resource or by its person: whether they own the resource. 404 when neither (or
 * there is no such request).
 */
export async function requestAccess(db: DbOrTx, areas: Areas, requestId: string): Promise<boolean> {
  const person = requestsOfAreas(areas)
  const [row] = await db
    .select({ area: documents.area, person: person ? sql<boolean>`(${person})` : sql<boolean>`true` })
    .from(signatureRequests)
    .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
    .where(eq(signatureRequests.id, requestId))
    .limit(1)
  const owner = Boolean(row) && hasArea(areas, row!.area)
  if (!row || (!owner && !row.person)) throw new DomainError(404, 'Richiesta non trovata')
  return owner
}

/**
 * The target of «Assegna» within the areas (docs/spec.md 3.18, §11): Famiglie the families (chosen, all, of a session),
 * V-team the people of the v-team (chosen, all, of a session), named as such. Anything else is a 403, nothing assigned.
 */
export async function requireTargetOfAreas(db: DbOrTx, areas: Areas, target: AssignTarget): Promise<void> {
  if (isGeneral(areas)) return
  const refuse = () => outsideAreas('Puoi assegnare la risorsa solo alle persone delle tue aree')
  const volunteersOnly = (teams: readonly StaffTeam[] | undefined) =>
    areas.includes('volunteer') && onlyVolunteers(teams)
  switch (target.type) {
    case 'all_families':
    case 'session_families':
      if (!areas.includes('family')) throw refuse()
      return
    case 'all_staff':
    case 'session_staff':
      if (!volunteersOnly(target.teams)) throw refuse()
      return
    case 'users': {
      const seen = accountOfAreas(areas, users.id)
      const [row] = await db
        .select({ outside: sql<number>`count(*) filter (where not coalesce(${seen}, false))::int` })
        .from(users)
        .where(inArray(users.id, target.userIds))
      if (row?.outside) throw refuse()
    }
  }
}

// ─── Messages and templates (R5) ───────────────────────────────────────────────────────────────────

/** The areas that may own a message other than the general one, in the order R5 tries them. */
const MESSAGE_AREAS = ['family', 'volunteer', 'training'] as const

type MessageArea = (typeof MESSAGE_AREAS)[number]

/** Whether teams are the v-team alone, as V-team names them in a target or an audience. */
const onlyVolunteers = (teams: readonly StaffTeam[] | undefined) => teams?.length === 1 && teams[0] === 'volunteer'

/** The areas every account of the list is of (families, the v-team, the training view), in one query. */
async function areasOfAccounts(db: DbOrTx, userIds: readonly string[]): Promise<Set<MessageArea>> {
  const unique = [...new Set(userIds)]
  if (!unique.length) return new Set()
  const area = personArea(users.role, staffProfiles.team)
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      family: sql<number>`count(*) filter (where ${area} = 'family')::int`,
      volunteer: sql<number>`count(*) filter (where ${area} = 'volunteer')::int`,
      training: sql<number>`count(*) filter (where ${trainingAccount})::int`,
    })
    .from(users)
    .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
    .where(inArray(users.id, unique))
  if (row?.total !== unique.length) return new Set()
  return new Set(MESSAGE_AREAS.filter(each => row[each] === unique.length))
}

/** Whether an area writes to every recipient of the audience (docs/spec.md 3.18, §9.1); `accounts` for `users`. */
function admits(area: MessageArea, audience: Audience, accounts: Set<MessageArea>): boolean {
  switch (audience.type) {
    case 'contacts': {
      if (area === 'training' || audience.groupIds.length || audience.contactIds.length) return false
      return audience.kinds.length > 0 && audience.kinds.every(kind => kind === area)
    }
    case 'session_families':
      return area === 'family'
    case 'session_staff':
      return area === 'volunteer' && onlyVolunteers(audience.teams)
    case 'users':
      return accounts.has(area)
    case 'training':
      return area === 'training'
  }
}

/**
 * The area of a message (R5), written at every save: the first among Famiglie, V-team and Formazione that who writes
 * has (the general area counts as Famiglie and V-team) and that writes to every recipient; otherwise general. The
 * interested in a training are always of the training area. 403 when who writes has not the general area and none of
 * theirs writes to all of them.
 */
export async function communicationArea(
  db: DbOrTx,
  writer: Areas,
  audience: Audience,
  kept?: AdminArea,
): Promise<AdminArea> {
  const general = isGeneral(writer)
  if (audience.type === 'training') {
    requireArea(writer, 'training')
    return 'training'
  }
  const accounts = audience.type === 'users' ? await areasOfAccounts(db, audience.userIds) : new Set<MessageArea>()
  // A draft the general area corrects keeps its area while it still writes to those people: its author keeps it.
  if (general && kept && kept !== 'general' && admits(kept, audience, accounts)) return kept
  for (const area of MESSAGE_AREAS) {
    const has = writer.includes(area) || (general && area !== 'training')
    if (has && admits(area, audience, accounts)) return area
  }
  if (general) return 'general'
  throw outsideAreas('Puoi scrivere solo alle persone delle tue aree')
}

/** Messages the areas read: undefined for `general`. */
export function communicationsOfAreas(areas: Areas): SQL | undefined {
  if (isGeneral(areas)) return undefined
  return areas.length ? inArray(communications.area, [...areas]) : sql`false`
}

/**
 * A message the areas read (404 otherwise). With `writer`: a draft they may change, send or delete, only who wrote it
 * or the general area (403).
 */
export async function requireCommunicationOfAreas(
  db: DbOrTx,
  areas: Areas,
  id: string,
  writer?: string,
): Promise<{ area: AdminArea; sentBy: string | null }> {
  const [row] = await db
    .select({ area: communications.area, sentBy: communications.sentBy })
    .from(communications)
    .where(and(eq(communications.id, id), communicationsOfAreas(areas)))
    .limit(1)
  if (!row) throw new DomainError(404, 'Comunicazione non trovata')
  if (writer && !isGeneral(areas) && row.sentBy !== writer) {
    throw outsideAreas('Questa bozza la cambia, la invia o la elimina solo chi l’ha scritta')
  }
  return row
}

/** The area of a new template: the first among Famiglie, V-team and Formazione of who makes it, otherwise general. */
export function templateArea(areas: Areas): AdminArea {
  // The general area is saved alone: none of the others is found.
  return MESSAGE_AREAS.find(area => areas.includes(area)) ?? 'general'
}

/** A template the areas change or delete: of their area, or any for the general area (403 otherwise, 404 if gone). */
export async function requireTemplateOfAreas(db: DbOrTx, areas: Areas, id: string): Promise<void> {
  const [row] = await db
    .select({ area: messageTemplates.area })
    .from(messageTemplates)
    .where(eq(messageTemplates.id, id))
    .limit(1)
  if (!row) throw new DomainError(404, 'Modello non trovato')
  if (!isGeneral(areas) && !areas.includes(row.area)) {
    throw outsideAreas('Il modello è di un’altra area: puoi usarlo, non cambiarlo')
  }
}

// ─── Emails (R6) ───────────────────────────────────────────────────────────────────────────────────

/**
 * Emails of the log the areas read (`email_log` in the query): their areas and those to their own address, never one to
 * a contact of the Anagrafica without an account (the Anagrafica is the general area's: the others write to it, they
 * do not read it). Undefined for `general`.
 */
export function emailsOfAreas(
  areas: Areas,
  ownEmail: string,
  log: { area: AnyPgColumn; toEmail: AnyPgColumn; contactId: AnyPgColumn; toUserId: AnyPgColumn },
) {
  if (isGeneral(areas)) return undefined
  const seen = personAreasOf(areas)!
  const ofAreas = seen.length ? and(inArray(log.area, seen), not(onlyContact(log))) : undefined
  return or(ofAreas, eq(log.toEmail, ownEmail))
}

/** An email to a contact of the Anagrafica without an account. */
const onlyContact = (log: { contactId: AnyPgColumn; toUserId: AnyPgColumn }) =>
  and(isNotNull(log.contactId), isNull(log.toUserId))!

/**
 * The recipients the areas read one by one: all for the general area; for the others never a contact of the Anagrafica
 * without an account, which they write to but do not read (the Anagrafica is the general area's).
 */
export function shownRecipients<T extends { contactId: string | null; userId: string | null }>(
  areas: Areas,
  recipients: T[],
): T[] {
  return isGeneral(areas) ? recipients : recipients.filter(r => !(r.contactId && !r.userId))
}

/**
 * The area an email is logged in, when it leaves (R6): the one it carries (messages, families, who signs a release
 * without an account), otherwise the area of the account it goes to at this moment, otherwise of its contact.
 */
export function emailArea(message: {
  area?: AdminArea | null
  toUserId?: string | null
  contactId?: string | null
}): AdminArea | SQL<AdminArea> {
  if (message.area) return message.area
  if (message.toUserId) return sql<AdminArea>`coalesce(${accountArea(sql`${message.toUserId}::uuid`)}, 'general')`
  if (message.contactId) {
    return sql<AdminArea>`coalesce((select case kind when 'family' then 'family' when 'volunteer' then 'volunteer'
      else 'general' end from contacts where id = ${message.contactId}::uuid), 'general')`
  }
  return 'general'
}

// ─── Files (§7) ────────────────────────────────────────────────────────────────────────────────────

/**
 * Whether an admin opens a stored file (GET /api/files/:id): only the area decides, never who uploaded it. The general
 * area everything; the others the PDF of a resource they own or have people in and the signed copies of theirs,
 * the personal documents of their people (V-team never a health one), the CV of the v-team to V-team, the photos of
 * the lodgings, and to Formazione the identity document and the certificates of the people of its view. Any other
 * file only the general area.
 */
export async function adminOpensFile(
  db: DbOrTx,
  areas: Areas,
  file: { id: string; purpose: FilePurpose; ownerUserId: string | null },
): Promise<boolean> {
  if (isGeneral(areas)) return true
  switch (file.purpose) {
    case 'lodging_photo':
      return hasArea(areas, 'family', 'volunteer')
    case 'document': {
      const [row] = await db
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.fileId, file.id), documentsSeenBy(areas)))
        .limit(1)
      return Boolean(row)
    }
    case 'signed_copy': {
      const [row] = await db
        .select({ id: signatureRequests.id })
        .from(signatureRequests)
        .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
        .where(and(eq(signatureRequests.signedFileId, file.id), or(ownedDocuments(areas), requestsOfAreas(areas))))
        .limit(1)
      return Boolean(row)
    }
    case 'cv': {
      if (!file.ownerUserId || !areas.includes('volunteer')) return false
      return (await areaOfUser(db, file.ownerUserId)) === 'volunteer'
    }
    case 'personal_document': {
      const [row] = await db
        .select({
          category: personalDocuments.category,
          area: accountArea(personalDocuments.userId),
          health: sql<boolean>`(${healthDocument})`,
          role: users.role,
          status: staffProfiles.status,
        })
        .from(personalDocuments)
        .innerJoin(users, eq(users.id, personalDocuments.userId))
        .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
        .where(eq(personalDocuments.fileId, file.id))
        .limit(1)
      if (!row) return false
      if (row.area === 'family' && areas.includes('family')) return true
      if (row.area === 'volunteer' && areas.includes('volunteer') && !row.health) return true
      return (
        areas.includes('training') &&
        row.role === 'staff' &&
        inStaffArea(row.status) &&
        (TRAINING_DOCUMENTS as readonly string[]).includes(row.category) &&
        !row.health
      )
    }
    default:
      return false
  }
}

// ─── The last general admin (R12) ──────────────────────────────────────────────────────────────────

/** An active admin of the general area (`users` in the query): there must always be one (R12). */
export const activeGeneralAdmin = and(
  eq(users.role, 'admin'),
  eq(users.status, 'active'),
  sql`'general' = any(${users.adminAreas})`,
)!

/** Taken before counting the general admins: two changes at once never leave none (hashtext of a fixed name). */
export async function lockGeneralAdmins(db: DbOrTx): Promise<void> {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext('admin_areas_general'))`)
}

/**
 * 409 unless another active admin with the general area remains besides `userId`. Call it after lockGeneralAdmins,
 * in the transaction that takes the area away, disables or removes the account.
 */
export async function requireAnotherGeneral(db: DbOrTx, userId: string): Promise<void> {
  const [other] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(activeGeneralAdmin, ne(users.id, userId)))
    .limit(1)
  if (!other) {
    throw new DomainError(
      409,
      'Deve restare almeno un account attivo con l’area Generale: assegnala prima a un’altra persona',
    )
  }
}
