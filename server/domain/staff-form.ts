// The personal sheet of staff and v-team (docs/spec.md 3.4): the personal data and the answers to the form of the
// person's team, which the administration builds (questionnaires.ts, keys `staff` and `volunteer`). The answers to the
// section of health data are kept only with the consent, read by the administration on demand and never in the PDF of
// the sheet (staff-sheets.ts); the food ones stay where the canteen reads them. Explicit imports only, so the database
// tests can load it.
import { eq, sql } from 'drizzle-orm'
import { formText, reservedIds, sheetContext } from '../../shared/content/forms'
import {
  HEALTH_SECTION,
  joinHealthAnswers,
  joinSheetAnswers,
  openSections,
  splitHealthAnswers,
  splitSheetAnswers,
} from '../../shared/content/staff-form'
import {
  HEALTH_CONSENT_NEEDED,
  needsHealthConsent,
  sheetAnswerChoices,
  sheetFieldsMissing,
  sheetFilterQuestions,
  sheetModes,
  type SheetAnswerFilter,
  type StaffSheetValues,
} from '../../shared/schemas/staff'
import type { FormAnswers, FormCondition, FormDto, FormQuestion, FormSection } from '../../shared/types/forms'
import type { StaffHealthDetail, StaffSheet } from '../../shared/types/staff'
import { inStaffArea, type StaffTeam } from '../../shared/utils/constants'
import {
  conditionMet,
  fitAnswers,
  formQuestions,
  hiddenQuestionIds,
  keptAnswers,
  missingRequiredQuestions,
  questionIds,
  visibleSections,
} from '../../shared/utils/forms'
import { changedKeys, sameContent } from '../../shared/utils/plain'
import { staffProfiles } from '../db/schema'
import { writeAudit } from './audit'
import { sha256 } from './crypto'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import { checkFileAnswers } from './form-files'
import { checkedAnswers, getForm, requireRevision } from './questionnaires'
import type { Actor } from './users'

export type SheetProfile = typeof staffProfiles.$inferSelect
const iso = (value: Date | null) => value?.toISOString() ?? null

/** The personal data of a profile row. */
export function staffSheetOf(profile: SheetProfile): StaffSheet {
  const { birthDate, birthPlace, fiscalCode, address, city, postalCode, province, region } = profile
  return { birthDate, birthPlace, fiscalCode, address, city, postalCode, province, region }
}

const pick = (answers: FormAnswers, keep: (id: string) => boolean): FormAnswers =>
  Object.fromEntries(Object.entries(answers).filter(([id]) => keep(id)))

/** The sections, questions included, the form shows for these answers. */
const shownSections = (form: FormDto, sheet: Partial<StaffSheet>, answers: FormAnswers): FormSection[] =>
  visibleSections(form.content.sections, answers, sheetContext(form.key, form.content.fields, sheet))

/** A stored sheet with the form of a team: what it answers, what it asks, what is left to fill in. */
export function readSheet(form: FormDto, profile: SheetProfile) {
  const sheet = staffSheetOf(profile)
  const modes = sheetModes(profile.team, form.content)
  const inForm = questionIds(form.content.sections)
  const stored = { answers: joinSheetAnswers(profile), health: joinHealthAnswers(profile) }
  const sections = shownSections(form, sheet, { ...stored.answers, ...stored.health })
  const open = openSections(sections)
  const questions = formQuestions(open)
  const label = (id: string) => formText(form.key, form.content.texts, id).label
  return {
    sheet,
    modes,
    /** The sections shown before the one of health data. */
    sections: open,
    answers: pick(stored.answers, id => inForm.has(id)),
    health: pick(stored.health, id => inForm.has(id)),
    hidden: hiddenQuestionIds(form.content.sections, sections),
    missing: [
      ...sheetFieldsMissing(sheet, modes).map(label),
      ...missingRequiredQuestions(fitAnswers(stored.answers, questions), questions).map(
        question => question.short ?? question.label,
      ),
    ],
  }
}

/** What the sheet of a person still misses, by label. */
export async function sheetMissingOf(db: DbOrTx, profile: SheetProfile): Promise<string[]> {
  return readSheet(await getForm(db, profile.team), profile).missing
}

/**
 * What a sheet was when it was read: a save that starts from another one is refused, or a page left open would write
 * over what was saved since, health answers and their consent included. With the team, whose form it answers.
 */
export function sheetVersion(profile: SheetProfile): string {
  return sha256(
    JSON.stringify([
      profile.team,
      staffSheetOf(profile),
      joinSheetAnswers(profile),
      joinHealthAnswers(profile),
      profile.usefulInfoConsentAt,
    ]),
  )
}

