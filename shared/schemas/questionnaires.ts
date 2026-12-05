// The forms as the administration builds them (/admin/moduli, /admin/staff/modulo): one question (the
// screen of the editor) and the whole form (PUT /api/admin/forms/:key). The rules that need the form already
// saved (questions the code reads, kinds of answer) are in server/domain/questionnaires.ts.
import { z } from 'zod'
import { FORMS, formSources } from '../content/forms'
import {
  FIELD_MODES,
  FORM_KEYS,
  isFamilyForm,
  isMemberForm,
  type FormCondition,
  type FormKey,
  type FormOption,
  type FormQuestion,
} from '../types/forms'
import { FORM_FILE_CATEGORIES, FORM_QUESTION_TYPES, FORM_RULE_OPS } from '../utils/constants'
import { OTHER, conditionProblems, fileCategoryOf, hasOptions, needsValues, pickable, sameLabel } from '../utils/forms'
import { zRequiredText, zText, zWebAddress } from './common'

export const MAX_FORM_SECTIONS = 20
export const MAX_FORM_QUESTIONS = 100
export const MAX_QUESTION_OPTIONS = 50
export const MAX_CONDITION_RULES = 8
export const OPTION_MAX = 160
/** A scale goes from 0 or 1 to at most this. */
export const SCALE_MAX = 10

export const formKeySchema = z.enum(FORM_KEYS, { error: 'Modulo non trovato' })

/** The answers to a form, as they travel: which ones are right, the form says (shared/utils/forms.ts). */
export const zFormAnswers = z.record(
  z.string().max(80),
  z.union([z.string().max(5000), z.array(z.string().max(1200)).max(80), z.boolean(), z.number(), z.null()]),
)

/**
 * Ids of sections and questions: made by the editor, never shown; answers are stored under them, so never
 * a name objects already have ("constructor").
 */
const zFormId = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/, { error: 'Identificativo non valido' })
  .refine(id => !(id in Object.prototype), { error: 'Identificativo non valido' })

/** Options keep the id they were born with, which for the first ones is their first label. */
const zOptionId = z
  .string()
  .min(1)
  .max(OPTION_MAX)
  .refine(id => !id.startsWith(OTHER), { error: 'Identificativo non valido' })

const ruleSchema = z
  .object({
    question: z.string().min(1).max(60),
    op: z.enum(FORM_RULE_OPS),
    values: z.array(z.string().max(OPTION_MAX)).max(MAX_QUESTION_OPTIONS).optional(),
  })
  .transform(({ values, ...rule }) => (needsValues(rule.op) ? { ...rule, values: values ?? [] } : rule))

const conditionSchema = z
  .object({ match: z.enum(['all', 'any']), rules: z.array(ruleSchema).max(MAX_CONDITION_RULES) })
  // No rules is no condition.
  .transform((condition): FormCondition | undefined => (condition.rules.length ? condition : undefined))
  .optional()

