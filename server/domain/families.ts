// The families area (A3): the family's data and questionnaire, its members and their health details
// (special category data: entered only after the explicit consent, every change audited as
// `member.health_update` with the names of the fields, never their values), its personal documents,
// and the administration's list and record. Explicit imports only, so the database tests can load it.
import {
  and,
  asc,
  count,
  type AnyColumn,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import {
  hasHealthData,
  healthChangedFields,
  cardsWithin,
  COMPOSITION_GROUPS,
  compositionGroupOf,
  countCards,
  cardFilterQuestions,
  GUEST_AGE_FILTERS,
  MAX_MEMBERS_OF_A_KIND,
  MEMBERS_FILTER_MAX,
  NO_HEALTH,
  signerContactsSchema,
  type AdminFamilyListQuery,
  type FamilyComposition,
  type FamilyDataInput,
  type FamilyProfileInput,
  type MemberFileInput,
  type MemberInput,
  type FamilyDocumentInput,
} from '../../shared/schemas/families'
import { familyContext, memberContext } from '../../shared/content/forms'
import { cardName, joinMemberAnswers, splitMemberAnswers, withName } from '../../shared/content/member-form'
import type { FileDto } from '../../shared/types/api'
import {
  MEMBER_FORMS,
  byMemberForm,
  type FormAnswers,
  type FormContext,
  type FormDto,
  type FormQuestion,
  type MemberFormKey,
} from '../../shared/types/forms'
import type {
  AdminFamilyDetail,
  AdminFamilyHealth,
  FamilyHomeDto,
  FamilyListItem,
  FamilyListResponse,
  FamilyMemberDto,
  FamilyMembersResponse,
  FamilyProfileDto,
  FamilySessionRef,
  HealthConsentResult,
  MemberHealth,
  OwnFamilyMember,
  PersonalDocumentDto,
} from '../../shared/types/families'
import { GUEST_AGE, type ItalianRegion, type MemberRelationship } from '../../shared/utils/constants'
import { addDays, ageOn, todayIso, type IsoDay } from '../../shared/utils/dates'
import {
  asksGuardianship,
  canBeReferent,
  cardSigner,
  familyNameOf,
  fullName,
  guestAgeStatus,
  isCardToComplete,
  isYoungWithCondition,
  plural,
  surnameOf,
} from '../../shared/utils/format'
import {
  conditionMet,
  formQuestions,
  hiddenQuestionIds,
  isAnswered,
  questionIds,
  questionsToAnswer,
  retiredAnswers,
  visibleSections,
  type AnswerFilter,
} from '../../shared/utils/forms'
import { ACTIVE_STATUSES } from '../../shared/utils/slots'
import { campStay } from '../../shared/utils/stay'
import {
  campSessions,
  documents,
  families,
  familyMembers,
  feedbackResponses,
  files,
  personalDocuments,
  sessionFamilies,
  signatureRequests,
  users,
} from '../db/schema'
import { guestAgeEmail } from '../emails/families'
import type { EmailContext, EmailMessage } from '../emails/types'
import { writeAudit } from './audit'
import { giveWaitingTags, hasFamilyTag } from './family-tags'
import { SYSTEM } from './admin-areas'
import { notDeleted, type DbOrTx } from './db'
import { FEEDBACK_REMINDER_DAYS, ownResponse, questionnaireOpen } from './feedback'
import { answerFiles, checkFileAnswers, fileQuestion, linkFileAnswers, removeOwnDocument } from './form-files'
import { healthDocument } from './health-documents'
import {
  answerFilterOf,
  checkedAnswers,
  formView,
  getForm,
  getForms,
  getMemberForms,
  requireRevision,
} from './questionnaires'
import { setDocumentArchived } from './signatures'
import { deleteStoredFile, toFileDto } from './storage'
import { createError } from './errors'

type FamilyRow = typeof families.$inferSelect
type MemberRow = typeof familyMembers.$inferSelect

/** Who acts and from where, for the audit log. */
export interface Actor {
  userId: string
  ip?: string | null
}

/** Participations that hold the family in a session. */

function notFound(message: string) {
  return createError({ statusCode: 404, message })
}

/** The family, or 404. `lock` holds the row until the transaction ends, so its cards change one save at a time. */
async function requireFamilyRow(db: DbOrTx, familyId: string, lock = false): Promise<FamilyRow> {
  const query = db.select().from(families).where(eq(families.id, familyId)).limit(1)
  const [family] = lock ? await query.for('update') : await query
  if (!family) throw notFound('Famiglia non trovata')
  return family
}

const iso = (value: Date | null) => value?.toISOString() ?? null

// ─── Family data and questionnaire ─────────────────────────────────────────────────────────────────

/** The family's own fields, as both the family and the administration see them. */
export function familyFields(family: FamilyRow) {
  return {
    id: family.id,
    name: family.name,
    address: family.address,
    city: family.city,
    postalCode: family.postalCode,
    province: family.province,
    region: family.region,
    phone: family.phone,
    formAnswers: family.formAnswers,
    formStatus: family.formStatus,
    formSubmittedAt: iso(family.formSubmittedAt),
  }
}

/**
 * A card as the composition counts it (young people with a condition only with the consent), with its place,
 * its first name and whether the family has filled it in.
 */
type CardRow = Pick<MemberRow, 'id' | 'kind' | 'hasDisability' | 'position' | 'firstName'> & { filled: boolean }

/** The family's cards in order: only what the family data form needs of them, no health details. */
function cardRows(db: DbOrTx, familyId: string): Promise<CardRow[]> {
  return db
    .select({
      id: familyMembers.id,
      kind: familyMembers.kind,
      hasDisability: familyMembers.hasDisability,
      position: familyMembers.position,
      firstName: familyMembers.firstName,
      // Saved by the family: a card the form made (empty, or a name only) goes with the «-».
      filled: sql<boolean>`${familyMembers.filledAt} is not null`,
    })
    .from(familyMembers)
    .where(eq(familyMembers.familyId, familyId))
    .orderBy(familyMembers.position, familyMembers.id)
}

/** Where a new card goes: after the others. */
function nextPosition(rows: CardRow[]): number {
  return rows.reduce((next, row) => Math.max(next, row.position + 1), 0)
}

/** A group of the composition inside a sentence: "adulti", "ragazzi e ragazze senza patologie o disabilità". */
function groupName(key: keyof FamilyComposition): string {
  const { label } = COMPOSITION_GROUPS.find(group => group.key === key)!
  return label.charAt(0).toLowerCase() + label.slice(1)
}

/**
 * 409 when a card of `group` would make it larger than the family data form can hold: past that, no
 * composition would be both allowed and at least the cards there, and the form could not be saved.
 */
function assertRoomFor(cards: CardRow[], group: MemberFormKey) {
  if (countCards(cards)[group] >= MAX_MEMBERS_OF_A_KIND) {
    throw createError({
      statusCode: 409,
      message: `Al massimo ${MAX_MEMBERS_OF_A_KIND} schede di ${groupName(group)}`,
    })
  }
}

export function toFamilyProfile(family: FamilyRow, rows: CardRow[]): FamilyProfileDto {
  return {
    ...familyFields(family),
    cards: countCards(rows),
    filledCards: countCards(rows.filter(row => row.filled)),
    guests: rows
      .filter(isYoungWithCondition)
      .map(({ id, firstName, filled }) => ({ id, firstName: firstName ?? '', filled })),
    healthDataConsentAt: iso(family.healthDataConsentAt),
  }
}

/** GET /api/family/profile */
export async function familyProfile(db: DbOrTx, family: FamilyRow): Promise<FamilyProfileDto> {
  return toFamilyProfile(family, await cardRows(db, family.id))
}

/** Name, residence and phone as stored: empty values become null. */
function familyDataColumns(input: FamilyProfileInput) {
  return {
    name: familyNameOf(input.name),
    address: input.address || null,
    city: input.city || null,
    postalCode: input.postalCode || null,
    province: input.province || null,
    region: input.region || null,
    phone: input.phone || null,
  }
}

const FAMILY_DATA_FIELDS = ['name', 'address', 'city', 'postalCode', 'province', 'region', 'phone'] as const

/** The administration changes the family's data on its behalf; the names of the changed fields are audited. */
export async function updateFamilyDataByAdmin(
  db: DbOrTx,
  input: { familyId: string; data: FamilyProfileInput; actor: Actor },
): Promise<FamilyRow> {
  const before = await requireFamilyRow(db, input.familyId)
  const [after] = await db
    .update(families)
    .set(familyDataColumns(input.data))
    .where(eq(families.id, before.id))
    .returning()
  const fields = FAMILY_DATA_FIELDS.filter(field => before[field] !== after![field])
  if (fields.length) {
    await writeAudit(db, {
      actorUserId: input.actor.userId,
      action: 'family.update_by_admin',
      entityType: 'family',
      entityId: input.familyId,
      data: { fields },
      ip: input.actor.ip,
    })
  }
  return after!
}

/**
 * The answers to a form as they are stored: those to the questions shown for them, checked (400 with the first
 * wrong one, or with the required ones missing), and the stored ones to the questions taken out of the form.
 */
function answersToStore(
  form: FormDto,
  input: { answers: FormAnswers; stored: FormAnswers; context: FormContext; text?: (value: string) => string },
): FormAnswers {
  const { sections, retired } = form.content
  const questions = formQuestions(visibleSections(sections, input.answers, input.context))
  return {
    ...retiredAnswers(input.stored, retired),
    ...checkedAnswers(input.answers, questions, input.text),
  }
}

/** The questions a form does not ask for these answers and what the app knows: their conditions say no. */
function hiddenQuestions(form: FormDto, answers: FormAnswers, context: FormContext): string[] {
  const { sections } = form.content
  return hiddenQuestionIds(sections, visibleSections(sections, answers, context))
}

/** How many required questions are still without an answer, for stored answers and what the app knows. */
function toAnswer(form: FormDto, answers: FormAnswers, context: FormContext): number {
  return questionsToAnswer(answers, form.content.sections, context)
}

/**
 * Confirms the family data (docs/spec.md, 3.8): residence, composition, answers. Every save needs the
 * whole form; the first one marks the data confirmed. Then the family gets one card per person
 * declared: cards already there count (the account holder is the first adult), missing ones are
 * created empty, and empty ones beyond the composition are removed (the «-» of the form). A composition
 * below the cards filled in is refused: a person with data leaves by removing their card. Declaring a
 * young person with a condition is health data: it needs the consent, which the form gives
 * (`healthConsent`) when the family has not given it yet. Afterwards the cards are exactly the
 * composition, returned as `cards`.
 */
export async function saveFamilyData(
  db: DbOrTx,
  input: { familyId: string; data: FamilyDataInput; actor: Actor },
): Promise<{ family: FamilyRow; cards: CardRow[]; cardsCreated: number; cardsRemoved: number }> {
  // The form first, then the family: the administration's save takes them in the same order.
  const form = await getForm(db, 'family', 'share')
  requireRevision(form, input.data.formRevision)
  // Locked: two saves at once (two tabs, a retry) would both count the same cards and both add the missing ones.
  const family = await requireFamilyRow(db, input.familyId, true)
  const formAnswers = answersToStore(form, {
    answers: input.data.answers,
    stored: family.formAnswers,
    context: familyContext(input.data),
  })

  const { composition } = input.data
  const rows = await cardRows(db, family.id)
  const filled = countCards(rows.filter(row => row.filled))
  for (const { key } of COMPOSITION_GROUPS) {
    if (composition[key] < filled[key]) {
      throw createError({
        statusCode: 409,
        message: `Hai già ${plural(filled[key], 'scheda compilata', 'schede compilate')} di ${groupName(key)}: per indicarne di meno, rimuovi una scheda nella pagina Componenti`,
      })
    }
  }
  // Checked before anything is written: the consent comes with the save, once the rest is right.
  const needsConsent = composition.youngWithCondition > 0 && !family.healthDataConsentAt
  if (needsConsent && !input.data.healthConsent) {
    throw createError({
      statusCode: 400,
      message: 'Per indicare ragazzi o ragazze con patologie o disabilità serve il tuo consenso ai dati sulla salute',
      data: { missing: ['healthConsent'] },
    })
  }
  const kept = COMPOSITION_GROUPS.flatMap(({ key }) =>
    cardsWithin(
      rows.filter(row => compositionGroupOf(row) === key),
      composition[key],
    ),
  )
  const removed = rows.filter(card => !kept.includes(card))
  // Every young person with a condition has a name, one per field of the form: on their card, or added now.
  const corrected = new Map(input.data.guests.map(guest => [guest.id, guest.firstName]))
  const guests = kept.filter(isYoungWithCondition)
  const added = input.data.guests.filter(guest => !guest.id)
  const missing = composition.youngWithCondition - guests.length
  // The page has names of cards that are no longer there, or adds someone whose card is already there.
  const known = new Set(rows.filter(isYoungWithCondition).map(card => card.id))
  if (added.length > missing || input.data.guests.some(({ id }) => id && !known.has(id))) {
    throw createError({
      statusCode: 409,
      message:
        'Nel frattempo i ragazzi e le ragazze della tua famiglia sono cambiati: ricontrolla numero e nomi e salva di nuovo.',
      data: { reason: 'guests_changed' },
    })
  }
  const unnamed = guests.some(card => !card.firstName && !corrected.has(card.id))
  if (unnamed || added.length < missing) {
    throw createError({
      statusCode: 400,
      message: 'Scrivi il nome di ogni ragazzo o ragazza con patologie o disabilità',
      // Of a page that asks them all: a card it knew went away.
      data: { reason: 'guests_changed', missing: ['guests'] },
    })
  }
  if (needsConsent) await setHealthConsent(db, { familyId: family.id, given: true, actor: input.actor })

  const firstTime = family.formStatus !== 'submitted'
  const [row] = await db
    .update(families)
    .set({
      ...familyDataColumns(input.data),
      formAnswers,
      formStatus: 'submitted',
      formSubmittedAt: family.formSubmittedAt ?? new Date(),
    })
    .where(eq(families.id, family.id))
    .returning()

  if (removed.length) {
    await archiveReleasesOf(
      db,
      removed.map(card => card.id),
      input.actor,
    )
    await db.delete(familyMembers).where(
      inArray(
        familyMembers.id,
        removed.map(card => card.id),
      ),
    )
  }
  for (const card of removed) {
    const fields = card.hasDisability ? ['hasDisability'] : []
    await auditHealth(db, input.actor, { id: card.id, familyId: family.id }, fields, 'member_removed')
  }
  for (const { id } of guests) {
    const firstName = corrected.get(id)
    if (!firstName) continue
    // A card with no name at all takes the family's surname too, as the new ones do.
    const lastName = sql`coalesce(${familyMembers.lastName}, ${surnameOf(row!.name)})`
    await db.update(familyMembers).set({ firstName, lastName }).where(eq(familyMembers.id, id))
  }
  const created = await createCards(db, family.id, composition, countCards(kept), nextPosition(rows), {
    firstNames: added.map(guest => guest.firstName),
    lastName: surnameOf(row!.name),
  })
  for (const card of created) {
    if (card.hasDisability) await auditHealth(db, input.actor, card, ['hasDisability'])
  }
  if (firstTime) {
    await writeAudit(db, {
      actorUserId: input.actor.userId,
      action: 'family.form_submit',
      entityType: 'family',
      entityId: family.id,
      data: { cardsCreated: created.length },
      ip: input.actor.ip,
    })
  }
  return {
    family: row!,
    cards: await cardRows(db, family.id),
    cardsCreated: created.length,
    cardsRemoved: removed.length,
  }
}

/**
 * The cards that bring the family from `cards` up to `composition`, from `position` on: empty, but for the
 * young people with a condition, born with the names the form asked (`guests`) and the family's surname.
 */
async function createCards(
  db: DbOrTx,
  familyId: string,
  composition: FamilyComposition,
  cards: FamilyComposition,
  position: number,
  guests: { firstNames: string[]; lastName: string },
): Promise<MemberRow[]> {
  const values = COMPOSITION_GROUPS.flatMap(group =>
    Array.from({ length: composition[group.key] - cards[group.key] }, (_, i) => ({
      familyId,
      kind: group.kind,
      hasDisability: group.hasDisability,
      position: position++,
      filledAt: null,
      ...(group.key === 'youngWithCondition' && { firstName: guests.firstNames[i], lastName: guests.lastName }),
    })),
  )
  return values.length ? db.insert(familyMembers).values(values).returning() : []
}

// ─── Members ───────────────────────────────────────────────────────────────────────────────────────

function toMember(row: MemberRow): FamilyMemberDto {
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    birthDate: row.birthDate,
    gender: row.gender,
    relationship: row.relationship,
    kind: row.kind,
    isReferent: row.isReferent,
    isHolder: row.userId !== null,
    birthPlace: row.birthPlace,
    fiscalCode: row.fiscalCode,
    email: row.email,
    phone: row.phone,
    underGuardianship: row.underGuardianship,
    filledAt: iso(row.filledAt),
  }
}

