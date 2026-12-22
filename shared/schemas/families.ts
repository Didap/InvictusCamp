// Schemas of the families area (A3), shared by the forms (UForm) and the API (parseBody, parseQuery),
// plus the pure rules of the health details, used on both sides. The questions are the administration's: which
// answers are right, the form says (shared/utils/forms.ts).
import { z } from 'zod'
import type { MemberHealth } from '../types/families'
import { MEMBER_FORMS, type FormQuestion, type FormSection } from '../types/forms'
import {
  DAY_FAMILY_KM,
  FAMILY_FORM_STATUSES,
  GUEST_AGE,
  MEMBER_GENDERS,
  MEMBER_KINDS,
  MEMBER_RELATIONSHIPS,
  PERSONAL_DOCUMENT_CATEGORIES,
  type FamilyFormStatus,
  type FamilyStay,
  type MemberKind,
  type PersonalDocumentCategory,
} from '../utils/constants'
import { formQuestions, takesAnswer } from '../utils/forms'
import { cardSigner, missingRelationship } from '../utils/format'
import { changedKeys } from '../utils/plain'
import {
  answerFilterShape,
  blankAsMissing,
  HALF_ANSWER_FILTER,
  isHalfAnswerFilter,
  zBirthDate,
  zEmail,
  zExportFormat,
  zFiscalCode,
  zOptionalText,
  zListQuery,
  zPersonName,
  zPhone,
  zPostalCode,
  zProvince,
  zRegion,
  requiredResidence,
  tagInputSchema,
  type TagInput,
  zRequiredPhone,
  zRequiredText,
  zText,
  zUuid,
} from './common'
import { formFileSchema, zFormAnswers } from './questionnaires'

/** Family name, residence and phone, as the administration edits them on the family's behalf. */
export const familyProfileSchema = z.object({
  name: zRequiredText(120),
  address: zText(200).optional(),
  city: zText(100).optional(),
  postalCode: zPostalCode.optional(),
  province: zProvince.optional(),
  region: z.union([zRegion, z.literal('')]).optional(),
  phone: zPhone.optional(),
})
export type FamilyProfileInput = z.output<typeof familyProfileSchema>

// ─── The family data (the first form of the family) ─────────────────────────────────────────────────

/** At most this many people of one kind: a guard against typing errors, not a rule of the camp. */
export const MAX_MEMBERS_OF_A_KIND = 12

const zCount = (min: number) =>
  z
    .number({ error: 'Indica un numero' })
    .int({ error: 'Indica un numero intero' })
    .min(min, { error: min ? `Almeno ${min}` : 'Non può essere negativo' })
    .max(MAX_MEMBERS_OF_A_KIND, { error: `Al massimo ${MAX_MEMBERS_OF_A_KIND}` })

/** How many people the family is made of. Confirming the data creates one card per person. */
export const familyCompositionSchema = z.object({
  /** The account holder is one of them. */
  adults: zCount(1),
  /** Young people with a severe or chronic illness, a neurodevelopmental disorder or a disability. */
  youngWithCondition: zCount(0),
  youngWithoutCondition: zCount(0),
})
export type FamilyComposition = z.output<typeof familyCompositionSchema>

export const GUEST_MISSING_MESSAGE =
  'Il camp è per le famiglie con almeno un ragazzo o una ragazza in questa condizione: indica quanti sono'

/**
 * The fewest young people with a condition the family data takes: one until the first confirmation (the camp
 * is for them, a family without any does not register), none after it (a withdrawn consent can leave none, and
 * the family still edits its data).
 */
export function guestsMin(formStatus: FamilyFormStatus): number {
  return formStatus === 'submitted' ? 0 : 1
}

/** The three numbers of the composition: what a card of each group is, and how the messages name the group. */
export const COMPOSITION_GROUPS = [
  { key: 'adults', kind: 'adult', hasDisability: false, label: 'Adulti' },
  {
    key: 'youngWithCondition',
    kind: 'young',
    hasDisability: true,
    label: 'Ragazzi e ragazze con patologie gravi o croniche, disturbi del neurosviluppo o disabilità',
  },
  {
    key: 'youngWithoutCondition',
    kind: 'young',
    hasDisability: false,
    label: 'Ragazzi e ragazze senza patologie o disabilità (fratelli e sorelle)',
  },
] as const satisfies readonly {
  key: keyof FamilyComposition
  kind: MemberKind
  hasDisability: boolean
  label: string
}[]

/** Which number of the composition a card counts in. */
export function compositionGroupOf(card: { kind: MemberKind; hasDisability: boolean }): keyof FamilyComposition {
  if (card.kind === 'adult') return 'adults'
  return card.hasDisability ? 'youngWithCondition' : 'youngWithoutCondition'
}

