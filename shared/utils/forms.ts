// The rules of the forms the administration builds (shared/types/forms.ts): which questions show given the
// answers, which answers are right, how they read. Pure functions, used by the pages and by the server.
import type { FileDto } from '../types/api'
import type {
  AnswerFiles,
  FormAnswer,
  FormAnswers,
  FormCondition,
  FormContent,
  FormContext,
  FormOption,
  FormQuestion,
  FormRule,
  FormSection,
} from '../types/forms'
import type { FormFileCategory, FormQuestionType, FormRuleOp } from './constants'
import { isIsoDay } from './dates'
import { formatDay } from './format'
import { sameContent, storable } from './plain'

/** The answer «Altro» of a choice: this, then what was written. */
export const OTHER = 'other:'
export const OTHER_LABEL = 'Altro'

export const TEXT_MAX = { text: 300, textarea: 4000, other: 1000 } as const

export const hasOptions = (type: FormQuestionType): boolean =>
  type === 'select' || type === 'dropdown' || type === 'multiselect'
/** A text to read: nothing to answer. */
export const takesAnswer = (question: Pick<FormQuestion, 'type'>): boolean => question.type !== 'info'

export function formQuestions(sections: readonly FormSection[]): FormQuestion[] {
  return sections.flatMap(section => section.questions)
}
export const questionIds = (sections: readonly FormSection[]): Set<string> =>
  new Set(formQuestions(sections).map(question => question.id))
/** The questions of a form not among those shown (visibleSections): their conditions say no. */
export function hiddenQuestionIds(sections: readonly FormSection[], visible: readonly FormSection[]): string[] {
  const shown = questionIds(visible)
  return [...questionIds(sections)].filter(id => !shown.has(id))
}

/** The options of a question, those taken out too: an answer may still hold them. */
export const everyOption = (question?: Pick<FormQuestion, 'options' | 'retiredOptions'>): FormOption[] => [
  ...(question?.options ?? []),
  ...(question?.retiredOptions ?? []),
]

/** The kinds of answer that read each other's answers: changing one into another keeps those given. */
const TYPE_FAMILIES: readonly (readonly FormQuestionType[])[] = [
  ['text', 'textarea'],
  ['select', 'dropdown', 'multiselect'],
]
/** Whether the answers given to `from` still read right as answers to `to` (a 4 out of 5 is not a 4 out of 10). */
export function keepsAnswers(
  from: Pick<FormQuestion, 'type' | 'scale'>,
  to: Pick<FormQuestion, 'type' | 'scale'>,
): boolean {
  // A text to read was never answered.
  if (from.type === 'info') return true
  if (from.type === 'scale' && to.type === 'scale') {
    const [a, b] = [scaleOf(from), scaleOf(to)]
    return a.min === b.min && a.max === b.max
  }
  return from.type === to.type || TYPE_FAMILIES.some(family => family.includes(from.type) && family.includes(to.type))
}

/** Two options the families read as the same. */
export const sameLabel = (a: Pick<FormOption, 'label'>, b: Pick<FormOption, 'label'>) =>
  a.label.trim().toLocaleLowerCase('it') === b.label.trim().toLocaleLowerCase('it')

/**
 * The option with the name another one still there had `before`, or has in `known` (the code's), and that was never its
 * own: renamed, or new. An answer keeps the id of its option: with the names exchanged it would say something else, to
 * the families and to what the code reads of it.
 */
export function renamedAsAnother(
  options: readonly FormOption[],
  before: readonly FormOption[],
  known: readonly FormOption[] = [],
): FormOption | undefined {
  const here = new Set(options.map(option => option.id))
  const names = [...before, ...known].filter(name => here.has(name.id))
  return options.find(option => {
    const same = names.filter(name => sameLabel(name, option))
    return same.length > 0 && !same.some(name => name.id === option.id)
  })
}