function healthOf(row: Pick<MemberRow, 'hasDisability' | 'disability' | 'usefulInfo' | 'formAnswers'>): MemberHealth {
  return {
    hasDisability: row.hasDisability,
    disability: row.disability ?? null,
    info: row.usefulInfo ?? null,
    answers: row.formAnswers,
  }
}

/** The columns of the health data, the other way round: what an insert, an update or a withdrawal writes. */
function healthColumns(health: MemberHealth) {
  return {
    hasDisability: health.hasDisability,
    disability: health.disability,
    usefulInfo: health.info,
    formAnswers: health.answers,
  }
}

/** The health data a card asks to save, before the form of the card has checked it: anything in it? */
function declaresHealth(health: MemberInput['health']): boolean {
  return !!health && (health.hasDisability || Object.values(joinMemberAnswers(health)).some(isAnswered))
}

/** The form of a card being saved, that of its group: 409 when it changed since the family loaded it. */
async function cardForm(db: DbOrTx, group: MemberFormKey, revision: number | undefined): Promise<FormDto> {
  const form = await getForm(db, group, 'share')
  requireRevision(form, revision)
  return form
}

/**
 * What a save of a card says, with whether the person is a referent: the card's as stored, never the family's to say
 * (a new card is not one).
 */
type CardSave = MemberInput & { isReferent?: boolean }

