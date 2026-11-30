// The starting forms of the members' cards (/famiglia/membri), behind the consent to health data (docs/spec.md,
// 3.8), one per group: «Informazioni utili» in all three (allergies, diet, notes: the canteen reads them) and, for
// the young person with a condition, the details as multiple choices, with the food selectivity as a text. The
// administration changes each from /admin/famiglie/moduli (server/domain/questionnaires.ts). Values are
// stored by key: a label can change, a key cannot. The lists of allergies and diets are also the staff's.
import type { DisabilityInfo, UsefulInfo } from '../types/domain'
import type { FormAnswers, FormOption, FormSection, MemberFormKey } from '../types/forms'

export interface Choice<K extends string = string> {
  value: K
  label: string
  /** «Nessun supporto», «Nessuna terapia»: the only answer when chosen. */
  exclusive?: boolean
}

/** The labels of the fields that are not lists of choices: the form and the views read them here. */
export const HEALTH_LABELS = {
  foodSelectivity: 'Selettività alimentare',
  notes: 'Altro da sapere',
  allergies: 'Allergie e intolleranze',
  diet: 'Preferenze alimentari',
  infoNotes: 'Altre note da segnalare',
  /** A staff member's allergies: the food ones (with «Altro», `notes`) and the others. */
  foodAllergies: 'Allergie e intolleranze alimentari',
  nonFoodAllergies: 'Allergie e intolleranze non alimentari',
  /** A staff member's details beyond allergies and diet (dyscalculia, colour blindness…). */
  staffOther: 'Altre informazioni',
} as const

/** The 14 allergens of EU Regulation 1169/2011, lactose with milk. `canteen` is how the canteen lists them. */
export const ALLERGIES: (Choice & { canteen: string })[] = [
  { value: 'gluten', label: 'Glutine (celiachia)', canteen: 'senza glutine' },
  { value: 'milk', label: 'Latte e lattosio', canteen: 'senza lattosio' },
  { value: 'eggs', label: 'Uova', canteen: 'senza uova' },
  { value: 'fish', label: 'Pesce', canteen: 'senza pesce' },
  { value: 'crustaceans', label: 'Crostacei', canteen: 'senza crostacei' },
  { value: 'molluscs', label: 'Molluschi', canteen: 'senza molluschi' },
  { value: 'peanuts', label: 'Arachidi', canteen: 'senza arachidi' },
  { value: 'nuts', label: 'Frutta a guscio', canteen: 'senza frutta a guscio' },
  { value: 'soy', label: 'Soia', canteen: 'senza soia' },
  { value: 'celery', label: 'Sedano', canteen: 'senza sedano' },
  { value: 'mustard', label: 'Senape', canteen: 'senza senape' },
  { value: 'sesame', label: 'Sesamo', canteen: 'senza sesamo' },
  { value: 'sulphites', label: 'Solfiti', canteen: 'senza solfiti' },
  { value: 'lupin', label: 'Lupini', canteen: 'senza lupini' },
]

/** Food preferences: one at most, none means everything. */
export const DIETS: (Choice & { canteen: string })[] = [
  { value: 'vegetarian', label: 'Vegetariana', canteen: 'vegetariana' },
  { value: 'vegan', label: 'Vegana', canteen: 'vegana' },
  { value: 'no_pork', label: 'Senza carne di maiale', canteen: 'senza maiale' },
]

/** A staff member's allergies and intolerances not to food, with «Altro» for the rest: never to the canteen. */
export const NON_FOOD_ALLERGIES: Choice[] = [
  { value: 'dust_mites', label: 'Acari della polvere' },
  { value: 'cat_hair', label: 'Pelo di gatto' },
  { value: 'dog_hair', label: 'Pelo di cane' },
  { value: 'pollen', label: 'Pollini' },
  { value: 'insect_stings', label: 'Punture di insetti' },
  { value: 'latex', label: 'Lattice' },
  { value: 'nickel', label: 'Nichel' },
]