/** The cards of a family counted by group. */
export function countCards(cards: { kind: MemberKind; hasDisability: boolean }[]): FamilyComposition {
  const counts: FamilyComposition = { adults: 0, youngWithCondition: 0, youngWithoutCondition: 0 }
  for (const card of cards) counts[compositionGroupOf(card)]++
  return counts
}

/** The cards of a group (in order) left when the form says `count`: a lower number takes away the last ones not filled in. */
export function cardsWithin<T extends { filled: boolean }>(cards: readonly T[], count: number): T[] {
  const excess = cards.length - count
  const removed = excess > 0 ? cards.filter(card => !card.filled).slice(-excess) : []
  return cards.filter(card => !removed.includes(card))
}

/**
 * The fields of the family data form (/famiglia/profilo): phone and residence required, the composition,
 * and the consent to health data, needed when the family declares a young person with a condition.
 */
export const familyDataFieldsSchema = familyProfileSchema.extend({
  phone: zRequiredPhone,
  ...requiredResidence,
  composition: familyCompositionSchema,
  /**
   * The first names of young people with a condition: of those with a card (`id`), the ones the form corrects; of
   * those added by this save all of them, in order. The added ones' cards are born with the name, so the others'
   * relationship can name them from the start.
   */
  guests: z
    .array(z.object({ id: zUuid.optional(), firstName: zPersonName }))
    .max(MAX_MEMBERS_OF_A_KIND)
    .default([]),
  healthConsent: z.boolean().default(false),
})

/** PUT /api/family/profile: the family data with the answers to the questions. */
export const familyDataSchema = familyDataFieldsSchema.extend({
  answers: zFormAnswers,
  /** The revision of the questionnaire the answers are for: another one means it changed meanwhile (409). */
  formRevision: z.number().int().min(0).optional(),
})
export type FamilyDataInput = z.output<typeof familyDataSchema>

// ─── Members and health details ─────────────────────────────────────────────────────────────────────

/** «Informazioni utili» of a member: their keys, the values as the form of the cards has them. */
const usefulInfoShape = z.object({
  allergies: z.array(z.string().max(1200)).max(80).optional(),
  diet: z.string().max(1200).optional(),
  notes: z.string().max(5000).optional(),
})

/**
 * The health answers of a card, where they are stored (MemberAnswerColumns): checked against the form of the
 * member cards by the domain, and by the screen with the same rules.
 */
export const memberHealthSchema = z.object({
  hasDisability: z.boolean(),
  disability: zFormAnswers.nullable().optional(),
  info: usefulInfoShape.nullable().optional(),
  answers: zFormAnswers.nullable().optional(),
})

/**
 * A member of the family; everyone's birth date and gender are required. `health` is accepted only with the consent;
 * when absent it stays as it is. Who the card is about (`kind` and the condition) is chosen when the card is added and
 * never changes afterwards; whether the person is a referent is not the family's to say (setMemberReferent).
 */
const memberFields = z.object({
  firstName: zPersonName,
  lastName: zPersonName,
  birthDate: zBirthDate,
  gender: z.enum(MEMBER_GENDERS, { error: 'Scegli il genere' }),
  /** Null for the young person with a condition: everyone else's relationship is to them. */
  relationship: z.enum(MEMBER_RELATIONSHIPS, { error: 'Scegli il legame di parentela' }).nullable().optional(),
  kind: z.enum(MEMBER_KINDS, { error: 'Scegli di chi è la scheda' }),
  /** What the release needs of everyone. */
  birthPlace: zRequiredText(100),
  fiscalCode: zFiscalCode,
  /**
   * Of who signs their own release without an account (cardSigner `self`): checked and kept only for them
   * (signerContactsSchema), so what a hidden field holds never blocks a save.
   */
  email: zOptionalText(254),
  phone: zOptionalText(40),
  /** An adult young person with a condition represented by the holder; kept only for them (asksGuardianship). */
  underGuardianship: z.boolean().default(false),
  health: memberHealthSchema.optional(),
  /** The revision of the form of the cards the answers are for: another one means it changed meanwhile (409). */
  formRevision: z.number().int().min(0).optional(),
})
const relationshipFields = memberFields.pick({ kind: true, relationship: true, health: true })
const signerFields = z.object({
  birthDate: zBirthDate,
  underGuardianship: z.boolean().default(false),
  health: z.object({ hasDisability: z.boolean() }).optional(),
})

/** The email and phone of who signs their own release: the form checks them, and so does the domain (signerColumns). */
export const signerContactsSchema = z.object({ email: zEmail, phone: zRequiredPhone })

/**
 * A member of the family, as the API takes it. Whenever the fields a check reads are valid, also while another field is
 * wrong: every missing field at once. Email and phone the domain checks, which knows whose card it is.
 */