/**
 * The health data of a card as it is stored, checked against its form: only the answers to the
 * questions it shows for this person. The details of the condition go with it.
 */
function checkedHealth(form: FormDto, member: CardSave, before: MemberHealth): MemberHealth {
  const hasDisability = Boolean(member.health?.hasDisability)
  const answers = answersToStore(form, {
    answers: joinMemberAnswers(member.health ?? {}),
    stored: joinMemberAnswers(before),
    context: memberContext(member),
    text: value => withName(value, member.firstName),
  })
  const { disability, ...columns } = splitMemberAnswers(answers)
  return { hasDisability, disability: hasDisability ? disability : null, ...columns }
}

/**
 * The health data a save of a card leaves: checked under the consent, refused without it when it declares any, as it
 * was when the save carries none.
 */
function healthToStore(
  form: FormDto,
  family: Pick<FamilyRow, 'healthDataConsentAt'>,
  member: CardSave,
  before: MemberHealth,
): MemberHealth {
  if (!member.health) return before
  if (family.healthDataConsentAt) return checkedHealth(form, member, before)
  if (declaresHealth(member.health)) throw consentRequired()
  return before
}

/**
 * The files of the answers of a card being saved, checked (form-files.ts): the family's own, uploaded for their
 * questions, for this card or before it was there (`memberId` null: a card being added). Returns those for the card to
 * take once saved (linkFileAnswers).
 */
function checkCardFiles(
  db: DbOrTx,
  input: { family: FamilyRow; form: FormDto; member: MemberInput; health: MemberHealth; memberId: string | null },
): Promise<string[]> {
  if (!input.member.health) return Promise.resolve([])
  return checkFileAnswers(db, {
    userId: input.family.userId,
    memberId: input.memberId,
    answers: input.health.answers,
    questions: formQuestions(input.form.content.sections),
    text: value => withName(value, input.member.firstName),
  })
}

function listMemberRows(db: DbOrTx, familyId: string): Promise<MemberRow[]> {
  return db
    .select()
    .from(familyMembers)
    .where(eq(familyMembers.familyId, familyId))
    .orderBy(asc(familyMembers.position), asc(familyMembers.createdAt))
}

/** A member of this family, or 404 (a member of another family is never found). */
export async function requireFamilyMember(db: DbOrTx, familyId: string, memberId: string): Promise<MemberRow> {
  const [row] = await db
    .select()
    .from(familyMembers)
    .where(and(eq(familyMembers.id, memberId), eq(familyMembers.familyId, familyId)))
    .limit(1)
  if (!row) throw notFound('Componente non trovato')
  return row
}

/** The health documents the family uploaded (health-documents.ts): health data, like the members' details. */
function healthDocumentsOf(userId: string): SQL | undefined {
  return and(eq(personalDocuments.userId, userId), healthDocument)
}

/** The family's own members; health details only while the consent is given. */
export async function ownFamilyMembers(db: DbOrTx, familyId: string): Promise<FamilyMembersResponse> {
  const family = await requireFamilyRow(db, familyId)
  const consent = Boolean(family.healthDataConsentAt)
  const [forms, rows, [uploaded], ids] = await Promise.all([
    getMemberForms(db),
    listMemberRows(db, familyId),
    db.select({ total: count() }).from(personalDocuments).where(healthDocumentsOf(family.userId)),
    db
      .selectDistinct({ memberId: personalDocuments.familyMemberId })
      .from(personalDocuments)
      .where(and(eq(personalDocuments.userId, family.userId), eq(personalDocuments.category, 'id_document'))),
  ])
  const withId = new Set(ids.map(row => row.memberId))
  const files = consent
    ? await answerFiles(
        db,
        family.userId,
        rows.map(row => row.formAnswers),
      )
    : {}
  return {
    formStatus: family.formStatus,
    healthDataConsentAt: iso(family.healthDataConsentAt),
    healthDocuments: uploaded?.total ?? 0,
    files,
    members: rows.map(row => ({
      ...ownMember(row, consent),
      toComplete: isCardToComplete(row),
      questionsToAnswer: cardQuestions(forms[compositionGroupOf(row)], row, consent),
      hasIdDocument: withId.has(row.id),
    })),
    forms: byMemberForm(key => formView(forms[key])),
  }
}

/**
 * The required questions a card already filled in still has to answer: the gender, asked later than the others, and
 * (with the consent) those of the form of the card, after it changed.
 */
function cardQuestions(form: FormDto, row: MemberRow, consent: boolean): number {
  if (isCardToComplete(row)) return 0
  const asked = consent ? toAnswer(form, joinMemberAnswers(healthOf(row)), memberContext(row)) : 0
  return asked + (row.gender ? 0 : 1)
}

