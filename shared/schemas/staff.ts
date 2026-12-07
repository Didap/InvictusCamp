// Schemas of the staff area, shared by the forms (UForm) and the API (parseBody), plus the small rules
// both sides need: the moves of a review (docs/spec.md 3.4, 3.5).
import { z } from 'zod'
import { fieldMode } from '../content/forms'
import { openSections } from '../content/staff-form'
import type { FieldMode, FormAnswers, FormContent, FormQuestion, FormRule, FormSection } from '../types/forms'
import type { StaffSheet } from '../types/staff'
import {
  COORDINATOR_ROLE,
  EMAIL_BODY_MAX,
  PERSONAL_DOCUMENT_CATEGORIES,
  STAFF_TAG_COLORS,
  STAFF_TEAMS,
  type PersonalDocumentCategory,
  type StaffRole,
  type StaffStatus,
  type StaffTeam,
  type UploadMimeType,
} from '../utils/constants'
import { andList } from '../utils/format'
import { formQuestions, hasOptions, ruleChoices, takesAnswer } from '../utils/forms'
import { changedKeys } from '../utils/plain'
import {
  requiredResidence,
  zBirthDate,
  zExportFormat,
  zFiscalCode,
  zListQuery,
  zOptionalDay,
  zOptionalText,
  zProvince,
  zRequiredText,
  zText,
  zUuid,
} from './common'
import { zRequiredRichText } from './rich-text'
import { zFormAnswers } from './questionnaires'

/** The id of a role of `staff_roles` (the server checks it exists). */
export const zStaffRole = z.string().trim().min(1).max(64)
export const zStaffTeam = z.enum(STAFF_TEAMS)
/** The most roles or tags a person can have. */
const STAFF_LABELS_MAX = 40
const zRoles = z.array(zStaffRole).max(STAFF_LABELS_MAX)

// ─── The personal sheet ────────────────────────────────────────────────────────────────────────────

/** The personal data of a sheet the administration chooses how to ask, for each team (FormContent.fields). */
export const SHEET_FIELDS = ['birthDate', 'birthPlace', 'fiscalCode', 'residence'] as const
export type SheetField = (typeof SHEET_FIELDS)[number]
export type SheetModes = Record<SheetField, FieldMode>

/** How each field is asked by the form of the team. */
export function sheetModes(team: StaffTeam, form: Pick<FormContent, 'fields'>): SheetModes {
  return Object.fromEntries(SHEET_FIELDS.map(id => [id, fieldMode(team, form.fields, id)])) as SheetModes
}

/** An empty field is null. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(value => (typeof value === 'string' && !value.trim() ? null : (value ?? null)), schema.nullable())

/** The fields of a residence; the province is never required. Nullish: the sheet as stored passes it too. */
const RESIDENCE = { ...requiredResidence, province: zProvince.nullish() }
const OPTIONAL_RESIDENCE = {
  address: optional(requiredResidence.address),
  city: optional(requiredResidence.city),
  postalCode: optional(requiredResidence.postalCode),
  region: optional(requiredResidence.region),
  province: zProvince.nullish(),
}

/**
 * The personal data of the sheet of an approved staff or v-team member, as the form of their team asks it: what the
 * form sends, and what is stored once it has everything (sheetMissing). A field not asked is not there.
 */
export function staffSheetSchema(modes: SheetModes): z.ZodType<Partial<StaffSheet>> {
  const field = <T extends z.ZodType>(id: Exclude<SheetField, 'residence'>, schema: T) =>
    modes[id] === 'off' ? {} : { [id]: modes[id] === 'required' ? schema : optional(schema) }
  return z.object({
    ...field('birthDate', zBirthDate),
    ...field('birthPlace', zRequiredText(100)),
    ...field('fiscalCode', zFiscalCode),
    ...(modes.residence === 'off' ? {} : modes.residence === 'required' ? RESIDENCE : OPTIONAL_RESIDENCE),
  }) as z.ZodType<Partial<StaffSheet>>
}

/** The fields of the stored sheet still to fill in, by the key of their label in the form (`formText`). */
export function sheetFieldsMissing(sheet: StaffSheet, modes: SheetModes): string[] {
  const { error } = staffSheetSchema(modes).safeParse(sheet)
  return [...new Set(error?.issues.map(issue => String(issue.path[0])) ?? [])]
}

/**
 * PUT /api/staff/sheet: the personal data, the answers to the form of the team with the consent to keep the health
 * ones, and the revision of the form they come from. Which answers are right, the form says (server/domain/staff-form.ts).
 */
