// The forms the administration builds: those the families fill in (docs/spec.md 3.8: family data, the card of each kind
// of member, end-of-session questionnaire) and the personal sheet of each team (3.4: staff, v-team). One shape for all
// (shared/content/forms.ts has them).
import type { FormFileCategory, FormQuestionType, FormRuleOp } from '../utils/constants'
import type { FileDto } from './api'

/**
 * An answer to a question, whatever its kind: a choice is the id of its option (or OTHER + a text), a file the id of
 * the personal document it became.
 */
export type FormAnswer = string | string[] | boolean | number | null
/** Answers by question id. */
export type FormAnswers = Record<string, FormAnswer>
/** The files the answers to file questions point to, by the id of their document (server/domain/form-files.ts). */
export type AnswerFiles = Record<string, FileDto>

/** The cards of the members, one form per group of the composition (compositionGroupOf): the family picks it. */
export const MEMBER_FORMS = ['adults', 'youngWithCondition', 'youngWithoutCondition'] as const
export type MemberFormKey = (typeof MEMBER_FORMS)[number]
/** Something for each of them. */
export const byMemberForm = <T>(of: (key: MemberFormKey) => T): Record<MemberFormKey, T> => ({
  adults: of('adults'),
  youngWithCondition: of('youngWithCondition'),
  youngWithoutCondition: of('youngWithoutCondition'),
})
/** The forms of the families (/admin/moduli). */
export const FAMILY_FORMS = ['family', ...MEMBER_FORMS, 'feedback'] as const
/** All of them: the families' and the sheets of the teams, by the id of the team. */
/** Whether a form is of the families, not the sheet of a team. */
export const isFamilyForm = (key: FormKey): boolean => (FAMILY_FORMS as readonly FormKey[]).includes(key)
export const FORM_KEYS = [...FAMILY_FORMS, 'staff', 'volunteer'] as const
export type FormKey = (typeof FORM_KEYS)[number]
/** Whether a form is the card of a member. */
export const isMemberForm = (key: FormKey): key is MemberFormKey => (MEMBER_FORMS as readonly FormKey[]).includes(key)
/**
 * Whether a form can ask for a file: those about one person, the cards of the members and the sheets of the teams (not
 * the family data nor the questionnaire, nor the section of health data of a sheet).
 */
export const takesFiles = (key: FormKey): boolean => isMemberForm(key) || !isFamilyForm(key)

/** How a fixed field the administration chooses about is asked. */
export const FIELD_MODES = ['required', 'optional', 'off'] as const
export type FieldMode = (typeof FIELD_MODES)[number]

/** One comparison with the answer to another question (or to a field of the app, whose id starts with @). */
export interface FormRule {
  question: string
  op: FormRuleOp
  /** Option ids; 'true' or 'false' for a yes/no; one number for a number or a scale. */
  values?: string[]
}

/** When a section, a question or an option is shown: all the rules, or at least one. */
export interface FormCondition {
  match: 'all' | 'any'
  rules: FormRule[]
}

export interface FormOption {
  /** What the answers hold: it never changes, the label does. */
  id: string
  label: string
  /** What choosing it means, under the label. */
  description?: string
  /** «Nessuno»: the only answer of a multiple choice when chosen. */
  alone?: boolean
  /** How the canteen lists it (allergies and diets of the member cards). */
  canteen?: string
  showIf?: FormCondition
}

/** A link under a question, «Per maggiori info, clicca qui»: a page of the gestionale («/privacy») or any other. */
export interface FormLink {
  label: string
  url: string
}

export interface FormScale {
  min: number
  max: number
  minLabel?: string
  maxLabel?: string
}

export interface FormQuestion {
  id: string
  label: string
  type: FormQuestionType
  /** How the administration reads it, when the question is long. */
  short?: string
  help?: string
  link?: FormLink
  required?: boolean
  options?: FormOption[]
  /** A multiple choice in a menu, as a single one can be («dropdown»): «Menu a tendina», «Più risposte». */
  menu?: boolean
  /** A choice with «Altro» and a text of one's own. */
  other?: boolean
  /** The least and the most: of a number, or of the options picked in a multiple choice. */
  min?: number
  max?: number
  scale?: FormScale
  /** Of a file question: what the file becomes among the person's documents, with the question as its title. */
  document?: FormFileCategory
  showIf?: FormCondition
  /** Options taken out: the answers that chose them still read right (set by the server). */
  retiredOptions?: FormOption[]
  /** Of a question taken out: it was in the section of health data (set by the server). */
  reserved?: boolean
}

export interface FormSection {
  id: string
  title: string
  description?: string
  showIf?: FormCondition
  questions: FormQuestion[]
}

/** The text of a field the app needs (name, phone…): its label and help are the administration's. */
export interface FormText {
  label: string
  help?: string
}

/**
 * A form as the administration last saved it. `retired` keeps the questions taken out, so the records still
 * show what was answered; `texts` the words changed on the fields of the app and `fields` those asked otherwise
 * than usual, by field id.
 */
export interface FormContent {
  sections: FormSection[]
  retired: FormQuestion[]
  texts: Record<string, FormText>
  fields: Record<string, FieldMode>
}

/** What the app knows while a form is filled in, by the id of the source ('@kind'): conditions read it. */
export type FormContext = Readonly<FormAnswers>

/** A form with its revision, for the editor (GET /api/admin/forms/:key). */
export interface FormDto {
  key: FormKey
  content: FormContent
  /** 0 while the form is still the starting one of the code. */
  revision: number
  updatedAt: string | null
  updatedByName: string | null
}

/** What the family or the person fills in, with the revision it comes from. */
export type FormView = Pick<FormContent, 'sections' | 'texts' | 'fields'> & Pick<FormDto, 'revision'>

/** GET /api/admin/forms: the forms, without their questions. */
export interface FormListItem {
  key: FormKey
  questions: number
  conditional: number
  updatedAt: string | null
  updatedByName: string | null
}