function consentRequired() {
  return createError({
    statusCode: 403,
    message: 'Per indicare i dati sulla salute serve prima il tuo consenso: lo trovi nella pagina Componenti',
  })
}

async function auditHealth(
  db: DbOrTx,
  actor: Actor,
  member: { id: string; familyId: string },
  fields: string[],
  reason?: 'member_removed' | 'consent_withdrawn',
) {
  if (!fields.length) return
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: 'member.health_update',
    entityType: 'family_member',
    entityId: member.id,
    data: { familyId: member.familyId, fields, ...(reason ? { reason } : {}) },
    ip: actor.ip,
  })
}

/** The health audit of a member deleted with its details. */
function auditMemberRemoved(db: DbOrTx, actor: Actor, row: MemberRow) {
  return auditHealth(db, actor, row, healthChangedFields(healthOf(row), NO_HEALTH), 'member_removed')
}

/**
 * Deletes the family of an account (it moves to the administration, or it is erased) with what the family holds:
 * members, with their health audit, participations, questionnaires, its documents (cascade). Its id, or null without
 * a family.
 */
export async function deleteFamilyOf(db: DbOrTx, userId: string, actor: Actor): Promise<string | null> {
  const [family] = await db.select({ id: families.id }).from(families).where(eq(families.userId, userId)).limit(1)
  if (!family) return null
  for (const row of await listMemberRows(db, family.id)) await auditMemberRemoved(db, actor, row)
  await db.delete(families).where(eq(families.id, family.id))
  return family.id
}

/** Whether a member of the family other than `memberId` is a referent. */
async function hasAnotherReferent(db: DbOrTx, familyId: string, memberId: string): Promise<boolean> {
  const [other] = await db
    .select({ id: familyMembers.id })
    .from(familyMembers)
    .where(
      and(eq(familyMembers.familyId, familyId), eq(familyMembers.isReferent, true), ne(familyMembers.id, memberId)),
    )
    .limit(1)
  return Boolean(other)
}

/** Records who made a member a referent of the family, or took it away. */
function auditReferent(db: DbOrTx, actor: Actor, member: { id: string; familyId: string }, isReferent: boolean) {
  return writeAudit(db, {
    actorUserId: actor.userId,
    action: 'member.referent',
    entityType: 'family_member',
    entityId: member.id,
    data: { familyId: member.familyId, isReferent },
    ip: actor.ip,
  })
}

/**
 * Makes a member a referent of the family, or no longer one: the administration, from the family's record, audited.
 * The family never says it (docs/spec.md, 3.8). A referent is an adult whose card the family filled in, and a family
 * always keeps one (409).
 */
export async function setMemberReferent(
  db: DbOrTx,
  input: { familyId: string; memberId: string; isReferent: boolean; actor: Actor },
): Promise<FamilyMemberDto> {
  // Two changes at once never leave the family without a referent.
  await requireFamilyRow(db, input.familyId, true)
  const row = await requireFamilyMember(db, input.familyId, input.memberId)
  if (row.isReferent === input.isReferent) return toMember(row)
  if (input.isReferent && !canBeReferent(row)) {
    throw createError({
      statusCode: 409,
      message: 'Referente può essere solo un adulto della famiglia, con la scheda compilata',
    })
  }
  if (!input.isReferent && !(await hasAnotherReferent(db, input.familyId, row.id))) {
    throw createError({
      statusCode: 409,
      message: 'Serve almeno una persona di riferimento: rendi prima referente un altro componente',
    })
  }
  const [updated] = await db
    .update(familyMembers)
    .set({ isReferent: input.isReferent })
    .where(eq(familyMembers.id, row.id))
    .returning()
  await auditReferent(db, input.actor, row, input.isReferent)
  return toMember(updated!)
}

/**
 * What every family is born with (registration, invitation, accepting one): the card of the account holder, the first
 * adult and a referent who signs their own release (one per family, `family_members.userId`), and the tags waiting
 * for the account's email.
 */
export async function setUpNewFamily(
  db: DbOrTx,
  familyId: string,
  user: { id: string; email: string; firstName: string; lastName: string },
  birthDate: string | null = null,
): Promise<void> {
  await giveWaitingTags(db, familyId, user.email)
  await db.insert(familyMembers).values({
    familyId,
    firstName: user.firstName,
    lastName: user.lastName,
    birthDate,
    relationship: 'parent',
    isReferent: true,
    userId: user.id,
  })
}

/**
 * What the release needs of a card: everyone's birthplace and codice fiscale; email and phone only of who signs their
 * own without an account, the guardianship only of an adult young person with a condition (asked from 18).
 */
function signerColumns(member: MemberInput, holder: boolean, hasDisability: boolean) {
  const card = { holder, birthDate: member.birthDate, hasDisability }
  const underGuardianship = member.underGuardianship && asksGuardianship(card)
  const alone = cardSigner({ ...card, underGuardianship }) === 'self'
  const contacts = alone ? signerContactsSchema.safeParse(member) : null
  if (contacts && !contacts.success) {
    throw createError({
      statusCode: 400,
      message: 'Scrivi un’email e un telefono validi: questa persona firma da sé la sua liberatoria',
    })
  }
  return {
    birthPlace: member.birthPlace,
    fiscalCode: member.fiscalCode,
    email: contacts?.data.email ?? null,
    phone: contacts?.data.phone ?? null,
    underGuardianship,
  }
}

/** The relationship stored: none for the young person with a condition, required for everyone else. */
function relationshipOf(member: MemberInput, hasDisability: boolean): MemberRelationship | null {
  if (isYoungWithCondition({ kind: member.kind, hasDisability })) return null
  if (!member.relationship) throw createError({ statusCode: 400, message: 'Scegli il legame di parentela' })
  return member.relationship
}

function ownMember(row: MemberRow, consent: boolean): OwnFamilyMember {
  return { ...toMember(row), health: consent ? healthOf(row) : null }
}

export async function addFamilyMember(
  db: DbOrTx,
  input: { familyId: string; member: MemberInput; actor: Actor },
): Promise<OwnFamilyMember> {
  const group = compositionGroupOf({
    kind: input.member.kind,
    hasDisability: Boolean(input.member.health?.hasDisability),
  })
  const form = await cardForm(db, group, input.member.formRevision)
  const family = await requireFamilyRow(db, input.familyId, true)
  // The cards come from the family data: until it is confirmed, the account holder's is the only one.
  if (family.formStatus !== 'submitted') {
    throw createError({
      statusCode: 409,
      message: 'Prima conferma i dati della famiglia: creiamo noi una scheda per ogni persona',
    })
  }
  const health = healthToStore(form, family, input.member, NO_HEALTH)
  const loose = await checkCardFiles(db, { family, form, member: input.member, health, memberId: null })
  const rows = await cardRows(db, family.id)
  assertRoomFor(rows, group)
  const [row] = await db
    .insert(familyMembers)
    .values({
      familyId: family.id,
      firstName: input.member.firstName,
      lastName: input.member.lastName,
      birthDate: input.member.birthDate,
      gender: input.member.gender,
      relationship: relationshipOf(input.member, health.hasDisability),
      kind: input.member.kind,
      ...signerColumns(input.member, false, health.hasDisability),
      ...healthColumns(health),
      position: nextPosition(rows),
    })
    .returning()
  await linkFileAnswers(db, row!.id, loose)
  await auditHealth(db, input.actor, row!, healthChangedFields(NO_HEALTH, health))
  return ownMember(row!, Boolean(family.healthDataConsentAt))
}

/**
 * Replaces the member's data; the health details change only when `health` is given. Who the card is about (adult,
 * young person with or without a condition) stays what it was when the card was made (409), and so does whether the
 * person is a referent.
 */