/** 409 when the sheet changed since it was read: another window, the other team. */
export function requireSheetVersion(profile: SheetProfile, version: unknown): void {
  if (version === sheetVersion(profile)) return
  throw new DomainError(
    409,
    'Nel frattempo la scheda è cambiata, forse da un’altra finestra: ricontrolla i dati e salva di nuovo.',
    { reason: 'sheet_changed' },
  )
}

// ─── Saving ────────────────────────────────────────────────────────────────────────────────────────

export async function profileOf(db: DbOrTx, userId: string, options: { lock?: boolean } = {}): Promise<SheetProfile> {
  const query = db.select().from(staffProfiles).where(eq(staffProfiles.userId, userId)).limit(1)
  const [profile] = options.lock ? await query.for('update') : await query
  if (!profile) throw new DomainError(404, 'Profilo staff non trovato')
  return profile
}

/** The stored answers to keep in a save: to the questions taken out, and to the form of the other team. */
const outside = (form: FormDto, stored: FormAnswers): FormAnswers => {
  const inForm = questionIds(form.content.sections)
  return pick(stored, id => !inForm.has(id))
}

/**
 * Saves the sheet of a person: the personal data, the answers to the form of their team, and the health ones with the
 * consent. Both are audited with the names of what changed, never the values.
 */
export async function saveStaffSheet(
  db: DbOrTx,
  input: { userId: string; team: StaffTeam; values: StaffSheetValues; actor: Actor },
): Promise<void> {
  const { values, actor, userId } = input
  // The form first, then the row: two saves at once (two tabs) each compare with what the other left.
  const form = await getForm(db, input.team, 'share')
  const before = await profileOf(db, userId, { lock: true })
  requireSheetVersion(before, values.version)
  requireRevision(form, values.formRevision)

  const sheet: StaffSheet = { ...staffSheetOf(before), ...values.sheet }
  sheet.province ||= null
  const sections = shownSections(form, sheet, values.answers)
  const questions = formQuestions(sections)
  const answers = checkedAnswers(values.answers, questions)
  await checkFileAnswers(db, { userId, answers, questions })
  const reserved = reservedIds(form.key, form.content.sections)
  const stored = joinSheetAnswers(before)
  const own = untouched(
    stored,
    pick(answers, id => !reserved.has(id)),
    questions.filter(question => !reserved.has(question.id)),
  )
  const health = pick(answers, id => reserved.has(id))

  const nextAnswers = { ...outside(form, stored), ...own }
  const fields = [...changedKeys(staffSheetOf(before), sheet), ...changedKeys(stored, nextAnswers)]
  if (fields.length) {
    await db
      .update(staffProfiles)
      .set({ ...sheet, ...splitSheetAnswers(nextAnswers) })
      .where(eq(staffProfiles.id, before.id))
    await writeAudit(db, {
      actorUserId: actor.userId,
      action: 'staff.sheet',
      entityType: 'user',
      entityId: userId,
      data: { fields },
      ip: actor.ip ?? null,
    })
  }
  const storedHealth = joinHealthAnswers(before)
  const healthQuestions = questions.filter(question => reserved.has(question.id))
  await saveHealth(db, before, {
    answers: health,
    stored: keptAnswers(storedHealth, healthQuestions),
    consent: values.consent,
    kept: outside(form, storedHealth),
    actor,
  })
}

/**
 * The answers given, those the person did not change as they were stored: a form that changed (a choice that takes
 * several answers, an option taken out) does not make the sheet another one to sign.
 */
function untouched(stored: FormAnswers, given: FormAnswers, questions: FormQuestion[]): FormAnswers {
  const before = keptAnswers(stored, questions)
  const same = questions.filter(({ id }) => Object.hasOwn(stored, id) && sameContent(before[id], given[id]))
  return { ...given, ...Object.fromEntries(same.map(({ id }) => [id, stored[id]!])) }
}

/**
 * The health answers, or with none clears them and withdraws the consent. New or changed ones need the consent ticked
 * now; the same again keep the consent of when it was given.
 */
async function saveHealth(
  db: DbOrTx,
  before: SheetProfile,
  input: { answers: FormAnswers; stored: FormAnswers; consent: boolean; kept: FormAnswers; actor: Actor },
): Promise<void> {
  const fields = changedKeys(input.stored, input.answers)
  if (!fields.length) return
  if (needsHealthConsent(input.answers, input.stored) && !input.consent) {
    throw new DomainError(400, HEALTH_CONSENT_NEEDED)
  }
  const given = Object.keys(input.answers).length > 0
  await writeHealth(db, before, given ? { ...input.kept, ...input.answers } : null)
  await auditHealth(db, before, { fields, ...(given ? {} : { withdrawn: true }) }, input.actor)
}