export const memberSchema = memberFields
  // Only a young person can be the one with a condition (the composition counts them so).
  .refine(member => !member.health?.hasDisability || member.kind === 'young', {
    path: ['kind'],
    error: 'Solo un ragazzo o una ragazza può avere una patologia o disabilità indicata',
  })
  .refine(
    // Without `health` (no consent) the server knows whether a young person's card is the one with a condition.
    member =>
      !missingRelationship({ ...member, hasDisability: member.health?.hasDisability ?? member.kind === 'young' }),
    {
      path: ['relationship'],
      error: 'Scegli il legame di parentela',
      when: ({ value }) => relationshipFields.safeParse(value).success,
    },
  )
export type MemberInput = z.output<typeof memberSchema>

/** The form of a card that is not the holder's: with the email and phone of who signs alone. */
const otherMemberSchema = (['email', 'phone'] as const).reduce(
  (schema, field) =>
    schema.refine(
      member =>
        cardSigner({ ...member, holder: false, hasDisability: member.health?.hasDisability ?? false }) !== 'self' ||
        signerContactsSchema.shape[field].safeParse(member[field]).success,
      {
        path: [field],
        error: issue =>
          (issue.input as Partial<MemberInput> | undefined)?.[field]
            ? field === 'email'
              ? 'Indirizzo email non valido'
              : 'Numero di telefono non valido'
            : 'Campo obbligatorio: firma da sé la sua liberatoria',
        when: ({ value }) => signerFields.safeParse(value).success,
      },
    ),
  memberSchema,
)

/** The schema of the form of a card: the holder's asks no email nor phone, theirs are the account's and the family's. */
export function memberSchemaFor(holder: boolean) {
  return holder ? memberSchema : otherMemberSchema
}

export const NO_HEALTH: MemberHealth = { hasDisability: false, disability: null, info: null, answers: {} }

export function hasHealthData(health: MemberHealth): boolean {
  return (
    health.hasDisability || Boolean(health.disability) || Boolean(health.info) || Object.keys(health.answers).length > 0
  )
}

/** The names (never the values) of the health fields that differ: the data of `member.health_update`. */
export function healthChangedFields(before: MemberHealth, after: MemberHealth): string[] {
  return [
    ...(before.hasDisability !== after.hasDisability ? ['hasDisability'] : []),
    ...changedKeys(before.disability, after.disability),
    ...changedKeys(before.info, after.info).map(key => `info.${key}`),
    ...changedKeys(before.answers, after.answers).map(key => `answers.${key}`),
  ]
}

/** PUT /api/family/members/consent */
export const healthConsentSchema = z.object({ given: z.boolean() })

// ─── Personal documents ─────────────────────────────────────────────────────────────────────────────

/**
 * What a family uploads: the identity document of one of its members, the camp asks for no certificates (Nicola,
 * 04/12/2026). Those uploaded before stay where they are.
 */
export const ID_DOCUMENT_KINDS = ['Carta d’identità', 'Patente'] as const
export type IdDocumentKind = (typeof ID_DOCUMENT_KINDS)[number]

/** The fields that come with an upload (multipart): POST /api/family/documents. The server writes the title. */
export const familyDocumentSchema = z.object({
  kind: z.enum(ID_DOCUMENT_KINDS, { error: 'Scegli il documento' }),
  familyMemberId: z.uuid({ error: 'Scegli la persona' }),
})
export type FamilyDocumentInput = z.output<typeof familyDocumentSchema>

/**
 * A file chosen for a question of the card of a member (POST /api/family/members/file): the form of the card, the
 * member when the card is already there, and the first name typed, for the title of the document ({nome}).
 */
export const memberFileSchema = formFileSchema.extend({
  form: z.enum(MEMBER_FORMS, { error: 'Modulo non trovato' }),
  memberId: z.preprocess(blankAsMissing, zUuid.optional()),
  name: zText(100).optional(),
})
export type MemberFileInput = z.output<typeof memberFileSchema>

/** Documents that carry health data, uploaded before 04/12/2026 with the consent: withdrawing it deletes them. */
export const HEALTH_DOCUMENT_CATEGORIES: readonly PersonalDocumentCategory[] = ['medical_certificate', 'diagnosis']

// ─── Administration ─────────────────────────────────────────────────────────────────────────────────

export const FAMILY_LIST_SORTS = ['name', 'city', 'members', 'submittedAt'] as const
export type FamilyListSort = (typeof FAMILY_LIST_SORTS)[number]

/**
 * The families filter by the number of young people with a condition: at least one, more than one. No «none»
 * (asked on 16/11): a family without any does not get past the first confirmation of its data.
 */
export const DISABILITY_COUNT_FILTERS = [
  { value: 'yes', label: 'Almeno uno/a' },
  { value: 'many', label: 'Più di uno/a' },
] as const