export async function updateFamilyMember(
  db: DbOrTx,
  input: { familyId: string; memberId: string; member: MemberInput; actor: Actor },
): Promise<OwnFamilyMember> {
  const family = await requireFamilyRow(db, input.familyId)
  const row = await requireFamilyMember(db, family.id, input.memberId)
  const group = compositionGroupOf(row)
  const hasDisability = input.member.health?.hasDisability ?? row.hasDisability
  if (compositionGroupOf({ kind: input.member.kind, hasDisability }) !== group) {
    throw createError({
      statusCode: 409,
      message:
        'Il tipo di scheda non si può cambiare: se è sbagliato, rimuovi la scheda e aggiungi di nuovo la persona',
    })
  }
  const form = await cardForm(db, group, input.member.formRevision)
  const before = healthOf(row)
  const after = healthToStore(form, family, { ...input.member, isReferent: row.isReferent }, before)
  const loose = await checkCardFiles(db, { family, form, member: input.member, health: after, memberId: row.id })
  const [updated] = await db
    .update(familyMembers)
    .set({
      firstName: input.member.firstName,
      lastName: input.member.lastName,
      birthDate: input.member.birthDate,
      gender: input.member.gender,
      relationship: relationshipOf(input.member, after.hasDisability),
      ...signerColumns(input.member, row.userId !== null, after.hasDisability),
      filledAt: row.filledAt ?? new Date(),
      ...healthColumns(after),
    })
    .where(eq(familyMembers.id, row.id))
    .returning()
  await linkFileAnswers(db, row.id, loose)
  await auditHealth(db, input.actor, row, healthChangedFields(before, after))
  return ownMember(updated!, Boolean(family.healthDataConsentAt))
}

export async function removeFamilyMember(
  db: DbOrTx,
  input: { familyId: string; memberId: string; actor: Actor },
): Promise<void> {
  // Locked as setMemberReferent does: a removal and a change of referents never leave the family without one.
  await requireFamilyRow(db, input.familyId, true)
  const row = await requireFamilyMember(db, input.familyId, input.memberId)
  if (row.userId) {
    throw createError({
      statusCode: 409,
      message: 'È la scheda di chi ha l’account della famiglia: puoi modificarla, non rimuoverla',
    })
  }
  // The only referent going, the account holder is the referent again: the family never names one itself.
  if (row.isReferent && !(await hasAnotherReferent(db, input.familyId, row.id))) {
    const [holder] = await db
      .update(familyMembers)
      .set({ isReferent: true })
      .where(and(eq(familyMembers.familyId, input.familyId), isNotNull(familyMembers.userId)))
      .returning({ id: familyMembers.id, familyId: familyMembers.familyId })
    if (!holder) {
      throw createError({
        statusCode: 409,
        message: 'È l’unica persona di riferimento della famiglia: scrivici e indichiamo chi la sostituisce',
      })
    }
    await auditReferent(db, input.actor, holder, true)
  }
  await archiveReleasesOf(db, [row.id], input.actor)
  await db.delete(familyMembers).where(eq(familyMembers.id, row.id))
  await auditMemberRemoved(db, input.actor, row)
}

/**
 * The releases in force of cards that go (server/domain/releases.ts): archived first, their pending signature
 * cancelled. The documents stay, with the signatures already given, no longer tied to a card: also that of who signed
 * their own without an account, whose request loses the card (`memberId`) and keeps the typed name, IP and digest.
 */
async function archiveReleasesOf(db: DbOrTx, memberIds: string[], actor: Actor): Promise<void> {
  const releases = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(inArray(documents.memberId, memberIds), isNull(documents.archivedAt)))
  for (const release of releases) {
    await setDocumentArchived(db, { documentId: release.id, archived: true, areas: SYSTEM, actor })
  }
}

/**
 * Gives or withdraws the consent to the processing of health data (GDPR art. 9). Withdrawing deletes
 * the health details of every member and the certificates and diagnoses uploaded, so nothing stays
 * behind: their records go now, their bytes after the commit (`storageKeys`, removeStoredBytes).
 */
export async function setHealthConsent(
  db: DbOrTx,
  input: { familyId: string; given: boolean; actor: Actor },
): Promise<HealthConsentResult & { storageKeys: string[] }> {
  const family = await requireFamilyRow(db, input.familyId)
  if (input.given) {
    if (family.healthDataConsentAt) {
      return { healthDataConsentAt: iso(family.healthDataConsentAt), cleared: 0, documentsRemoved: 0, storageKeys: [] }
    }
    const now = new Date()
    await db.update(families).set({ healthDataConsentAt: now }).where(eq(families.id, family.id))
    await writeAudit(db, {
      actorUserId: input.actor.userId,
      action: 'family.health_consent',
      entityType: 'family',
      entityId: family.id,
      data: { given: true },
      ip: input.actor.ip,
    })
    return { healthDataConsentAt: now.toISOString(), cleared: 0, documentsRemoved: 0, storageKeys: [] }
  }

  const withHealth = (await listMemberRows(db, family.id)).filter(row => hasHealthData(healthOf(row)))
  if (withHealth.length) {
    await db
      .update(familyMembers)
      // The guardianship is asked only of a young person with a condition: it goes with the condition.
      .set({ ...healthColumns(NO_HEALTH), underGuardianship: false })
      .where(
        inArray(
          familyMembers.id,
          withHealth.map(row => row.id),
        ),
      )
    for (const row of withHealth) {
      await auditHealth(db, input.actor, row, healthChangedFields(healthOf(row), NO_HEALTH), 'consent_withdrawn')
    }
  }
  // Deleting the file record deletes the personal document with it (cascade).
  const removed = await db
    .delete(files)
    .where(
      inArray(
        files.id,
        db.select({ id: personalDocuments.fileId }).from(personalDocuments).where(healthDocumentsOf(family.userId)),
      ),
    )
    .returning({ storageKey: files.storageKey })
  if (family.healthDataConsentAt || removed.length) {
    await db.update(families).set({ healthDataConsentAt: null }).where(eq(families.id, family.id))
    await writeAudit(db, {
      actorUserId: input.actor.userId,
      action: 'family.health_consent',
      entityType: 'family',
      entityId: family.id,
      data: { given: false, cleared: withHealth.length, documentsRemoved: removed.length },
      ip: input.actor.ip,
    })
  }
  return {
    healthDataConsentAt: null,
    cleared: withHealth.length,
    documentsRemoved: removed.length,
    storageKeys: removed.map(row => row.storageKey),
  }
}

// ─── Personal documents ────────────────────────────────────────────────────────────────────────────

/** The personal documents of one account, newest first. */
export async function listPersonalDocuments(db: DbOrTx, userId: string): Promise<PersonalDocumentDto[]> {
  const rows = await db
    .select({
      id: personalDocuments.id,
      category: personalDocuments.category,
      title: personalDocuments.title,
      createdAt: personalDocuments.createdAt,
      file: {
        id: files.id,
        originalName: files.originalName,
        mimeType: files.mimeType,
        sizeBytes: files.sizeBytes,
        createdAt: files.createdAt,
      },
      memberId: familyMembers.id,
      memberFirstName: familyMembers.firstName,
      memberLastName: familyMembers.lastName,
    })
    .from(personalDocuments)
    .innerJoin(files, eq(files.id, personalDocuments.fileId))
    .leftJoin(familyMembers, eq(familyMembers.id, personalDocuments.familyMemberId))
    .where(eq(personalDocuments.userId, userId))
    .orderBy(desc(personalDocuments.createdAt))
  return rows.map(row => ({
    id: row.id,
    category: row.category,
    title: row.title,
    member:
      row.memberId && row.memberFirstName !== null && row.memberLastName !== null
        ? { id: row.memberId, firstName: row.memberFirstName, lastName: row.memberLastName }
        : null,
    file: toFileDto(row.file),
    createdAt: row.createdAt.toISOString(),
  }))
}