/** Data saved is the consent given to it now; none withdraws it. */
async function writeHealth(db: DbOrTx, profile: SheetProfile, answers: FormAnswers | null): Promise<void> {
  await db
    .update(staffProfiles)
    .set({ ...splitHealthAnswers(answers ?? {}), usefulInfoConsentAt: answers ? sql`now()` : null })
    .where(eq(staffProfiles.id, profile.id))
}

async function auditHealth(db: DbOrTx, profile: SheetProfile, data: Record<string, unknown>, actor: Actor) {
  await writeAudit(db, {
    actorUserId: actor.userId,
    action: 'staff.useful_info',
    entityType: 'user',
    entityId: profile.userId,
    data,
    ip: actor.ip ?? null,
  })
}

/** Deletes the health answers, those to questions taken out too, and withdraws the consent at once. */
export async function withdrawHealth(db: DbOrTx, input: { userId: string; actor: Actor }): Promise<void> {
  const before = await profileOf(db, input.userId, { lock: true })
  const fields = Object.keys(joinHealthAnswers(before))
  if (fields.length || before.usefulInfoConsentAt) {
    await writeHealth(db, before, null)
    await auditHealth(db, before, { fields, withdrawn: true }, input.actor)
  }
}

// ─── «Risposta della scheda» ───────────────────────────────────────────────────────────────────────

/** The question of the team's sheet a filter of the lists names, and the answer it asks of it; or 400. */
function sheetFilterOf(form: FormDto, filter: SheetAnswerFilter) {
  const question = sheetFilterQuestions(form.content.sections).find(item => item.id === filter.question)
  if (!question) throw new DomainError(400, 'Scegli una domanda della scheda, fuori dai dati sulla salute')
  const choice = sheetAnswerChoices(question).find(item => item.value === filter.answer)
  if (!choice) throw new DomainError(400, `Scegli una delle risposte di «${question.short ?? question.label}»`)
  return { question, choice }
}

/**
 * The people of a team whose sheet answers as the filter of the lists asks: a question of the team's form outside the
 * health data, or 400, with the rule of the form's conditions. It reads the answers as stored, as the person's page
 * shows them: one to an option taken out since, or to a question a condition hides now, is still an answer. «Non ha
 * risposto» is only who is asked the question: the sheet is filled in once approved (inStaffArea), and a condition can
 * leave the question out, by an answer before it, the age or the region. The health columns are never read here: their
 * section is the last one, and no question before it can depend on them.
 */
export async function peopleAnswering(db: DbOrTx, team: StaffTeam, filter: SheetAnswerFilter): Promise<Set<string>> {
  const form = await getForm(db, team)
  const { question, choice } = sheetFilterOf(form, filter)
  const condition: FormCondition = { match: 'all', rules: [choice.rule] }
  const rows = await db
    .select({
      userId: staffProfiles.userId,
      status: staffProfiles.status,
      birthDate: staffProfiles.birthDate,
      region: staffProfiles.region,
      shirtSize: staffProfiles.shirtSize,
      contractType: staffProfiles.contractType,
      formAnswers: staffProfiles.formAnswers,
    })
    .from(staffProfiles)
    .where(eq(staffProfiles.team, team))
  const asked = (row: (typeof rows)[number], answers: FormAnswers) =>
    inStaffArea(row.status) && questionIds(shownSections(form, row, answers)).has(question.id)
  return new Set(
    rows
      .filter(row => {
        const answers = joinSheetAnswers(row)
        return conditionMet(condition, answers) && (choice.rule.op !== 'empty' || asked(row, answers))
      })
      .map(row => row.userId),
  )
}

/** A filter of the lists in words, as the export names it: «Attestato HACCP»: Sì. */
export async function sheetFilterName(db: DbOrTx, team: StaffTeam, filter: SheetAnswerFilter): Promise<string> {
  const { question, choice } = sheetFilterOf(await getForm(db, team), filter)
  return `«${question.short ?? question.label}»: ${choice.label}`
}

// ─── Reading the health data ───────────────────────────────────────────────────────────────────────

/** The health answers as the administration reads them: with the questions, those taken out and their answers too. */
export async function staffHealthDetail(db: DbOrTx, userId: string): Promise<StaffHealthDetail> {
  const profile = await profileOf(db, userId)
  const form = await getForm(db, profile.team)
  return {
    answers: profile.usefulInfoConsentAt ? joinHealthAnswers(profile) : {},
    consentAt: iso(profile.usefulInfoConsentAt),
    form: {
      sections: form.content.sections.filter(section => section.id === HEALTH_SECTION),
      retired: form.content.retired,
    },
    hidden: readSheet(form, profile).hidden,
  }
}