export function staffSheetFormSchema(modes: SheetModes) {
  return staffSheetSchema(modes).and(
    z.object({
      answers: zFormAnswers,
      consent: z.boolean().default(false),
      formRevision: z.number().int().min(0),
      version: z.string().max(100),
    }),
  )
}
export interface StaffSheetValues {
  sheet: Partial<StaffSheet>
  answers: FormAnswers
  consent: boolean
  formRevision: number
  /** Of the sheet the page read (StaffSheetSaved). */
  version: string
}

/** «Ci mancano: Data di nascita, Residenza e altre 2»: what the home and the sheet say while it is incomplete. */
export function sheetMissingText(missing: readonly string[]): string {
  const shown = missing.slice(0, 4)
  const more = missing.length - shown.length
  const names = more ? [...shown, more === 1 ? 'un’altra domanda' : `altre ${more} domande`] : shown
  return `${missing.length === 1 ? 'Ci manca' : 'Ci mancano'}: ${andList(names)}.`
}

// ─── Health: the answers behind the consent ────────────────────────────────────────────────────────

/**
 * Health answers (as normalizeFormAnswers leaves them) new or changed need the consent ticked then; the same ones keep
 * the consent given, and none withdraws it. The form and the server (against the row locked) both ask this.
 */
export function needsHealthConsent(answers: FormAnswers, stored: FormAnswers): boolean {
  return Object.keys(answers).length > 0 && changedKeys(stored, answers).length > 0
}
export const HEALTH_CONSENT_NEEDED = 'Per salvare questi dati serve il tuo consenso'

/**
 * Where a person sits in the base of a session (spec 3.5): the coordinator of the staff, or one of the staff
 * (counted toward `staffNeeded`) or of the v-team, which has no coordinator.
 */
export function staffSlot(person: { team: StaffTeam; role: StaffRole | null }): 'coordinator' | StaffTeam {
  return person.team === 'staff' && person.role === COORDINATOR_ROLE ? 'coordinator' : person.team
}

/** `staffNeeded` counts the people of the staff team, the coordinators aside. */
export function countsTowardNeeded(person: { team: StaffTeam; role: StaffRole | null }): boolean {
  return staffSlot(person) === 'staff'
}

// ─── Review ────────────────────────────────────────────────────────────────────────────────────────

/**
 * The moves of the administration on a profile. A decision on an application (applied → approved or
 * rejected, rejected → approved) is a review, and sends its outcome email (`staff.approved` / `staff.rejected`);
 * approved ⇄ inactive stops or resumes the convocations, without emails.
 */
export const STAFF_STATUS_MOVES: Record<StaffStatus, readonly StaffStatus[]> = {
  registered: [],
  applied: ['approved', 'rejected'],
  approved: ['inactive'],
  rejected: ['approved'],
  inactive: ['approved'],
}

export function canMoveStaff(from: StaffStatus, to: StaffStatus): boolean {
  return STAFF_STATUS_MOVES[from].includes(to)
}

/** True when the move is a decision on the application (recorded as the review). */
export function isReviewMove(from: StaffStatus, to: StaffStatus): boolean {
  return (from === 'applied' || from === 'rejected') && (to === 'approved' || to === 'rejected')
}

/** POST /api/admin/staff/:userId/status */
export const staffStatusSchema = z.object({
  status: z.enum(['approved', 'rejected', 'inactive']),
  notes: zText(4000).nullable().optional(),
})
export type StaffStatusInput = z.infer<typeof staffStatusSchema>

/** PUT /api/admin/staff/:userId/team */
export const staffTeamSchema = z.object({ team: zStaffTeam })

/** PUT /api/admin/staff/:userId/roles: the roles the administration gives the person. */
export const staffRolesSchema = z.object({ roles: zRoles })

/** PUT /api/admin/staff/:userId/tags: the «Valutazione», tags of `staff_tags`. */
export const staffTagsSchema = z.object({ tags: z.array(zUuid).max(STAFF_LABELS_MAX) })

/** PUT /api/admin/staff/roles/:id: a role keeps its team. */
export const staffRoleInputSchema = z.object({ name: zRequiredText(60) })
export type StaffRoleInput = z.infer<typeof staffRoleInputSchema>

/** POST /api/admin/staff/roles: a role of the staff or of the v-team. */
export const staffRoleCreateSchema = staffRoleInputSchema.extend({ team: zStaffTeam })
export type StaffRoleCreateInput = z.infer<typeof staffRoleCreateSchema>

/** POST /api/admin/training, PUT /api/admin/training/:id: a training proposed in «Formazione», its date optional. */
export const trainingOptionSchema = z.object({
  title: zRequiredText(120),
  description: zOptionalText(500),
  date: zOptionalDay,
})
export type TrainingOptionInput = z.infer<typeof trainingOptionSchema>