/** The details of a young person with a condition, each a list of choices (at least one). */
export const DISABILITY_CHOICES = [
  {
    key: 'conditions',
    label: 'Tipologia',
    options: [
      { value: 'autism', label: 'Disturbo dello spettro autistico' },
      { value: 'intellectual', label: 'Disabilità intellettiva' },
      { value: 'motor', label: 'Disabilità motoria' },
      { value: 'visual', label: 'Disabilità visiva' },
      { value: 'hearing', label: 'Disabilità uditiva' },
      { value: 'genetic', label: 'Sindrome genetica (per esempio sindrome di Down)' },
      { value: 'neurodevelopmental', label: 'Altri disturbi del neurosviluppo (ADHD, linguaggio, apprendimento)' },
      { value: 'epilepsy', label: 'Epilessia' },
      { value: 'chronic', label: 'Patologia grave o cronica (oncologica, cardiaca, metabolica, respiratoria)' },
      { value: 'other', label: 'Altro' },
    ],
  },
  {
    key: 'support',
    label: 'Ha bisogno di supporto per',
    options: [
      { value: 'eating', label: 'Mangiare' },
      { value: 'hygiene', label: 'Igiene personale' },
      { value: 'toilet', label: 'Uso del bagno o pannolino' },
      { value: 'dressing', label: 'Vestirsi' },
      { value: 'sleep', label: 'Addormentarsi e dormire' },
      { value: 'moving', label: 'Spostarsi' },
      { value: 'emotions', label: 'Gestire emozioni e cambiamenti' },
      { value: 'supervision', label: 'Sorveglianza costante' },
      { value: 'none', label: 'Nessun supporto particolare', exclusive: true },
    ],
  },
  {
    key: 'mobility',
    label: 'Mobilità e ausili',
    options: [
      { value: 'autonomous', label: 'Cammina da solo' },
      { value: 'assisted', label: 'Cammina con aiuto' },
      { value: 'walker', label: 'Deambulatore o stampelle' },
      { value: 'manual_wheelchair', label: 'Carrozzina manuale' },
      { value: 'power_wheelchair', label: 'Carrozzina elettrica' },
      { value: 'stairs', label: 'Difficoltà con le scale' },
    ],
  },
  {
    key: 'communication',
    label: 'Comunicazione',
    options: [
      { value: 'speaks', label: 'Parla' },
      { value: 'short_sentences', label: 'Frasi brevi' },
      { value: 'few_words', label: 'Poche parole' },
      { value: 'non_verbal', label: 'Non verbale' },
      { value: 'aac', label: 'CAA (comunicazione aumentativa alternativa)' },
      { value: 'lis', label: 'LIS (lingua dei segni)' },
      { value: 'gestures', label: 'Gesti e immagini' },
    ],
  },
  {
    key: 'care',
    label: 'Terapie e attenzioni',
    options: [
      { value: 'daily_meds', label: 'Farmaci durante la giornata' },
      { value: 'night_meds', label: 'Farmaci la sera o la notte' },
      { value: 'seizures', label: 'Rischio di crisi epilettiche' },
      { value: 'prescribed_diet', label: 'Dieta prescritta dal medico' },
      { value: 'devices', label: 'Dispositivi medici (per esempio PEG, sondino, ossigeno)' },
      { value: 'none', label: 'Nessuna terapia', exclusive: true },
    ],
  },
] as const satisfies readonly { key: string; label: string; options: readonly Choice[] }[]
export type DisabilityChoiceKey = (typeof DISABILITY_CHOICES)[number]['key']

/** A list of choices in two columns from the tablet up, the legend for screen readers only. */
export const CHOICES_UI = { legend: 'sr-only', fieldset: 'grid gap-2 sm:grid-cols-2' }
/** A short list of choices on one line, wrapping, the legend for screen readers only. */
export const INLINE_CHOICES_UI = { legend: 'sr-only', fieldset: 'flex-wrap gap-x-4 gap-y-2' }

/** The food preference as a form offers it: «Nessuna» first. */
export const DIET_ITEMS: Choice[] = [{ value: '', label: 'Nessuna' }, ...DIETS]

/**
 * A staff member's health data as label and value: allergies with what they wrote in «Altro» (for food, the
 * notes of «Informazioni utili»), diet, the other details.
 */
export function staffHealthItems(health: {
  info: { allergies?: string[]; diet?: string; notes?: string } | null
  nonFoodAllergies: { allergies?: string[]; other?: string } | null
  otherInfo: string | null
}) {
  const { info, nonFoodAllergies: nonFood } = health
  return [
    { label: HEALTH_LABELS.foodAllergies, value: choicesWithOther(ALLERGIES, info?.allergies, info?.notes) },
    dietItem(info),
    {
      label: HEALTH_LABELS.nonFoodAllergies,
      value: choicesWithOther(NON_FOOD_ALLERGIES, nonFood?.allergies, nonFood?.other),
    },
    { label: HEALTH_LABELS.staffOther, value: health.otherInfo },
  ]
}

function dietItem(info: { diet?: string } | null) {
  return { label: HEALTH_LABELS.diet, value: info?.diet ? choiceLabel(DIETS, info.diet) : 'Nessuna indicata' }
}

