// The starting form of the personal sheet (/staff/scheda) of each team (docs/spec.md 3.4): the questions after the
// personal data, which the administration changes from /admin/staff/modulo and /admin/v-team/modulo
// (server/domain/questionnaires.ts). The last section is health data: behind the person's consent, never required,
// never in the PDF of the sheet. Values are stored by key: a label can change, a key cannot.
import type { NonFoodAllergies, UsefulInfo } from '../types/domain'
import type { FormAnswers, FormQuestion, FormSection } from '../types/forms'
import { SHIRT_SIZES } from '../utils/constants'
import { OTHER, isAnswered } from '../utils/forms'
import { ALLERGIES, DIETS, HEALTH_LABELS, NON_FOOD_ALLERGIES, formOptions } from './member-form'

/** The section of the sheet behind the consent to health data: the last one, always there. */
export const HEALTH_SECTION = 'health'
/** The section the form starts with: the PDF of the sheet has its own title for it. */
export const COLLABORATION_SECTION = 'collaboration'
/** All but the health one: what they ask goes in the PDF of the sheet. */
export const openSections = (sections: readonly FormSection[]): FormSection[] =>
  sections.filter(section => section.id !== HEALTH_SECTION)

export const SHIRT_SIZE: FormQuestion = {
  id: 'shirtSize',
  label: 'Qual è la taglia che ti senti più comoda?',
  short: 'Taglia della maglietta',
  help: 'Ci occorre per preparare la tua divisa.',
  type: 'select',
  required: true,
  options: SHIRT_SIZES.map(size => ({ id: size, label: size })),
}
/** The contract formula: the staff's alone, never read by the training area (docs/spec.md 3.18). */
export const CONTRACT_QUESTION = 'contractType'
const CONTRACT_TYPE: FormQuestion = {
  id: CONTRACT_QUESTION,
  label: 'Formula contrattuale',
  type: 'select',
  required: true,
  options: [
    { id: 'vat_number', label: 'Ho partita IVA' },
    { id: 'occasional', label: 'Collaborazione occasionale' },
  ],
}

const HEALTH: FormSection = {
  id: HEALTH_SECTION,
  title: 'Allergie e altre informazioni',
  description:
    'Allergie, intolleranze e preferenze alimentari arrivano con il tuo nome a chi prepara i pasti delle sessioni a cui partecipi. Le altre informazioni le leggono solo gli organizzatori del camp e non finiscono mai nel PDF della scheda.',
  questions: [
    {
      id: 'allergies',
      label: 'Hai intolleranze o allergie alimentari?',
      short: HEALTH_LABELS.foodAllergies,
      type: 'multiselect',
      options: formOptions(ALLERGIES),
      other: true,
    },
    {
      id: 'diet',
      label: 'Hai preferenze alimentari?',
      short: HEALTH_LABELS.diet,
      type: 'select',
      options: formOptions(DIETS),
    },
    {
      id: 'nonFoodAllergies',
      label: 'Hai altre allergie o intolleranze non alimentari da segnalare?',
      short: HEALTH_LABELS.nonFoodAllergies,
      type: 'multiselect',
      options: formOptions(NON_FOOD_ALLERGIES),
      other: true,
    },
    {
      id: 'otherInfo',
      label: 'Hai altre info da segnalare?',
      short: HEALTH_LABELS.staffOther,
      type: 'textarea',
      help: 'Per esempio daltonismo, discalculia, disgrafia: quello che ci aiuta a rendere la tua esperienza al camp più accogliente.',
    },
  ],
}

const sheetSections = (questions: FormQuestion[]): FormSection[] => [
  { id: COLLABORATION_SECTION, title: 'Info utili per la nostra collaborazione', questions },
  HEALTH,
]
export const STAFF_FORM_SECTIONS = sheetSections([SHIRT_SIZE, CONTRACT_TYPE])
/** The v-team volunteers: no contract formula. */
export const VOLUNTEER_FORM_SECTIONS = sheetSections([SHIRT_SIZE])

// ─── Where the answers are stored ──────────────────────────────────────────────────────────────────

/** The answers of a sheet where they are stored: the columns that came before the form, and one for the rest. */
export interface SheetAnswerColumns {
  shirtSize: string | null
  contractType: string | null
  formAnswers: FormAnswers
}
/** The health answers: the food ones where the canteen reads them, the «Altro» of the allergies as their notes. */
export interface HealthAnswerColumns {
  usefulInfo: UsefulInfo | null
  nonFoodAllergies: NonFoodAllergies | null
  otherInfo: string | null
  healthAnswers: FormAnswers
}

const answered = (answers: FormAnswers): FormAnswers =>
  Object.fromEntries(Object.entries(answers).filter(([, value]) => isAnswered(value)))
const choices = (ids: readonly string[] = [], other?: string): string[] => [...ids, ...(other ? [OTHER + other] : [])]
const isOther = (value: string) => value.startsWith(OTHER)
const listOf = (value: FormAnswers[string] | undefined): string[] =>
  Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : []
const textOf = (value: FormAnswers[string] | undefined) => (typeof value === 'string' && value ? value : null)
/** The options picked and what was written in «Altro». */
function picked(value: FormAnswers[string] | undefined) {
  const list = listOf(value)
  const ids = list.filter(item => !isOther(item))
  const other = list.find(isOther)?.slice(OTHER.length)
  return { ids: ids.length ? ids : undefined, other: other || undefined }
}

export function joinSheetAnswers({ shirtSize, contractType, formAnswers }: SheetAnswerColumns): FormAnswers {
  return answered({ ...formAnswers, shirtSize, contractType })
}
export function splitSheetAnswers({ shirtSize, contractType, ...formAnswers }: FormAnswers): SheetAnswerColumns {
  return { shirtSize: textOf(shirtSize), contractType: textOf(contractType), formAnswers }
}

export function joinHealthAnswers(stored: HealthAnswerColumns): FormAnswers {
  const { usefulInfo, nonFoodAllergies, otherInfo, healthAnswers } = stored
  return answered({
    ...healthAnswers,
    allergies: choices(usefulInfo?.allergies, usefulInfo?.notes),
    diet: usefulInfo?.diet ?? null,
    nonFoodAllergies: choices(nonFoodAllergies?.allergies, nonFoodAllergies?.other),
    otherInfo,
  })
}
export function splitHealthAnswers(answers: FormAnswers): HealthAnswerColumns {
  const { allergies, diet, nonFoodAllergies, otherInfo, ...healthAnswers } = answers
  const food = picked(allergies)
  const info: UsefulInfo = {
    ...(food.ids ? { allergies: food.ids } : {}),
    ...(textOf(diet) ? { diet: textOf(diet)! } : {}),
    ...(food.other ? { notes: food.other } : {}),
  }
  const others = picked(nonFoodAllergies)
  const nonFood: NonFoodAllergies = {
    ...(others.ids ? { allergies: others.ids } : {}),
    ...(others.other ? { other: others.other } : {}),
  }
  return {
    usefulInfo: Object.keys(info).length ? info : null,
    nonFoodAllergies: Object.keys(nonFood).length ? nonFood : null,
    otherInfo: textOf(otherInfo),
    healthAnswers,
  }
}