/** PUT /api/staff/training/:id: interested or not. */
export const trainingInterestSchema = z.object({ interested: z.boolean() })

/** POST /api/admin/staff/tags, PUT /api/admin/staff/tags/:id: a tag of the «Valutazione». */
export const staffTagInputSchema = z.object({ name: zRequiredText(40), color: z.enum(STAFF_TAG_COLORS) })
export type StaffTagInput = z.infer<typeof staffTagInputSchema>

/** The filter of /admin/staff by age: years at today, from the birth date of the application. */
export const STAFF_AGE_FILTERS = [
  { value: 'under25', label: 'Meno di 25 anni', min: 0, max: 24 },
  { value: '25to34', label: 'Da 25 a 34 anni', min: 25, max: 34 },
  { value: '35to49', label: 'Da 35 a 49 anni', min: 35, max: 49 },
  { value: 'over50', label: '50 anni o più', min: 50, max: Infinity },
] as const

/** PUT /api/admin/staff/:userId/notes */
export const staffNotesSchema = z.object({ notes: zText(4000) })

/** POST /api/admin/staff/:userId/outcome: the message the administration wrote (or kept). */
export const staffOutcomeSchema = z.object({ message: zRequiredRichText(EMAIL_BODY_MAX) })
export type StaffOutcomeInput = z.infer<typeof staffOutcomeSchema>

/** POST /api/admin/staff/approve: several applications at once. */
export const staffBulkApproveSchema = z.object({
  userIds: z.array(zUuid).min(1, { error: 'Scegli almeno una candidatura' }).max(200),
})

// ─── Availability ──────────────────────────────────────────────────────────────────────────────────

/** PUT /api/staff/availability/:sessionId: whether the person can come to the whole session. */
export const availabilityAnswerSchema = z.object({ available: z.boolean() })

/** «Conferma le preferenze»: the sessions the page showed. */
export const availabilityConfirmSchema = z.object({ sessionIds: z.array(zUuid).max(500) })

// ─── Convocations ──────────────────────────────────────────────────────────────────────────────────

/**
 * The «Risposta della scheda» of a list: a question of the team's sheet and one of its sheetAnswerChoices, both or
 * neither.
 */
const sheetFilterShape = {
  question: z.string().min(1).max(60).optional(),
  answer: z.string().min(1).max(200).optional(),
}
const HALF_SHEET_FILTER = 'Scegli la domanda della scheda e la risposta'
const halfSheetFilter = (query: { question?: string; answer?: string }) => !query.question !== !query.answer

/**
 * GET /api/admin/staff?team=&sessionId=&question=&answer=: one team; whether each person gave availability for that
 * session; only the people whose sheet answers `question` of the team's form as `answer` says (sheetAnswerChoices).
 */
export const staffListQuerySchema = z
  .object({ team: zStaffTeam.optional(), sessionId: zUuid.optional(), ...sheetFilterShape })
  .transform(({ question, answer, ...query }, ctx) => {
    if (!question && !answer) return query
    if (question && answer && query.team) return { ...query, team: query.team, sheet: { question, answer } }
    ctx.addIssue({ code: 'custom', message: question && answer ? 'Scegli lo staff o il v-team' : HALF_SHEET_FILTER })
    return z.NEVER
  })

// ─── «Risposta della scheda» ───────────────────────────────────────────────────────────────────────

/** A filter of the lists of staff and v-team: a question of the team's sheet and one of its sheetAnswerChoices. */
export interface SheetAnswerFilter {
  question: string
  answer: string
}

/** The questions of a sheet the lists filter by: those with an answer, never the health data (openSections). */
export function sheetFilterQuestions(sections: readonly FormSection[]): FormQuestion[] {
  return formQuestions(openSections(sections)).filter(takesAnswer)
}

/** One choice of the filter: `value` travels in the query string, `rule` is what the answer has to meet. */
export interface SheetAnswerChoice {
  value: string
  label: string
  rule: FormRule
}

/**
 * What the filter can ask of a question: one of its answers (Sì, No, an option, «Altro») for a yes/no and a choice, and
 * for a choice an answer without that option too («Senza»: who answered, the rest is «Non ha risposto»); then, whatever
 * its kind, whether there is an answer. The rules are those of the form's conditions.
 */