const ADDRESS_HELP = 'Scrivi un indirizzo valido, per esempio /privacy o https://www.invictuscamp.it'
/** A page of the gestionale («/privacy», never «//altro.it») or a web address. */
const zPageAddress = z.union(
  [
    z
      .string()
      .trim()
      .regex(/^\/(?![/\\])[\w\-./?=&#%]*$/, { error: ADDRESS_HELP }),
    zWebAddress,
  ],
  { error: ADDRESS_HELP },
)

const linkSchema = z.object({ label: zRequiredText(160), url: zPageAddress })

const optionSchema = z
  .object({
    id: zOptionId,
    label: zRequiredText(OPTION_MAX),
    description: zText(500).optional(),
    alone: z.boolean().optional(),
    canteen: zText(80).optional(),
    showIf: conditionSchema,
  })
  .transform(({ description, alone, canteen, showIf, ...option }): FormOption => ({
    ...option,
    ...(description ? { description } : {}),
    ...(alone ? { alone: true } : {}),
    ...(canteen ? { canteen } : {}),
    ...(showIf ? { showIf } : {}),
  }))

const zLimit = z.number({ error: 'Scrivi un numero' }).min(-1_000_000).max(1_000_000)

export const formQuestionSchema = z
  .object({
    id: zFormId,
    label: zRequiredText(500),
    type: z.enum(FORM_QUESTION_TYPES),
    short: zText(120).optional(),
    help: zText(1000).optional(),
    link: linkSchema.optional(),
    required: z.boolean().optional(),
    options: z
      .array(optionSchema)
      .max(MAX_QUESTION_OPTIONS, { error: `Al massimo ${MAX_QUESTION_OPTIONS} opzioni` })
      .optional(),
    menu: z.boolean().optional(),
    other: z.boolean().optional(),
    min: zLimit.optional(),
    max: zLimit.optional(),
    scale: z
      .object({
        min: z.number().int().min(0).max(1),
        max: z.number().int().min(2).max(SCALE_MAX),
        minLabel: zText(60).optional(),
        maxLabel: zText(60).optional(),
      })
      .optional(),
    document: z.enum(FORM_FILE_CATEGORIES).optional(),
    showIf: conditionSchema,
  })
  .superRefine((question, ctx) => {
    const { min, max } = question
    if (hasOptions(question.type)) {
      const options = question.options ?? []
      if (!options.length || (options.length < 2 && !question.other)) {
        ctx.addIssue({
          code: 'custom',
          path: ['options'],
          message: `«${question.label}» ha bisogno di almeno due opzioni`,
        })
      }
      if (new Set(options.map(option => option.id)).size !== options.length) {
        ctx.addIssue({ code: 'custom', path: ['options'], message: 'Due opzioni hanno lo stesso identificativo' })
      }
      const twice = options.find((option, i) => options.findIndex(other => sameLabel(other, option)) !== i)
      if (twice) {
        ctx.addIssue({ code: 'custom', path: ['options'], message: `L’opzione «${twice.label}» compare due volte` })
      }
    }
    const limited = question.type === 'number' || question.type === 'multiselect'
    if (limited && min !== undefined && max !== undefined && min > max) {
      ctx.addIssue({ code: 'custom', path: ['max'], message: 'Il massimo è più piccolo del minimo' })
    }
    if (question.type === 'multiselect' && [min, max].some(n => n !== undefined && (!Number.isInteger(n) || n < 1))) {
      ctx.addIssue({ code: 'custom', path: ['min'], message: 'Il numero di scelte è intero, da 1 in su' })
    }
    if (question.type === 'multiselect' && min !== undefined) {
      const most = pickable(question)
      if (min > most)
        ctx.addIssue({ code: 'custom', path: ['min'], message: `Le opzioni da scegliere insieme sono solo ${most}` })
    }
  })
  // Stored without empty parts, and only with what its kind of answer uses.
  .transform((question): FormQuestion => {
    const { id, label, type, short, help, link, required, options, menu, other, min, max, scale, document, showIf } =
      question
    const limited = type === 'number' || type === 'multiselect'
    return {
      id,
      label,
      type,
      ...(short ? { short } : {}),
      ...(help ? { help } : {}),
      ...(link ? { link } : {}),
      ...(required && type !== 'info' ? { required: true } : {}),
      ...(hasOptions(type)
        ? { options: type === 'multiselect' ? options : options?.map(({ alone: _, ...option }) => option) }
        : {}),
      ...(type === 'multiselect' && menu ? { menu: true } : {}),
      ...(hasOptions(type) && other ? { other: true } : {}),
      ...(limited && min !== undefined ? { min } : {}),
      ...(limited && max !== undefined ? { max } : {}),
      ...(type === 'scale'
        ? {
            scale: {
              min: scale?.min ?? 1,
              max: scale?.max ?? 5,
              ...(scale?.minLabel ? { minLabel: scale.minLabel } : {}),
              ...(scale?.maxLabel ? { maxLabel: scale.maxLabel } : {}),
            },
          }
        : {}),
      ...(type === 'file' ? { document: fileCategoryOf({ document }) } : {}),
      ...(showIf ? { showIf } : {}),
    }
  })

const formSectionSchema = z
  .object({
    id: zFormId,
    title: zRequiredText(160),
    description: zText(1000).optional(),
    showIf: conditionSchema,
    questions: z.array(formQuestionSchema).max(MAX_FORM_QUESTIONS),
  })
  .transform(({ description, showIf, ...section }) => ({
    ...section,
    ...(description ? { description } : {}),
    ...(showIf ? { showIf } : {}),
  }))

const textSchema = z
  .object({ label: zRequiredText(1000), help: zText(1000).optional() })
  .transform(({ label, help }) => (help ? { label, help } : { label }))

/**
 * Why a file cannot be asked in this form, or in its section of health data (`reserved`), or null: only about one
 * person, the cards of the members and the sheets of the teams, never among the health data of a sheet (behind the
 * consent, never in its PDF).
 */
export function fileQuestionProblem(key: FormKey, reserved: boolean): string | null {
  if (isFamilyForm(key) && !isMemberForm(key)) {
    return 'si può chiedere solo nelle schede dei componenti, dello staff e del v-team'
  }
  return reserved ? 'non si può chiedere nella sezione dei dati sulla salute' : null
}

/** The text fields of a file chosen for a question (multipart, with the file): POST /api/staff/sheet/file. */
export const formFileSchema = z.object({ question: zFormId })

/** PUT /api/admin/forms/:key: the whole form, with the revision it was loaded at. */
export const formSaveSchema = z
  .object({
    key: formKeySchema,
    revision: z.number().int().min(0),
    sections: z
      .array(formSectionSchema)
      .min(1, { error: 'Il modulo ha bisogno di almeno una sezione' })
      .max(MAX_FORM_SECTIONS, { error: `Al massimo ${MAX_FORM_SECTIONS} sezioni` }),
    texts: z.record(z.string().max(40), textSchema).default({}),
    fields: z.record(z.string().max(40), z.enum(FIELD_MODES)).default({}),
  })
  .superRefine(({ key, sections, texts, fields }, ctx) => {
    const sectionIds = new Set<string>()
    const questionIds = new Set<string>()
    for (const section of sections) {
      if (sectionIds.has(section.id)) {
        ctx.addIssue({ code: 'custom', message: 'Due sezioni hanno lo stesso identificativo' })
      }
      sectionIds.add(section.id)
      if (!section.questions.length) {
        ctx.addIssue({
          code: 'custom',
          message: `La sezione «${section.title}» non ha domande: aggiungine una o togli la sezione`,
        })
      }
      for (const question of section.questions) {
        if (questionIds.has(question.id)) {
          ctx.addIssue({ code: 'custom', message: `La domanda «${question.label}» compare due volte` })
        }
        questionIds.add(question.id)
        if (question.type === 'file') {
          const problem = fileQuestionProblem(key, section.id === FORMS[key].reserved)
          if (problem) ctx.addIssue({ code: 'custom', message: `«${question.label}» chiede un file: ${problem}` })
        }
      }
    }
    if (questionIds.size > MAX_FORM_QUESTIONS) {
      ctx.addIssue({ code: 'custom', message: `Al massimo ${MAX_FORM_QUESTIONS} domande in tutto il modulo` })
    }
    for (const message of conditionProblems(sections, formSources(key, fields)))
      ctx.addIssue({ code: 'custom', message })
    if (Object.keys(texts).some(id => !FORMS[key].texts.some(text => text.id === id))) {
      ctx.addIssue({ code: 'custom', message: 'Un testo non è di questo modulo' })
    }
    if (Object.keys(fields).some(id => !FORMS[key].texts.some(text => text.id === id && text.mode))) {
      ctx.addIssue({ code: 'custom', message: 'Un campo non è di questo modulo' })
    }
    const { reserved } = FORMS[key]
    if (reserved && sections.at(-1)?.id !== reserved) {
      ctx.addIssue({ code: 'custom', message: 'La sezione con i dati sulla salute resta l’ultima del modulo' })
    }
  })
export type FormSaveInput = z.input<typeof formSaveSchema>
export type FormSaveValues = z.output<typeof formSaveSchema>