/**
 * The member an identity document is about: one of the family's own with the card filled in (it has the name the
 * title needs), else 404 or 400. Checked before the file is stored, and again when it is recorded.
 */
export async function requireDocumentMember(db: DbOrTx, familyId: string, memberId: string) {
  const member = await requireFamilyMember(db, familyId, memberId)
  if (member.filledAt === null) {
    throw createError({ statusCode: 400, message: 'Prima compila la scheda di questa persona in Componenti' })
  }
  return member
}

/** Records an uploaded file as the identity document of a member: «Carta d’identità di Anna Rossi». */
export async function addPersonalDocument(
  db: DbOrTx,
  input: { familyId: string; userId: string; document: FamilyDocumentInput; fileId: string; uploadedBy: string },
): Promise<{ id: string }> {
  const member = await requireDocumentMember(db, input.familyId, input.document.familyMemberId)
  const [row] = await db
    .insert(personalDocuments)
    .values({
      userId: input.userId,
      familyMemberId: member.id,
      category: 'id_document',
      title: `${input.document.kind} di ${fullName(member)}`,
      fileId: input.fileId,
      uploadedBy: input.uploadedBy,
    })
    .returning({ id: personalDocuments.id })
  return row!
}

/**
 * Deletes a personal document of the account with its file record, and returns the storage key of the file, whose bytes
 * go after the commit. 404 otherwise; 409 while it is the answer of a question of a card, where it changes (form-files.ts).
 */
export function removePersonalDocument(db: DbOrTx, input: { userId: string; documentId: string }): Promise<string[]> {
  return removeOwnDocument(db, input, async document => {
    const [member] = document.memberId
      ? await db.select().from(familyMembers).where(eq(familyMembers.id, document.memberId))
      : []
    if (!member) return null
    const name = cardName(member.firstName)
    return {
      answers: member.formAnswers,
      form: await getForm(db, compositionGroupOf(member)),
      refusal: label =>
        `È il file della domanda «${withName(label, name)}» nella scheda di ${name}: per cambiarlo o toglierlo apri la scheda dalla pagina Componenti.`,
    }
  })
}

/**
 * What a file chosen for a question of a card becomes, checked before the file is stored: a file question of the form
 * of the card, the consent given (the cards are health data), the card the family's own when it is already there. Its title is the question, with the first name for {nome}. The form is the
 * one the family is filling in, which a card can change before it is saved: the save checks the answers against the
 * form of the card (checkFileAnswers).
 */
export async function memberFileQuestion(
  db: DbOrTx,
  familyId: string,
  input: MemberFileInput,
): Promise<{ question: FormQuestion; title: string; memberId: string | null }> {
  const family = await requireFamilyRow(db, familyId)
  if (!family.healthDataConsentAt) throw consentRequired()
  const [member, form] = await Promise.all([
    input.memberId ? requireFamilyMember(db, family.id, input.memberId) : null,
    getForm(db, input.form),
  ])
  const question = fileQuestion(form, input.question)
  const title = withName(question.label, input.name || member?.firstName)
  return { question, title, memberId: member?.id ?? null }
}

// ─── Family home ───────────────────────────────────────────────────────────────────────────────────

const sessionRefColumns = {
  id: campSessions.id,
  title: campSessions.title,
  startDate: campSessions.startDate,
  endDate: campSessions.endDate,
  location: campSessions.location,
  sessionStatus: campSessions.status,
  kind: sessionFamilies.kind,
  status: sessionFamilies.status,
}

/** What the card rules read (isCardToComplete, guestAgeStatus) and the release lists: no health details. */
const CARD_CHECK_COLUMNS = {
  id: familyMembers.id,
  filledAt: familyMembers.filledAt,
  firstName: familyMembers.firstName,
  lastName: familyMembers.lastName,
  kind: familyMembers.kind,
  birthDate: familyMembers.birthDate,
  relationship: familyMembers.relationship,
  hasDisability: familyMembers.hasDisability,
  userId: familyMembers.userId,
  birthPlace: familyMembers.birthPlace,
  fiscalCode: familyMembers.fiscalCode,
  email: familyMembers.email,
  phone: familyMembers.phone,
  underGuardianship: familyMembers.underGuardianship,
}

/** The cards of a family as CARD_CHECK_COLUMNS, in order. */
export function cardChecks(db: DbOrTx, familyId: string) {
  return db
    .select(CARD_CHECK_COLUMNS)
    .from(familyMembers)
    .where(eq(familyMembers.familyId, familyId))
    .orderBy(familyMembers.position)
}

/** cardChecks of several families in one query, by family. */
export async function cardChecksByFamily(db: DbOrTx, familyIds: string[]) {
  const rows = await db
    .select({ familyId: familyMembers.familyId, ...CARD_CHECK_COLUMNS })
    .from(familyMembers)
    .where(inArray(familyMembers.familyId, familyIds))
    .orderBy(familyMembers.position)
  return Map.groupBy(rows, row => row.familyId)
}

/**
 * After a card is saved or removed: the email about the camp's ages, once, when every card is complete and
 * no young person with a condition fits them (guestAgeStatus). The handler delivers it after the commit.
 */
export async function guestAgeNotice(
  db: DbOrTx,
  input: { familyId: string; ctx: EmailContext; today?: IsoDay },
): Promise<EmailMessage[]> {
  const cards = await cardChecks(db, input.familyId)
  if (cards.some(isCardToComplete) || guestAgeStatus(cards, input.today) !== 'out') return []
  // Marked only if not yet: two saves at once send one email.
  const [marked] = await db
    .update(families)
    .set({ ageNoticeAt: new Date() })
    .where(and(eq(families.id, input.familyId), isNull(families.ageNoticeAt)))
    .returning({ userId: families.userId })
  if (!marked) return []
  const [account] = await db
    .select({ id: users.id, email: users.email, firstName: users.firstName })
    .from(users)
    .where(eq(users.id, marked.userId))
  return [guestAgeEmail(input.ctx, { to: account!.email, toUserId: account!.id, firstName: account!.firstName })]
}