/** The families filter by the age of the young people with a condition; `out` is outside GUEST_AGE. */
export const GUEST_AGE_FILTERS = [
  { value: 'children', label: `Da ${GUEST_AGE.min} a 10 anni`, min: GUEST_AGE.min, max: 10 },
  { value: 'preteens', label: 'Da 11 a 14 anni', min: 11, max: 14 },
  { value: 'teens', label: 'Da 15 a 18 anni', min: 15, max: 18 },
  { value: 'adults', label: `Da 19 a ${GUEST_AGE.max} anni`, min: 19, max: GUEST_AGE.max },
  { value: 'out', label: `Nessuno nella fascia (meno di ${GUEST_AGE.min} o più di ${GUEST_AGE.max})` },
] as const

/** The families filter by where they live (campStay); `unknown` is a residence that does not say it, to correct. */
export const FAMILY_STAY_FILTERS = [
  { value: 'day', label: `Diurne (entro ${DAY_FAMILY_KM} km)` },
  { value: 'residential', label: `Residenziali (oltre ${DAY_FAMILY_KM} km)` },
  { value: 'unknown', label: 'Da verificare (città mancante o non riconosciuta)' },
] as const satisfies readonly { value: FamilyStay | 'unknown'; label: string }[]

/** The members filter stops here: the last choice is «6 o più». */
export const MEMBERS_FILTER_MAX = 6

/** GET /api/admin/families, and its export. */
export const adminFamilyListQuerySchema = zListQuery
  .extend({
    formStatus: z.enum(FAMILY_FORM_STATUSES).optional(),
    province: z.string().trim().toUpperCase().max(40).optional(),
    region: zRegion.optional(),
    /** How many young people with a condition (the list shows only their ages). */
    disability: z.enum(DISABILITY_COUNT_FILTERS.map(filter => filter.value)).optional(),
    /** A type of condition («Tipologia»): health data, so the filter is audited and the list never shows it. */
    condition: z.string().trim().min(1).max(160).optional(),
    /** «Risposta della scheda» of a young person with a condition: health data too, audited and never shown. */
    ...answerFilterShape,
    /** Whether the family comes for the day or sleeps at the camp (campStay). */
    stay: z.enum(FAMILY_STAY_FILTERS.map(filter => filter.value)).optional(),
    ageRange: z.enum(GUEST_AGE_FILTERS.map(filter => filter.value)).optional(),
    /** Members of the family; MEMBERS_FILTER_MAX means that many or more. */
    members: z.coerce.number().int().min(1).max(MEMBERS_FILTER_MAX).optional(),
    /**
     * Tags of `family_tags`, separated by commas, all holding together: an id for the families that have it,
     * `!` and its id for those that do not (without «Venuta» and without «Inserita»: the new families).
     */
    tag: z
      .string()
      .transform(value => value.split(','))
      .pipe(z.array(z.string().regex(/^!?[0-9a-f-]{36}$/i)).max(500))
      .optional(),
    sort: z.enum(FAMILY_LIST_SORTS).default('name'),
    order: z.enum(['asc', 'desc']).default('asc'),
  })
  .refine(query => !isHalfAnswerFilter(query), HALF_ANSWER_FILTER)
export type AdminFamilyListQuery = z.output<typeof adminFamilyListQuerySchema>

/** The filters of the list that read health data, as the audit log records them; null when there is none. */
export function familyHealthFilter({ condition, question, answer }: AdminFamilyListQuery) {
  return condition || question ? { ...(condition && { condition }), ...(question && { question, answer }) } : null
}

/** The questions of the card of a young person with a condition the list filters by: but for «Tipologia», a filter of its own. */
export const cardFilterQuestions = (sections: readonly FormSection[]): FormQuestion[] =>
  formQuestions(sections).filter(question => takesAnswer(question) && question.id !== 'conditions')

/** GET /api/admin/families/export: the families of the list with its filters and order, as Excel or PDF. */
export const adminFamilyExportQuerySchema = adminFamilyListQuerySchema.safeExtend({ format: zExportFormat })

/** The most tags a family can have. */
const FAMILY_TAGS_MAX = 20

/** PUT /api/admin/families/:id/tags: tags of `family_tags`, never shown to the family. */
export const familyTagsSchema = z.object({ tags: z.array(zUuid).max(FAMILY_TAGS_MAX) })

/** POST /api/admin/families/tags, PUT /api/admin/families/tags/:id: a tag of the families. */
export const familyTagInputSchema = tagInputSchema
export type FamilyTagInput = TagInput

/** PUT /api/admin/families/:id/notes */
export const adminNotesSchema = z.object({ adminNotes: zText(5000) })

/** PUT /api/admin/families/:id/members/:memberId/referent: the camp says who the referents are, never the family. */
export const memberReferentSchema = z.object({ isReferent: z.boolean() })