export function sheetAnswerChoices(question: FormQuestion): SheetAnswerChoice[] {
  const choice = (value: string, label: string, rule: Omit<FormRule, 'question'>): SheetAnswerChoice => ({
    value,
    label,
    rule: { question: question.id, ...rule },
  })
  const answers = question.type === 'boolean' || hasOptions(question.type) ? ruleChoices(question) : []
  return [
    ...answers.map(answer => choice(`is:${answer.id}`, answer.label, { op: 'is', values: [answer.id] })),
    ...(hasOptions(question.type) ? answers : []).map(option =>
      choice(`not:${option.id}`, `Senza «${option.label}»`, { op: 'not', values: [option.id] }),
    ),
    choice('answered', 'Ha risposto', { op: 'answered' }),
    choice('empty', 'Non ha risposto', { op: 'empty' }),
  ]
}

/** The tabs of the list of a team: applications to review, approved people, everyone. */
export const STAFF_LIST_TABS = ['review', 'approved', 'all'] as const
export type StaffListTab = (typeof STAFF_LIST_TABS)[number]

/** How the list of a team is narrowed (shared/utils/staff-list.ts): the same on the page and in its export. */
export const staffListFiltersSchema = z.object({
  tab: z.enum(STAFF_LIST_TABS).default('all'),
  q: zListQuery.shape.q,
  role: zStaffRole.optional(),
  age: z.enum(STAFF_AGE_FILTERS.map(filter => filter.value)).optional(),
  /** Who can come to at least one session not started yet (`any`), to none, or to the session with this id. */
  availability: z.union([z.enum(['any', 'none']), zUuid]).optional(),
  /** Filtered by the server (staffList), not by staffListRows. */
  ...sheetFilterShape,
})
export type StaffListFilters = z.output<typeof staffListFiltersSchema>

/** GET /api/admin/staff/export: the list of a team as the page shows it, as Excel or PDF. */
export const staffExportQuerySchema = staffListFiltersSchema
  .extend({ team: zStaffTeam, format: zExportFormat })
  .refine(query => !halfSheetFilter(query), HALF_SHEET_FILTER)

/** GET /api/admin/convocations?sessionId= */
export const sessionStaffQuerySchema = z.object({ sessionId: zUuid })

/** POST /api/admin/convocations: people added to a session as convocations to send. */
export const convocationAddSchema = z.object({
  sessionId: zUuid,
  people: z
    .array(z.object({ userId: zUuid, role: zStaffRole.nullable() }))
    .min(1, { error: 'Scegli almeno una persona' })
    .max(200),
})
export type ConvocationAddInput = z.infer<typeof convocationAddSchema>

/** PATCH /api/admin/convocations/:id: null takes the role away. */
export const convocationRoleSchema = z.object({ role: zStaffRole.nullable() })

/** POST /api/staff/convocations/:id/decline */
export const convocationDeclineSchema = z.object({ reason: zText(500).nullable().optional() })

// ─── Personal documents ────────────────────────────────────────────────────────────────────────────

/** Categories a staff member can choose (diagnoses are for families). */
export const STAFF_DOCUMENT_CATEGORIES = PERSONAL_DOCUMENT_CATEGORIES.filter(
  category => category !== 'diagnosis',
) as Exclude<PersonalDocumentCategory, 'diagnosis'>[]

/**
 * What every staff and v-team member in the staff area uploads (spec 3.4), in PDF only: a CV (the one sent with the
 * application counts) and an ID. Each has its place on /staff/documenti.
 */
export const REQUIRED_STAFF_DOCUMENTS = ['cv', 'id_document'] as const satisfies readonly PersonalDocumentCategory[]
export type RequiredStaffDocument = (typeof REQUIRED_STAFF_DOCUMENTS)[number]
const REQUIRED_DOCUMENT_NAMES: Record<RequiredStaffDocument, string> = {
  cv: 'il curriculum',
  id_document: 'il documento d’identità',
}

/** «il curriculum e il documento d’identità»: the required documents in a sentence. */
export function requiredDocumentsText(missing: readonly RequiredStaffDocument[]): string {
  return andList(missing.map(document => REQUIRED_DOCUMENT_NAMES[document]))
}

export function isRequiredStaffDocument(category: PersonalDocumentCategory): category is RequiredStaffDocument {
  return (REQUIRED_STAFF_DOCUMENTS as readonly string[]).includes(category)
}

/** A staff member's documents are taken in PDF only, the required ones and the others (the docx of 26/11/2026). */
export const STAFF_DOCUMENT_TYPES = ['application/pdf'] as const satisfies readonly UploadMimeType[]

/** The text fields sent with the file to POST /api/staff/documents. */
export const staffDocumentSchema = z.object({
  category: z.enum(PERSONAL_DOCUMENT_CATEGORIES).refine(value => value !== 'diagnosis', {
    error: 'Categoria non valida',
  }),
  title: zRequiredText(150),
})
export type StaffDocumentInput = z.infer<typeof staffDocumentSchema>