/** What the family home needs: the greeting, the checklist, the next confirmed session. */
export async function familyHome(
  db: DbOrTx,
  input: { userId: string; firstName: string; familyId: string; today?: string },
): Promise<FamilyHomeDto> {
  const family = await requireFamilyRow(db, input.familyId)
  const today = input.today ?? todayIso()
  const [cards, [signatures], [next], [feedback], forms] = await Promise.all([
    listMemberRows(db, family.id),
    db
      .select({ total: count() })
      .from(signatureRequests)
      .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
      .where(
        and(
          eq(signatureRequests.userId, input.userId),
          eq(signatureRequests.status, 'pending'),
          isNull(documents.archivedAt),
        ),
      ),
    // Families never see participations still `selected` (spec 3.3): only confirmed places here.
    db
      .select(sessionRefColumns)
      .from(sessionFamilies)
      .innerJoin(campSessions, eq(campSessions.id, sessionFamilies.sessionId))
      .where(
        and(
          eq(sessionFamilies.familyId, family.id),
          eq(sessionFamilies.status, 'confirmed'),
          inArray(campSessions.status, ['inviting', 'confirmed']),
          gte(campSessions.endDate, today),
        ),
      )
      .orderBy(asc(campSessions.startDate))
      .limit(1),
    // The end-of-session questionnaire still to answer, for a while after the session closed (spec 3.13).
    db
      .select({ sessionId: campSessions.id, title: campSessions.title })
      .from(sessionFamilies)
      .innerJoin(campSessions, eq(campSessions.id, sessionFamilies.sessionId))
      .leftJoin(feedbackResponses, ownResponse())
      .where(
        and(
          eq(sessionFamilies.familyId, family.id),
          questionnaireOpen(),
          isNull(feedbackResponses.id),
          gte(campSessions.statusChangedAt, new Date(addDays(today, -FEEDBACK_REMINDER_DAYS))),
        ),
      )
      .orderBy(desc(campSessions.startDate))
      .limit(1),
    // Only a family that confirmed its data can have questions left after a change of the form.
    family.formStatus === 'submitted' ? getForms(db, ['family', ...MEMBER_FORMS]) : null,
  ])
  const consent = Boolean(family.healthDataConsentAt)
  return {
    firstName: input.firstName,
    familyName: family.name,
    formStatus: family.formStatus,
    questionsToAnswer: forms
      ? toAnswer(
          forms.family,
          family.formAnswers,
          familyContext({ composition: countCards(cards), region: family.region }),
        )
      : 0,
    memberCount: cards.length,
    cardsToComplete: cards.filter(isCardToComplete).length,
    cardsToUpdate: forms
      ? cards.filter(row => cardQuestions(forms[compositionGroupOf(row)], row, consent) > 0).length
      : 0,
    healthConsent: consent,
    pendingSignatures: signatures?.total ?? 0,
    nextSession: next ?? null,
    openFeedback: feedback ?? null,
    guestAge: guestAgeStatus(cards, today),
  }
}

// ─── Administration ────────────────────────────────────────────────────────────────────────────────

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, char => `\\${char}`)
}

/** The family's phone, the account's if the family has none: needs `users` joined to the family. */
export const familyPhoneSql = sql<string | null>`coalesce(${families.phone}, ${users.phone})`

/** How many cards (family_members) a family has. */
export const memberCountSql = sql<number>`(select count(*)::int from ${familyMembers} where ${familyMembers.familyId} = ${families.id})`

/** What campStay reads of a family: where it lives. */
export const residenceColumns = {
  city: families.city,
  postalCode: families.postalCode,
  province: families.province,
  region: families.region,
}

/** The families that come for the day, that sleep at the camp, or whose residence does not say it (campStay). */
async function familiesStaying(db: DbOrTx, stay: NonNullable<AdminFamilyListQuery['stay']>): Promise<string[]> {
  const rows = await db.select({ id: families.id, ...residenceColumns }).from(families)
  return rows.filter(row => (campStay(row).stay ?? 'unknown') === stay).map(row => row.id)
}

/**
 * The families with a young person with a condition whose card answers as the filter asks: a question of their form, or
 * 400, with the rule of the form's conditions. It reads the answers as stored, as the family page shows them. «Non ha
 * risposto» is only a card filled in that asks the question: a condition can leave it out (the level of support is
 * asked only for autism). Health data: the handlers audit the filter.
 */
async function familiesAnswering(db: DbOrTx, filter: AnswerFilter): Promise<string[]> {
  const form = await getForm(db, 'youngWithCondition')
  const { sections } = form.content
  const { question, choice } = answerFilterOf(cardFilterQuestions(sections), filter, 'Scegli una domanda della scheda')
  const rows = await db
    .select({
      familyId: familyMembers.familyId,
      filledAt: familyMembers.filledAt,
      birthDate: familyMembers.birthDate,
      gender: familyMembers.gender,
      relationship: familyMembers.relationship,
      isReferent: familyMembers.isReferent,
      disability: familyMembers.disability,
      info: familyMembers.usefulInfo,
      answers: familyMembers.formAnswers,
    })
    .from(familyMembers)
    .where(eq(familyMembers.hasDisability, true))
  const asked = (row: (typeof rows)[number], answers: FormAnswers) =>
    row.filledAt !== null && questionIds(visibleSections(sections, answers, memberContext(row))).has(question.id)
  const matching = rows.filter(row => {
    const answers = joinMemberAnswers(row)
    return (
      conditionMet({ match: 'all', rules: [choice.rule] }, answers) &&
      (choice.rule.op !== 'empty' || asked(row, answers))
    )
  })
  return [...new Set(matching.map(row => row.familyId))]
}