/** «Glutine (celiachia), Fragole»: the choices, then what was written in «Altro». */
function choicesWithOther(options: readonly Choice[], chosen: string[] | undefined, other?: string): string {
  const all = [...(chosen ?? []).map(value => choiceLabel(options, value)), ...(other ? [other] : [])]
  return all.length ? all.join(', ') : 'Nessuna indicata'
}

/** The label of a stored choice; an unknown key (an option removed since) shows as it is. */
export function choiceLabel(options: readonly Choice[], value: string): string {
  return options.find(option => option.value === value)?.label ?? value
}

// ─── The forms of the cards ────────────────────────────────────────────────────────────────────────

/** The questions whose answers are in family_members.disability: only for a young person with a condition. */
export const DISABILITY_IDS: readonly string[] = [
  ...DISABILITY_CHOICES.map(field => field.key),
  'foodSelectivity',
  'notes',
]

/** The questions whose answers are in family_members.useful_info, with their key there. */
const INFO_IDS = { allergies: 'allergies', diet: 'diet', infoNotes: 'notes' } as const

const formOptions = (choices: readonly (Choice & { canteen?: string })[]): FormOption[] =>
  choices.map(({ value, label, exclusive, canteen }) => ({
    id: value,
    label,
    ...(exclusive ? { alone: true } : {}),
    ...(canteen ? { canteen } : {}),
  }))

const DISABILITY_SECTION: FormSection = {
  id: 'disability',
  title: 'Patologie e disabilità',
  description:
    'Scegli tutte le risposte che valgono: servono al camp per organizzare il soggiorno. Le vedete solo voi e chi organizza il camp, e non finiscono mai nelle email.',
  questions: [
    ...DISABILITY_CHOICES.map(field => ({
      id: field.key,
      label: field.label,
      type: 'multiselect' as const,
      options: formOptions(field.options),
      required: true,
    })),
    {
      id: 'foodSelectivity',
      label: HEALTH_LABELS.foodSelectivity,
      type: 'textarea',
      help: 'Cosa mangia volentieri e cosa rifiuta, consistenze, temperature, abitudini a tavola.',
    },
    { id: 'notes', label: HEALTH_LABELS.notes, type: 'textarea' },
  ],
}

const INFO_SECTION: FormSection = {
  id: 'info',
  title: 'Informazioni utili su {nome}',
  questions: [
    { id: 'allergies', label: HEALTH_LABELS.allergies, type: 'multiselect', options: formOptions(ALLERGIES) },
    { id: 'diet', label: HEALTH_LABELS.diet, type: 'select', options: formOptions(DIETS) },
    { id: 'infoNotes', label: HEALTH_LABELS.infoNotes, type: 'textarea' },
  ],
}

export const MEMBER_FORM_SECTIONS: Readonly<Record<MemberFormKey, FormSection[]>> = {
  adults: [INFO_SECTION],
  youngWithCondition: [DISABILITY_SECTION, INFO_SECTION],
  youngWithoutCondition: [INFO_SECTION],
}

/** The health answers of a card where they are stored: two columns the app reads, one for the rest. */
export interface MemberAnswerColumns {
  disability: DisabilityInfo | null
  info: UsefulInfo | null
  answers: FormAnswers
}

/** The health answers of a card by question id, whatever column they are in. */
export function joinMemberAnswers(stored: {
  disability?: DisabilityInfo | null
  info?: UsefulInfo | null
  answers?: FormAnswers | null
}): FormAnswers {
  const joined: FormAnswers = { ...stored.answers, ...stored.disability }
  for (const [id, key] of Object.entries(INFO_IDS)) {
    const value = stored.info?.[key]
    if (value !== undefined) joined[id] = value
  }
  return joined
}

/** The answers by question id, split into the columns; null for a column without answers. */
export function splitMemberAnswers(answers: FormAnswers): MemberAnswerColumns {
  const disability: FormAnswers = {}
  const info: Record<string, unknown> = {}
  const rest: FormAnswers = {}
  for (const [id, value] of Object.entries(answers)) {
    if (DISABILITY_IDS.includes(id)) disability[id] = value
    else if (Object.hasOwn(INFO_IDS, id)) info[INFO_IDS[id as keyof typeof INFO_IDS]] = value
    else rest[id] = value
  }
  const orNull = <T extends object>(value: object) => (Object.keys(value).length ? (value as T) : null)
  return { disability: orNull<DisabilityInfo>(disability), info: orNull<UsefulInfo>(info), answers: rest }
}