/** True when a question has an answer (a ticked "no" counts, an empty text does not). */
export function isAnswered(value: FormAnswer | undefined): boolean {
  if (value === undefined || value === null) return false
  if (typeof value === 'string') return value.trim() !== ''
  if (Array.isArray(value)) return value.length > 0
  return true
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
/** The answer to a file question: the id of the personal document the file became (server/domain/form-files.ts). */
const DOCUMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isDocumentId = (value: unknown): value is string => typeof value === 'string' && DOCUMENT_ID.test(value)

/** The stored answer as the question takes it now; undefined when it does not fit any more. */
export function fitAnswer(question: FormQuestion, value: FormAnswer | undefined): FormAnswer | undefined {
  const known = (id: unknown): id is string =>
    typeof id === 'string' &&
    (question.options?.some(option => option.id === id) || (!!question.other && id.startsWith(OTHER)))
  switch (question.type) {
    case 'info':
      return undefined
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined
    case 'number':
      return typeof value === 'number' ? value : undefined
    case 'file':
      return isDocumentId(value) ? value : undefined
    case 'scale': {
      const { min, max } = scaleOf(question)
      return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined
    }
    case 'select':
    case 'dropdown': {
      const one = Array.isArray(value) && value.length === 1 ? value[0] : value
      return known(one) ? one : undefined
    }
    case 'multiselect': {
      const list = Array.isArray(value) ? value : [value]
      // In the order of the options, «Altro» last, each once.
      const picked = (question.options ?? []).map(option => option.id).filter(id => list.includes(id))
      const other = list.find(id => typeof id === 'string' && id.startsWith(OTHER) && known(id))
      const all = other ? [...picked, other as string] : picked
      return all.length || Array.isArray(value) ? all : undefined
    }
    default:
      return typeof value === 'string' ? value : undefined
  }
}

export function scaleOf(question: Pick<FormQuestion, 'scale'>): { min: number; max: number } {
  return question.scale ?? { min: 1, max: 5 }
}

/** The stored answers that still fit the questions, as the family's form shows them. */
export function fitAnswers(answers: FormAnswers, questions: readonly FormQuestion[]): FormAnswers {
  const fit: FormAnswers = {}
  for (const question of questions) {
    const value = fitAnswer(question, ownAnswer(answers, question.id))
    if (value !== undefined) fit[question.id] = value
  }
  return fit
}

const ownAnswer = (answers: FormAnswers, id: string) => (Object.hasOwn(answers, id) ? answers[id] : undefined)

// ─── Conditions ────────────────────────────────────────────────────────────────────────────────────

/** What a rule compares with: every answer as a list of texts. */
function asValues(value: FormAnswer | undefined): string[] {
  if (!isAnswered(value)) return []
  const list = Array.isArray(value) ? value : [String(value)]
  return list.map(item => (item.startsWith(OTHER) ? OTHER : item))
}

function ruleMet(rule: FormRule, known: FormContext): boolean {
  const value = Object.hasOwn(known, rule.question) ? known[rule.question] : undefined
  const given = asValues(value)
  const wanted = rule.values ?? []
  switch (rule.op) {
    case 'answered':
      return given.length > 0
    case 'empty':
      return given.length === 0
    case 'is':
      return given.some(item => wanted.includes(item))
    case 'not':
      return given.length > 0 && !given.some(item => wanted.includes(item))
    case 'atLeast':
      return given.length > 0 && Number(value) >= Number(wanted[0])
    case 'atMost':
      return given.length > 0 && Number(value) <= Number(wanted[0])
  }
}

export function conditionMet(condition: FormCondition | undefined, known: FormContext): boolean {
  if (!condition?.rules.length) return true
  return condition.match === 'any'
    ? condition.rules.some(rule => ruleMet(rule, known))
    : condition.rules.every(rule => ruleMet(rule, known))
}

/**
 * The sections, questions and options to show for these answers, in order: a condition reads what comes
 * before it, and the answer to a hidden question counts as not given. A section left without questions and a
 * choice left without options do not show.
 */
export function visibleSections(
  sections: readonly FormSection[],
  answers: FormAnswers,
  context: FormContext = {},
): FormSection[] {
  const known: FormAnswers = { ...context }
  return sections.flatMap(section => {
    if (!conditionMet(section.showIf, known)) return []
    const questions = section.questions.flatMap(question => {
      if (!conditionMet(question.showIf, known)) return []
      const options = question.options?.filter(option => conditionMet(option.showIf, known))
      if (options && !options.length && !question.other && hasOptions(question.type)) return []
      const shown = options && options.length !== question.options!.length ? { ...question, options } : question
      const value = fitAnswer(shown, ownAnswer(answers, question.id))
      if (value !== undefined) known[question.id] = value
      return [shown]
    })
    return questions.length ? [{ ...section, questions }] : []
  })
}

/** The comparisons a question takes, by its kind of answer: a text, a date or a file has one, or not. */
export function opsFor(type: FormQuestionType): readonly FormRuleOp[] {
  if (hasOptions(type) || type === 'boolean') return ['is', 'not', 'answered', 'empty']
  if (type === 'number' || type === 'scale') return ['is', 'atLeast', 'atMost', 'answered', 'empty']
  return ['answered', 'empty']
}
export const needsValues = (op: FormRuleOp): boolean => op !== 'answered' && op !== 'empty'
/** The rule a condition on a question starts with: «Sì», an answer to choose, an answer whatever it is. */
export function firstRule({ id, type }: Pick<FormQuestion, 'id' | 'type'>): FormRule {
  const op = opsFor(type)[0]!
  return needsValues(op) ? { question: id, op, values: type === 'boolean' ? ['true'] : [] } : { question: id, op }
}

/** The answers of `source` a rule can name, as id and label. */
export function ruleChoices(source: FormQuestion): { id: string; label: string }[] {
  if (source.type === 'boolean') {
    return [
      { id: 'true', label: 'Sì' },
      { id: 'false', label: 'No' },
    ]
  }
  const options = (source.options ?? []).map(({ id, label }) => ({ id, label }))
  return source.other ? [...options, { id: OTHER, label: OTHER_LABEL }] : options
}

/** A filter of the lists by an answer: a question of the form and one of its answerChoices. */
export interface AnswerFilter {
  question: string
  answer: string
}

/**
 * One choice of a filter of the lists by an answer (families, staff, v-team): `value` travels in the query string,
 * `rule` is what the answer has to meet.
 */
export interface AnswerChoice {
  value: string
  label: string
  rule: FormRule
}

/**
 * What such a filter can ask of a question: one of its answers (Sì, No, an option, «Altro») for a yes/no and a choice, and
 * for a choice an answer without that option too («Senza»: who answered, the rest is «Non ha risposto»); then, whatever
 * its kind, whether there is an answer. The rules are those of the form's conditions.
 */
export function answerChoices(question: FormQuestion): AnswerChoice[] {
  const choice = (value: string, label: string, rule: Omit<FormRule, 'question'>): AnswerChoice => ({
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

/**
 * Whether these answers meet a choice of the filter. «Non ha risposto» is only of who is asked the question (`asked`):
 * a condition can leave it out, or the form can be still to fill in.
 */
export const answerMatches = ({ rule }: AnswerChoice, answers: FormAnswers, asked: () => boolean): boolean =>
  conditionMet({ match: 'all', rules: [rule] }, answers) && (rule.op !== 'empty' || asked())

/** Why a rule does not work with `source` (the question it reads), or null. */
export function ruleProblem(rule: FormRule, source: FormQuestion | undefined): string | null {
  if (!source || !takesAnswer(source)) return 'la domanda da cui dipende non c’è, o viene dopo'
  if (!opsFor(source.type).includes(rule.op)) return `il confronto con «${source.label}» non vale più`
  if (!needsValues(rule.op)) return null
  if (source.type === 'number' || source.type === 'scale') {
    const [number] = rule.values ?? []
    return number && Number.isFinite(Number(number)) ? null : `scrivi con quale numero confrontare «${source.label}»`
  }
  if (!rule.values?.length) return `scegli con quale risposta di «${source.label}» confrontare`
  const choices = ruleChoices(source)
  return rule.values.every(value => choices.some(choice => choice.id === value))
    ? null
    : `una risposta di «${source.label}» non c’è più`
}

/**
 * Visits every condition of the form in order with the questions it can read: those of the app and those
 * before it. `visit` returns the condition to keep (or undefined for none).
 */
function mapConditions(
  sections: readonly FormSection[],
  sources: readonly FormQuestion[],
  visit: (condition: FormCondition, readable: Map<string, FormQuestion>, where: string) => FormCondition | undefined,
): FormSection[] {
  const readable = new Map(sources.map(source => [source.id, source]))
  const apply = <T extends { showIf?: FormCondition }>(item: T, where: string): T => {
    if (!item.showIf) return item
    const { showIf, ...rest } = item
    const kept = visit(showIf, readable, where)
    return (kept ? { ...rest, showIf: kept } : rest) as T
  }
  return sections.map(section => ({
    ...apply(section, `La sezione «${section.title}»`),
    questions: section.questions.map(question => {
      const next = apply(question, `La domanda «${question.label}»`)
      const options = next.options?.map(option => apply(option, `L’opzione «${option.label}» di «${question.label}»`))
      const result = options ? { ...next, options } : next
      readable.set(result.id, result)
      return result
    }),
  }))
}

/** What is wrong with the conditions of a form, one sentence each. */
export function conditionProblems(sections: readonly FormSection[], sources: readonly FormQuestion[]): string[] {
  const problems: string[] = []
  mapConditions(sections, sources, (condition, readable, where) => {
    for (const rule of condition.rules) {
      const problem = ruleProblem(rule, readable.get(rule.question))
      if (problem) problems.push(`${where}: ${problem}`)
    }
    return condition
  })
  return problems
}

/**
 * The form without the rules that no longer work (the question they read went away, or its options did),
 * and how many conditions changed. Rules that only come before their question stay: moving it fixes them.
 */
export function pruneConditions(
  sections: readonly FormSection[],
  sources: readonly FormQuestion[],
): { sections: FormSection[]; pruned: number } {
  const all = new Map([...sources, ...formQuestions(sections)].map(source => [source.id, source]))
  let pruned = 0
  const next = mapConditions(sections, sources, condition => {
    const rules = condition.rules.flatMap((rule): FormRule[] => {
      const source = all.get(rule.question)
      if (!source || !opsFor(source.type).includes(rule.op)) return []
      if (!needsValues(rule.op) || source.type === 'number' || source.type === 'scale') return [rule]
      const values = rule.values?.filter(value => ruleChoices(source).some(choice => choice.id === value)) ?? []
      if (values.length === (rule.values?.length ?? 0)) return [rule]
      return values.length ? [{ ...rule, values }] : []
    })
    if (rules.length === condition.rules.length && rules.every((rule, i) => rule === condition.rules[i])) {
      return condition
    }
    pruned++
    return rules.length ? { ...condition, rules } : undefined
  })
  return { sections: next, pruned }
}

/**
 * The form for people `known` says the same of (null: never an answer): without the rules on it, which are always or
 * never met, and without what they never show. The questions to `keep` stay, shown always.
 */
export function settleConditions(
  sections: readonly FormSection[],
  known: FormContext,
  keep: (question: FormQuestion) => boolean,
): FormSection[] {
  const settled: FormAnswers = { ...known }
  /** Whether the item can show, and what is left of its condition. */
  const settle = ({ match, rules }: FormCondition): { shows: boolean; showIf?: FormCondition } => {
    const isOpen = (rule: FormRule) => !Object.hasOwn(settled, rule.question)
    const open = rules.filter(isOpen)
    const met = rules.filter(rule => !isOpen(rule)).map(rule => ruleMet(rule, settled))
    // One rule met settles «any», one not met settles «all».
    const decisive = match === 'any'
    if (met.includes(decisive)) return { shows: decisive }
    if (open.length) return { shows: true, showIf: { match, rules: open } }
    return { shows: !decisive || !rules.length }
  }
  const apply = <T extends { showIf?: FormCondition }>(item: T): { shows: boolean; item: T } => {
    if (!item.showIf) return { shows: true, item }
    const { showIf, ...rest } = item
    const { shows, showIf: left } = settle(showIf)
    return { shows, item: (left ? { ...rest, showIf: left } : rest) as T }
  }
  return sections.flatMap(section => {
    const own = apply(section)
    const questions = section.questions.flatMap(question => {
      const { shows, item } = apply(question)
      if (!(own.shows && shows) && !keep(question)) {
        // Never asked: what depends on it reads no answer.
        settled[question.id] = null
        return []
      }
      if (!item.options) return [item]
      const options = item.options.map(apply).flatMap(option => (option.shows ? [option.item] : []))
      return [{ ...item, options }]
    })
    return questions.length ? [{ ...own.item, questions }] : []
  })
}

/** The conditions of a form, by what they show: a section, a question, an option. */
function conditionsOf(sections: readonly FormSection[]): Map<string, FormCondition | undefined> {
  return new Map(
    sections.flatMap(section => [
      [`section ${section.id}`, section.showIf] as const,
      ...section.questions.flatMap(question => [
        [`question ${question.id}`, question.showIf] as const,
        ...(question.options ?? []).map(option => [`option ${question.id} ${option.id}`, option.showIf] as const),
      ]),
    ]),
  )
}

/**
 * The form with the conditions `after` lost or changed since `before` as they were, where nobody changed them
 * meanwhile: a question put back finds again what depended on it.
 */
export function restoreConditions(
  sections: readonly FormSection[],
  before: readonly FormSection[],
  after: readonly FormSection[],
): FormSection[] {
  const [was, left] = [conditionsOf(before), conditionsOf(after)]
  const apply = <T extends { showIf?: FormCondition }>(item: T, key: string): T => {
    const { showIf, ...rest } = item
    if (!was.get(key) || sameContent(was.get(key), left.get(key)) || !sameContent(showIf, left.get(key))) return item
    return { ...rest, showIf: was.get(key) } as T
  }
  return sections.map(section => ({
    ...apply(section, `section ${section.id}`),
    questions: section.questions.map(question => {
      const next = apply(question, `question ${question.id}`)
      if (!next.options) return next
      const options = next.options.map(option => apply(option, `option ${question.id} ${option.id}`))
      return { ...next, options }
    }),
  }))
}

/** The form with the conditions that read question `from` reading `to` in its place. */
export function renameSource(sections: readonly FormSection[], from: string, to: string): FormSection[] {
  return mapConditions(sections, [], condition => ({
    ...condition,
    rules: condition.rules.map(rule => (rule.question === from ? { ...rule, question: to } : rule)),
  }))
}

/** The questions, sections and options whose condition reads question `id`. */
export function dependantsOf(id: string, sections: readonly FormSection[]): number {
  let count = 0
  mapConditions(sections, [], condition => {
    if (condition.rules.some(rule => rule.question === id)) count++
    return condition
  })
  return count
}

/** «Avete un cane?» è «Sì» e «Adulti» almeno 2. */
export function conditionText(condition: FormCondition, sourceOf: (id: string) => FormQuestion | undefined): string {
  return condition.rules
    .map(rule => {
      const source = sourceOf(rule.question)
      const label = `«${source?.short ?? source?.label ?? 'domanda tolta'}»`
      const choices = source ? ruleChoices(source) : []
      const named = (rule.values ?? []).map(value => {
        const choice = choices.find(item => item.id === value)
        return choice ? `«${choice.label}»` : value
      })
      switch (rule.op) {
        case 'answered':
          return `${label} ha una risposta`
        case 'empty':
          return `${label} non ha risposta`
        case 'is':
          return `${label} è ${named.join(' o ')}`
        case 'not':
          return `${label} non è ${named.join(' né ')}`
        case 'atLeast':
          return `${label} è almeno ${named[0]}`
        case 'atMost':
          return `${label} è al massimo ${named[0]}`
      }
    })
    .join(condition.match === 'any' ? ' oppure ' : ' e ')
}

// ─── Answers ───────────────────────────────────────────────────────────────────────────────────────

/** How many options go together: those that stand alone do not, «Altro» does. */
export const pickable = ({ options, other }: Pick<FormQuestion, 'options' | 'other'>): number =>
  (options ?? []).filter(option => !option.alone).length + (other ? 1 : 0)

/** The least and the most to pick: the least is never more than the options shown, conditions hide some. */
export function pickLimits(question: FormQuestion): { min?: number; max?: number } {
  const { min, max } = question
  return {
    ...(min !== undefined ? { min: Math.min(min, pickable(question)) } : {}),
    ...(max !== undefined ? { max } : {}),
  }
}

/** Why an answer is wrong (null when it is right): the message under the question. */
export function answerProblem(question: FormQuestion, value: FormAnswer): string | null {
  const INVALID = 'Risposta non valida'
  switch (question.type) {
    case 'info':
      return null
    case 'text':
    case 'textarea': {
      if (typeof value !== 'string') return INVALID
      const max = TEXT_MAX[question.type]
      return value.trim().length > max ? `Al massimo ${max} caratteri` : null
    }
    case 'date':
      return typeof value === 'string' && isIsoDay(value) ? null : 'Data non valida'
    case 'time':
      return typeof value === 'string' && TIME.test(value) ? null : 'Orario non valido'
    case 'boolean':
      return typeof value === 'boolean' ? null : INVALID
    // Whose document it is, and of which question, the server checks (server/domain/form-files.ts).
    case 'file':
      return isDocumentId(value) ? null : 'Carica di nuovo il file'
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'Scrivi un numero'
      if (question.min !== undefined && value < question.min) return `Almeno ${question.min}`
      if (question.max !== undefined && value > question.max) return `Al massimo ${question.max}`
      return null
    }
    case 'scale':
      return fitAnswer(question, value) === undefined ? INVALID : null
    case 'select':
    case 'dropdown':
      if (typeof value !== 'string' || fitAnswer(question, value) === undefined) return INVALID
      return otherProblem(value)
    case 'multiselect': {
      if (!Array.isArray(value)) return INVALID
      if (value.some(item => fitAnswer({ ...question, type: 'select' }, item) === undefined)) return INVALID
      const other = value.map(otherProblem).find(Boolean)
      if (other) return other
      // As they are kept: each once, one «Altro» at most.
      const picked = (fitAnswer(question, value) as string[]).length
      const alone = question.options?.find(option => option.alone && value.includes(option.id))
      if (alone && picked > 1) return `«${alone.label}» va scelto da solo`
      const { min } = pickLimits(question)
      if (!alone && min !== undefined && picked < min) return `Scegline almeno ${min}`
      if (question.max !== undefined && picked > question.max) return `Scegline al massimo ${question.max}`
      return null
    }
  }
}

function otherProblem(value: string): string | null {
  if (!value.startsWith(OTHER)) return null
  const text = value.slice(OTHER.length).trim()
  if (!text) return `Scrivi la risposta accanto a «${OTHER_LABEL}»`
  return text.length > TEXT_MAX.other ? `Al massimo ${TEXT_MAX.other} caratteri` : null
}

export interface AnswerProblem {
  question: FormQuestion
  message: string
}

/**
 * The answers worth keeping: those to `questions` (the ones shown), checked, texts trimmed, choices in the
 * order of the options, empty ones dropped. `invalid` lists the wrong ones.
 */
export function normalizeFormAnswers(
  answers: FormAnswers,
  questions: readonly FormQuestion[],
): { answers: FormAnswers; invalid: AnswerProblem[] } {
  const clean: FormAnswers = {}
  const invalid: AnswerProblem[] = []
  for (const question of questions) {
    const value = ownAnswer(answers, question.id)
    if (!takesAnswer(question) || value === undefined || !isAnswered(value)) continue
    const message = answerProblem(question, value!)
    if (message) invalid.push({ question, message })
    else clean[question.id] = trimmed(fitAnswer(question, value)!)
  }
  return { answers: clean, invalid }
}

function trimmed(value: FormAnswer): FormAnswer {
  const one = (text: string) => {
    const kept = storable(text)
    return kept.startsWith(OTHER) ? OTHER + kept.slice(OTHER.length).trim() : kept.trim()
  }
  if (typeof value === 'string') return one(value)
  return Array.isArray(value) ? value.map(one) : value
}

/** Stored answers as a save would keep them: those that still fit, normalized. */
export const keptAnswers = (answers: FormAnswers, questions: readonly FormQuestion[]): FormAnswers =>
  normalizeFormAnswers(fitAnswers(answers, questions), questions).answers

/** Required questions still without an answer. */
export function missingRequiredQuestions(answers: FormAnswers, questions: readonly FormQuestion[]): FormQuestion[] {
  return questions.filter(
    question => question.required && takesAnswer(question) && !isAnswered(ownAnswer(answers, question.id)),
  )
}

/** Everything wrong with the answers to the questions shown: missing ones and invalid ones. */
export function formProblems(answers: FormAnswers, questions: readonly FormQuestion[]): AnswerProblem[] {
  return [
    ...missingRequiredQuestions(answers, questions).map(question => ({
      question,
      message: 'Rispondi a questa domanda',
    })),
    ...normalizeFormAnswers(answers, questions).invalid,
  ]
}

/**
 * The required questions still to answer for someone who had already filled the form in, after the
 * administration changed it: new ones, ones made required, ones whose chosen option was taken out.
 */
export function questionsToAnswer(
  answers: FormAnswers,
  sections: readonly FormSection[],
  context: FormContext = {},
): number {
  const questions = formQuestions(visibleSections(sections, answers, context))
  return missingRequiredQuestions(fitAnswers(answers, questions), questions).length
}

/** The stored answers to the questions taken out of the form, which the administration still sees. */
export function retiredAnswers(answers: FormAnswers, retired: readonly FormQuestion[]): FormAnswers {
  return Object.fromEntries(
    retired.flatMap(question => (Object.hasOwn(answers, question.id) ? [[question.id, answers[question.id]!]] : [])),
  )
}

/** What the file of a question becomes among the person's documents: an attestato, unless the question says otherwise. */
export const fileCategoryOf = (question: Pick<FormQuestion, 'document'>): FormFileCategory =>
  question.document ?? 'certification'

/** The file of the answer to a file question, among those of the answers (server/domain/form-files.ts, answerFiles). */
export function answerFile(
  question: Pick<FormQuestion, 'type'>,
  value: FormAnswer | undefined,
  files: AnswerFiles,
): FileDto | undefined {
  return question.type === 'file' && typeof value === 'string' ? files[value] : undefined
}

/**
 * An answer as it reads: labels of the options (also of those taken out), Sì/No, dates in Italian; a file as uploaded,
 * with its name when `files` has it.
 */
export function displayAnswer(
  question: FormQuestion,
  value: FormAnswer | undefined,
  files: AnswerFiles = {},
): string | null {
  if (value === undefined || value === null || !isAnswered(value)) return null
  if (question.type === 'file') {
    const name = answerFile(question, value, files)?.originalName
    return name ? `File caricato: ${name}` : 'File caricato'
  }
  if (typeof value === 'boolean') return value ? 'Sì' : 'No'
  if (typeof value === 'number') {
    return question.type === 'scale' ? `${value} su ${scaleOf(question).max}` : String(value)
  }
  if (Array.isArray(value)) return value.map(item => optionLabel(question, item)).join(', ')
  if (question.type === 'date' && isIsoDay(value)) return formatDay(value)
  return hasOptions(question.type) ? optionLabel(question, value) : value
}

/** The label of a chosen option; one unknown (an old answer) shows as it is. */
export function optionLabel(question: Pick<FormQuestion, 'options' | 'retiredOptions'>, id: string): string {
  if (id.startsWith(OTHER)) return `${OTHER_LABEL}: ${id.slice(OTHER.length)}`
  const option = everyOption(question).find(item => item.id === id)
  return option?.label ?? id
}

// ─── Saved forms ───────────────────────────────────────────────────────────────────────────────────

/** A saved form as it was before options had an id: an option was its text, which its answers hold. */
type LegacyQuestion = Omit<FormQuestion, 'options'> & { options?: (string | FormOption)[] }

function upgradeQuestion(question: LegacyQuestion): FormQuestion {
  const { options, ...rest } = question
  if (!options) return rest
  return { ...rest, options: options.map(option => (typeof option === 'string' ? optionOf(option) : option)) }
}

/** An option whose id is its own text. */
export const optionOf = (label: string): FormOption => ({ id: label, label })

export function upgradeContent(content: {
  sections: (Omit<FormSection, 'questions'> & { questions: LegacyQuestion[] })[]
  retired: LegacyQuestion[]
  texts?: FormContent['texts']
  fields?: FormContent['fields']
}): FormContent {
  return {
    sections: content.sections.map(section => ({ ...section, questions: section.questions.map(upgradeQuestion) })),
    retired: content.retired.map(upgradeQuestion),
    texts: content.texts ?? {},
    fields: content.fields ?? {},
  }
}