/** The filters of the admin list (search, questionnaire, where they live, members, cards), never a deleted account. */
async function familyListWhere(db: DbOrTx, query: AdminFamilyListQuery): Promise<SQL | undefined> {
  const conditions: SQL[] = [notDeleted]
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`
    conditions.push(
      or(
        sql`${families.name} ilike ${pattern}`,
        sql`${families.city} ilike ${pattern}`,
        sql`${users.email} ilike ${pattern}`,
        sql`(${users.firstName} || ' ' || ${users.lastName}) ilike ${pattern}`,
        sql`exists (select 1 from ${familyMembers} where ${familyMembers.familyId} = ${families.id} and (${familyMembers.firstName} || ' ' || ${familyMembers.lastName}) ilike ${pattern})`,
      )!,
    )
  }
  if (query.formStatus) conditions.push(eq(families.formStatus, query.formStatus))
  if (query.province) conditions.push(eq(families.province, query.province))
  if (query.region) conditions.push(eq(families.region, query.region))
  if (query.stay) conditions.push(inArray(families.id, await familiesStaying(db, query.stay)))
  // The young people with a condition of the family, for the filters below.
  const guest = (where: SQL = sql`true`) =>
    sql`exists (select 1 from ${familyMembers} where ${familyMembers.familyId} = ${families.id} and ${familyMembers.hasDisability} and ${where})`
  if (query.disability === 'yes') conditions.push(guest())
  if (query.disability === 'many') {
    conditions.push(
      sql`(select count(*) from ${familyMembers} where ${familyMembers.familyId} = ${families.id} and ${familyMembers.hasDisability}) > 1`,
    )
  }
  if (query.condition) {
    conditions.push(
      guest(sql`${familyMembers.disability} @> ${JSON.stringify({ conditions: [query.condition] })}::jsonb`),
    )
  }
  if (query.question && query.answer) {
    const filter = { question: query.question, answer: query.answer }
    conditions.push(inArray(families.id, await familiesAnswering(db, filter)))
  }
  if (query.ageRange) {
    const age = sql`date_part('year', age(${todayIso()}::date, ${familyMembers.birthDate}))`
    const range = GUEST_AGE_FILTERS.find(filter => filter.value === query.ageRange)!
    // `out` is the rule of the age notice (guestAgeStatus): young people with a condition, none within the ages.
    conditions.push(
      'min' in range
        ? guest(sql`${age} between ${range.min} and ${range.max}`)
        : and(guest(), not(guest(sql`${age} between ${GUEST_AGE.min} and ${GUEST_AGE.max}`)))!,
    )
  }
  if (query.members) {
    conditions.push(
      query.members === MEMBERS_FILTER_MAX
        ? sql`${memberCountSql} >= ${query.members}`
        : sql`${memberCountSql} = ${query.members}`,
    )
  }
  for (const tag of query.tag ?? []) {
    const holds = hasFamilyTag(tag.replace(/^!/, ''))
    conditions.push(tag.startsWith('!') ? not(holds) : holds)
  }
  return and(...conditions)
}

function familyListOrder(query: AdminFamilyListQuery): SQL[] {
  const column = {
    name: families.name,
    city: families.city,
    members: memberCountSql,
    submittedAt: families.formSubmittedAt,
  }[query.sort]
  // A missing value (no city, data not sent yet) comes last whichever the direction; `order` is 'asc' or 'desc'.
  return [sql`${column} ${sql.raw(query.order)} nulls last`, asc(families.name), asc(families.id)]
}

/** The latest session (by start date) each family is in, selected, invited or confirmed. */
async function latestSessions(db: DbOrTx, familyIds: string[]): Promise<Map<string, FamilySessionRef>> {
  const latest = new Map<string, FamilySessionRef>()
  if (!familyIds.length) return latest
  const rows = await db
    .select({ familyId: sessionFamilies.familyId, ...sessionRefColumns })
    .from(sessionFamilies)
    .innerJoin(campSessions, eq(campSessions.id, sessionFamilies.sessionId))
    .where(and(inArray(sessionFamilies.familyId, familyIds), inArray(sessionFamilies.status, [...ACTIVE_STATUSES])))
    .orderBy(desc(campSessions.startDate))
  for (const { familyId, ...session } of rows) if (!latest.has(familyId)) latest.set(familyId, session)
  return latest
}

/** The values of a column in use, sorted, once each; `where` narrows the rows they come from. */
function distinctValues<T>(column: AnyColumn, where: SQL = sql`true`) {
  return sql<
    T[] | null
  >`array_agg(distinct ${column} order by ${column}) filter (where ${column} is not null and ${where})`
}

/** GET /api/admin/families: one page of families, without any health detail. */
export async function listFamilies(db: DbOrTx, query: AdminFamilyListQuery): Promise<FamilyListResponse> {
  const where = await familyListWhere(db, query)
  const [rows, [total], [choices]] = await Promise.all([
    db
      .select({
        id: families.id,
        name: families.name,
        city: families.city,
        province: families.province,
        region: families.region,
        formStatus: families.formStatus,
        formSubmittedAt: families.formSubmittedAt,
        memberCount: memberCountSql,
        referent: {
          userId: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          email: users.email,
          status: users.status,
        },
        phone: familyPhoneSql,
        tags: families.tags,
      })
      .from(families)
      .innerJoin(users, eq(users.id, families.userId))
      .where(where)
      .orderBy(...familyListOrder(query))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ value: count() }).from(families).innerJoin(users, eq(users.id, families.userId)).where(where),
    // The choices of the filters: every region in use, and its provinces once a region is chosen.
    db
      .select({
        provinces: distinctValues<string>(
          families.province,
          query.region ? eq(families.region, query.region) : undefined,
        ),
        regions: distinctValues<ItalianRegion>(families.region),
      })
      .from(families)
      .innerJoin(users, eq(users.id, families.userId))
      .where(notDeleted),
  ])
  const familyIds = rows.map(row => row.id)
  const [latest, ages] = await Promise.all([latestSessions(db, familyIds), fragileAges(db, familyIds)])
  const items: FamilyListItem[] = rows.map(row => ({
    ...row,
    formSubmittedAt: iso(row.formSubmittedAt),
    lastSession: latest.get(row.id) ?? null,
    fragileAges: ages.get(row.id) ?? [],
  }))
  return {
    items,
    total: total?.value ?? 0,
    page: query.page,
    pageSize: query.pageSize,
    provinces: choices?.provinces ?? [],
    regions: choices?.regions ?? [],
  }
}

/** For each family, the ages of its members with a condition (null without a birth date). */
async function fragileAges(db: DbOrTx, familyIds: string[]): Promise<Map<string, (number | null)[]>> {
  const ages = new Map<string, (number | null)[]>()
  if (!familyIds.length) return ages
  const today = todayIso()
  const rows = await db
    .select({ familyId: familyMembers.familyId, birthDate: familyMembers.birthDate })
    .from(familyMembers)
    .where(and(inArray(familyMembers.familyId, familyIds), eq(familyMembers.hasDisability, true)))
  for (const { familyId, birthDate } of rows) {
    const list = ages.get(familyId) ?? []
    list.push(birthDate ? ageOn(birthDate, today) : null)
    ages.set(familyId, list)
  }
  return ages
}

/** The rows of the CSV export: every family matching the filters, contacts included, no health details. */
export async function familiesForExport(db: DbOrTx, query: AdminFamilyListQuery) {
  return db
    .select({
      name: families.name,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      phone: familyPhoneSql,
      address: families.address,
      postalCode: families.postalCode,
      city: families.city,
      province: families.province,
      region: families.region,
      memberCount: memberCountSql,
      formStatus: families.formStatus,
      formSubmittedAt: families.formSubmittedAt,
      createdAt: families.createdAt,
    })
    .from(families)
    .innerJoin(users, eq(users.id, families.userId))
    .where(await familyListWhere(db, query))
    .orderBy(...familyListOrder(query))
}

/** GET /api/admin/families/:id: the record without health details. */
export async function adminFamilyDetail(db: DbOrTx, familyId: string): Promise<AdminFamilyDetail> {
  const [row] = await db
    .select({
      family: families,
      referent: {
        userId: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        phone: users.phone,
        status: users.status,
        emailVerifiedAt: users.emailVerifiedAt,
        lastLoginAt: users.lastLoginAt,
      },
    })
    .from(families)
    .innerJoin(users, eq(users.id, families.userId))
    .where(eq(families.id, familyId))
    .limit(1)
  if (!row) throw notFound('Famiglia non trovata')
  const { family, referent } = row
  const [members, form, uploaded, active] = await Promise.all([
    listMemberRows(db, family.id),
    getForm(db, 'family'),
    listPersonalDocuments(db, family.userId),
    db
      .select({ sessionId: sessionFamilies.sessionId })
      .from(sessionFamilies)
      .where(and(eq(sessionFamilies.familyId, family.id), inArray(sessionFamilies.status, [...ACTIVE_STATUSES]))),
  ])
  return {
    ...familyFields(family),
    privacyConsentAt: iso(family.privacyConsentAt),
    healthDataConsentAt: iso(family.healthDataConsentAt),
    adminNotes: family.adminNotes,
    tags: family.tags,
    createdAt: family.createdAt.toISOString(),
    referent: {
      ...referent,
      emailVerifiedAt: iso(referent.emailVerifiedAt),
      lastLoginAt: iso(referent.lastLoginAt),
    },
    members: members.map(toMember),
    documents: uploaded,
    activeSessionIds: active.map(item => item.sessionId),
    form: form.content,
    hiddenQuestions: hiddenQuestions(
      form,
      family.formAnswers,
      familyContext({ composition: countCards(members), region: family.region }),
    ),
  }
}

/** GET /api/admin/families/:id/health: the reserved section; empty without the consent. */
export async function adminFamilyHealth(db: DbOrTx, familyId: string): Promise<AdminFamilyHealth> {
  const family = await requireFamilyRow(db, familyId)
  const [dtos, rows] = await Promise.all([
    getMemberForms(db),
    family.healthDataConsentAt ? listMemberRows(db, family.id) : [],
  ])
  const forms = byMemberForm(key => dtos[key].content)
  if (!family.healthDataConsentAt) return { healthDataConsentAt: null, members: [], forms, files: {} }
  return {
    healthDataConsentAt: iso(family.healthDataConsentAt),
    files: await answerFiles(
      db,
      family.userId,
      rows.map(row => row.formAnswers),
    ),
    members: rows.map(row => ({
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      kind: row.kind,
      ...healthOf(row),
      hiddenQuestions: hiddenQuestions(
        dtos[compositionGroupOf(row)],
        joinMemberAnswers(healthOf(row)),
        memberContext(row),
      ),
    })),
    forms,
  }
}

/** Internal notes of the administration (empty clears them). */
export async function updateAdminNotes(db: DbOrTx, familyId: string, notes: string): Promise<string | null> {
  const [row] = await db
    .update(families)
    .set({ adminNotes: notes.trim() || null })
    .where(eq(families.id, familyId))
    .returning({ adminNotes: families.adminNotes })
  if (!row) throw notFound('Famiglia non trovata')
  return row.adminNotes
}
