// The forms the administration builds, those of the families (docs/spec.md 3.8) and the personal sheet of each team
// (3.4), with what the code needs of each: the starting form, the words of its fixed fields, the questions the code
// reads, what conditions can read besides the questions. The administration's version is in `questionnaires`
// (server/domain/questionnaires.ts), edited in /admin/famiglie/moduli, /admin/staff/modulo and /admin/v-team/modulo.
import type { FamilyComposition } from '../schemas/families'
import type { FieldMode, FormAnswers, FormContent, FormContext, FormKey, FormQuestion, FormText } from '../types/forms'
import { ENUM_META, ITALIAN_REGIONS, type FormQuestionType, type MemberKind } from '../utils/constants'
import { ageOn, todayIso } from '../utils/dates'
import { formQuestions, optionOf, type FormGates } from '../utils/forms'
import { ACCOMMODATION_NEED_LABELS, FAMILY_FORM_SECTIONS, PHOTO_USE, PHOTO_USE_BEFORE, PHOTO_USES } from './family-form'
import { FEEDBACK_FORM_SECTIONS } from './feedback-form'
import { DISABILITY_IDS, MEMBER_FORM_SECTIONS } from './member-form'
import { HEALTH_SECTION, STAFF_FORM_SECTIONS, VOLUNTEER_FORM_SECTIONS } from './staff-form'

/** A question the code reads: it stays in the form (unless `free`), with the kinds of answer the code understands. */
export interface QuestionLock {
  /** What reads it, for the administration. */
  reason: string
  types: readonly FormQuestionType[]
  /** Whether it is required, when the code decides. */
  required?: boolean
  /** Always asked: no conditions, on it or on its section. */
  always?: boolean
  /** It can be taken out: only the kinds of answer are the code's. */
  free?: boolean
  /** The options that cannot go (their label and place can change). */
  options?: readonly string[]
}

/** A field of the app inside a form: the administration changes its words, not what it is. */
export interface FixedText extends FormText {
  id: string
  /** What the editor calls it, when its words are long or do not say it. */
  name?: string
  /** Where it is, as the editor groups them. */
  group: string
  /** Several lines. */
  long?: boolean
  /** Whether it has a help line to write. */
  withHelp?: boolean
  /** How it is usually asked, when the administration can choose. */
  mode?: FieldMode
}

export interface FormDefinition {
  key: FormKey
  title: string
  /** What it is, in the list of the forms. */
  description: string
  icon: string
  /** Who fills it in, in the sentences of the editor: one, and all of them (both feminine). */
  people: { one: string; many: string }
  /** Where they find it. */
  where: string
  /** The sections of the editor come after these, which stay. */
  intro: string
  warning: { title: string; description: string; icon: string }
  /** Where the answers to a question taken out stay readable. */
  keptIn: string
  content: FormContent
  texts: readonly FixedText[]
  locks: Readonly<Record<string, QuestionLock>>
  /** The section of health data, behind the consent of who answers: the last one, its questions never required. */
  reserved?: string
  /** Conditions the code adds to a question, with how the editor says them. */
  gates: FormGates
  gateNote?: string
  /** What conditions can read besides the questions before them. */
  sources: readonly FormQuestion[]
}

const content = (sections: FormContent['sections'], retired: FormQuestion[] = []): FormContent => ({
  sections,
  retired,
  texts: {},
  fields: {},
})
const FAMILY = { one: 'la famiglia', many: 'le famiglie' }

const FAMILY_TEXTS: FixedText[] = [
  {
    id: 'intro',
    name: 'Avviso',
    group: 'Avviso iniziale',
    label: 'Il primo passo per partecipare al camp',
    help: 'Quando confermi questi dati, creiamo una scheda per ogni persona della tua famiglia: poi la completi con il nome e la data di nascita.',
    withHelp: true,
  },
  { id: 'family', name: 'Titolo', group: 'La famiglia', label: 'La famiglia', withHelp: true },
  {
    id: 'name',
    group: 'La famiglia',
    label: 'Cognome della famiglia',
    help: 'Per esempio «Rossi»: negli elenchi del camp appare come «Famiglia Rossi».',
    withHelp: true,
  },
  { id: 'phone', group: 'La famiglia', label: 'Telefono', withHelp: true },
  { id: 'residence', name: 'Titolo', group: 'Residenza', label: 'Residenza', withHelp: true },
  { id: 'address', group: 'Residenza', label: 'Via e numero civico' },
  { id: 'city', group: 'Residenza', label: 'Città' },
  { id: 'postalCode', group: 'Residenza', label: 'CAP' },
  { id: 'region', group: 'Residenza', label: 'Regione' },
  {
    id: 'province',
    group: 'Residenza',
    label: 'Provincia',
    help: 'La sigla, per esempio TA.',
    withHelp: true,
  },
  {
    id: 'composition',
    name: 'Titolo',
    group: 'Il nucleo familiare',
    label: 'Il nucleo familiare',
    help: 'Per aggiungere una persona premi sul tasto «+». Per ogni persona del nucleo familiare è prevista una scheda personale. Per rimuovere una persona dal nucleo familiare premi sul tasto «-».',
    withHelp: true,
  },
  { id: 'adults', group: 'Il nucleo familiare', label: 'Adulti', help: 'Contando anche te.', withHelp: true },
  {
    id: 'youngWithCondition',
    name: 'Ragazzi con patologia o disabilità',
    group: 'Il nucleo familiare',
    label: 'Ragazzi e ragazze con patologie gravi o croniche, disturbi del neurosviluppo o disabilità',
    help: 'Almeno uno/a: il camp è pensato per loro.',
    withHelp: true,
  },
  {
    id: 'youngWithoutCondition',
    name: 'Fratelli e sorelle',
    group: 'Il nucleo familiare',
    label: 'Ragazzi e ragazze senza patologie o disabilità (fratelli e sorelle)',
    withHelp: true,
  },
  { id: 'guestName', group: 'Il nucleo familiare', label: 'Nome del ragazzo o della ragazza' },
]

const MEMBER_TEXTS: FixedText[] = [
  { id: 'firstName', group: 'Dati della persona', label: 'Nome' },
  { id: 'lastName', group: 'Dati della persona', label: 'Cognome' },
  { id: 'birthDate', group: 'Dati della persona', label: 'Data di nascita' },
  { id: 'gender', group: 'Dati della persona', label: 'Genere', withHelp: true },
  {
    id: 'relationship',
    name: 'Legame di parentela ({nome} è il ragazzo o la ragazza con patologia)',
    group: 'Dati della persona',
    label: 'Legame di parentela rispetto a {nome}',
  },
  { id: 'kind', group: 'Dati della persona', label: 'Nel nucleo familiare è' },
  {
    id: 'isReferent',
    group: 'Dati della persona',
    label: 'Persona di riferimento',
    help: 'Chi parla con il camp per organizzare il soggiorno. Può essercene più di una.',
    withHelp: true,
  },
  {
    id: 'hasDisability',
    name: 'Domanda',
    group: 'Patologia o disabilità',
    label: 'Ha una patologia grave o cronica, un disturbo del neurosviluppo o una disabilità, anche genetica?',
    withHelp: true,
  },
]

const FEEDBACK_TEXTS: FixedText[] = [
  {
    id: 'intro',
    name: 'Testo di apertura',
    group: 'All’inizio',
    label:
      'Raccontaci com’è andata. Ogni domanda è facoltativa: rispondi solo a quelle che vuoi. Le risposte ci arrivano senza il nome della tua famiglia e, una volta inviate, non si possono cambiare.',
    long: true,
  },
  {
    id: 'activities',
    name: 'Titolo',
    group: 'I voti alle attività della sessione',
    label: 'Le attività',
    help: 'Un voto da 1 (per niente) a 5 (moltissimo). Se la tua famiglia non l’ha fatta, scegli «Non fatta».',
    withHelp: true,
  },
  {
    id: 'notDone',
    name: 'Risposta di chi non l’ha fatta',
    group: 'I voti alle attività della sessione',
    label: 'Non fatta',
  },
]

/** The personal data of a sheet: the administration says how each is asked. */
const SHEET_TEXTS: FixedText[] = [
  { id: 'personal', name: 'Titolo', group: 'Dati anagrafici', label: 'Altri dati anagrafici', withHelp: true },
  { id: 'birthDate', group: 'Dati anagrafici', label: 'Data di nascita', mode: 'required' },
  { id: 'birthPlace', group: 'Dati anagrafici', label: 'Luogo di nascita', withHelp: true, mode: 'required' },
  { id: 'fiscalCode', group: 'Dati anagrafici', label: 'Codice fiscale', withHelp: true, mode: 'required' },
  { id: 'residence', group: 'Residenza', label: 'Residenza', withHelp: true, mode: 'required' },
  { id: 'address', group: 'Residenza', label: 'Via e numero civico' },
  { id: 'city', group: 'Residenza', label: 'Città' },
  { id: 'postalCode', group: 'Residenza', label: 'CAP' },
  { id: 'region', group: 'Residenza', label: 'Regione' },
  { id: 'province', group: 'Residenza', label: 'Provincia', help: 'La sigla, per esempio TA.', withHelp: true },
]

const SHEET_LOCKS: FormDefinition['locks'] = {
  shirtSize: { reason: 'La scheda la tiene con i dati della persona.', types: ['select', 'dropdown'], free: true },
  allergies: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['multiselect'] },
  diet: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['select', 'dropdown'] },
  nonFoodAllergies: { reason: 'Sta tra i dati riservati della persona.', types: ['multiselect'], free: true },
  otherInfo: { reason: 'Sta tra i dati riservati della persona.', types: ['text', 'textarea'], free: true },
}

/** What the sheets of the two teams have in common. */
const SHEET = {
  icon: 'i-lucide-id-card',
  where: 'Scheda personale',
  intro: 'La persona vede queste sezioni dopo i dati anagrafici.',
  warning: {
    title: 'I dati sulla salute stanno solo nell’ultima sezione',
    description:
      'Le sue domande sono sempre facoltative e dietro il consenso: le risposte le legge solo l’amministrazione (allergie e preferenze alimentari arrivano anche alla Mensa). Quelle delle altre sezioni finiscono nel PDF della scheda da firmare: niente dati sulla salute.',
    icon: 'i-lucide-shield-alert',
  },
  keptIn: 'nella pagina della persona, sotto «Domande non più nel modulo»',
  texts: SHEET_TEXTS,
  reserved: HEALTH_SECTION,
  gates: {},
  sources: [
    { id: '@age', label: 'Età', type: 'number', min: 0 },
    { id: '@region', label: 'Regione di residenza', type: 'dropdown', options: ITALIAN_REGIONS.map(optionOf) },
  ],
} satisfies Partial<FormDefinition>

const YES_WITH_CONDITION = {
  match: 'all' as const,
  rules: [{ question: '@withCondition', op: 'is' as const, values: ['true'] }],
}

export const FORMS: Readonly<Record<FormKey, FormDefinition>> = {
  family: {
    key: 'family',
    title: 'Dati della famiglia',
    description: 'Quello che ogni famiglia compila prima di partecipare al camp.',
    icon: 'i-lucide-house',
    people: FAMILY,
    where: 'Dati della famiglia',
    intro: 'La famiglia vede queste sezioni dopo la residenza e il nucleo familiare.',
    warning: {
      title: 'Niente dati sulla salute in questo modulo',
      description:
        'Patologie, terapie, allergie e diete si chiedono nella scheda del componente, che chiede il consenso della famiglia e registra chi le legge. Qui solo domande sulla famiglia e sul soggiorno.',
      icon: 'i-lucide-shield-alert',
    },
    keptIn: 'nella scheda di ogni famiglia, sotto «Domande non più nel modulo»',
    content: content(FAMILY_FORM_SECTIONS, PHOTO_USE_BEFORE),
    texts: FAMILY_TEXTS,
    locks: {
      accommodationNeeds: {
        reason:
          'La legge la pagina Alloggi, che segnala le famiglie messe in un alloggio senza quello che hanno chiesto.',
        types: ['multiselect'],
        options: Object.values(ACCOMMODATION_NEED_LABELS),
      },
      photoUse: {
        reason: 'La legge la liberatoria da firmare, che riporta le parole dell’opzione scelta.',
        types: ['select', 'dropdown'],
        required: true,
        always: true,
        options: PHOTO_USES,
      },
    },
    gates: {},
    sources: [
      { id: '@adults', label: 'Adulti', type: 'number', min: 0 },
      { id: '@youngWithCondition', label: 'Ragazzi con patologia o disabilità', type: 'number', min: 0 },
      { id: '@youngWithoutCondition', label: 'Fratelli e sorelle', type: 'number', min: 0 },
      { id: '@region', label: 'Regione di residenza', type: 'dropdown', options: ITALIAN_REGIONS.map(optionOf) },
    ],
  },
  member: {
    key: 'member',
    title: 'Scheda del componente',
    description: 'Le domande su ogni persona della famiglia: salute, allergie, informazioni utili.',
    icon: 'i-lucide-id-card',
    people: FAMILY,
    where: 'Componenti',
    intro:
      'La famiglia vede queste sezioni dopo nome, data di nascita e parentela, solo se ha dato il consenso ai dati sulla salute.',
    warning: {
      title: 'Le risposte sono dati riservati',
      description:
        'Tutto quello che chiedi qui è dietro il consenso ai dati sulla salute: lo vedono solo la famiglia e l’amministrazione, ogni lettura è registrata, e se la famiglia ritira il consenso si cancella.',
      icon: 'i-lucide-lock',
    },
    keptIn: 'nella scheda di ogni famiglia, tra i dati sulla salute',
    content: content(MEMBER_FORM_SECTIONS),
    texts: MEMBER_TEXTS,
    locks: {
      conditions: {
        reason: 'La legge il filtro per patologia nell’elenco delle famiglie.',
        types: ['multiselect'],
      },
      foodSelectivity: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['text', 'textarea'] },
      allergies: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['multiselect'] },
      diet: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['select', 'dropdown'] },
      infoNotes: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['text', 'textarea'] },
    },
    gates: Object.fromEntries(DISABILITY_IDS.map(id => [id, YES_WITH_CONDITION])),
    gateNote: 'Si chiede solo per i ragazzi con patologia o disabilità.',
    sources: [
      {
        id: '@kind',
        label: 'Adulto o ragazzo',
        type: 'select',
        options: Object.entries(ENUM_META.memberKind).map(([id, { label }]) => ({ id, label })),
      },
      { id: '@withCondition', label: 'Ha una patologia o disabilità', type: 'boolean' },
      { id: '@age', label: 'Età', type: 'number', min: 0 },
      {
        id: '@gender',
        label: 'Genere',
        type: 'select',
        options: Object.entries(ENUM_META.memberGender).map(([id, { label }]) => ({ id, label })),
      },
      {
        id: '@relationship',
        label: 'Legame di parentela',
        type: 'select',
        options: Object.entries(ENUM_META.memberRelationship).map(([id, { label }]) => ({ id, label })),
      },
      { id: '@isReferent', label: 'È persona di riferimento', type: 'boolean' },
    ],
  },
  feedback: {
    key: 'feedback',
    title: 'Questionario di fine sessione',
    description: 'Quello che le famiglie rispondono quando la loro sessione è conclusa.',
    icon: 'i-lucide-message-square-heart',
    people: FAMILY,
    where: 'Sessioni',
    intro: 'La famiglia vede queste sezioni dopo i voti alle attività, che vengono dal programma della sessione.',
    warning: {
      title: 'Le risposte sono anonime e si inviano una volta',
      description:
        'Le famiglie che hanno già inviato non vedono le domande nuove. Le scale da 1 a 5 finiscono nei voti della pagina Feedback, le altre risposte nei commenti.',
      icon: 'i-lucide-info',
    },
    keptIn: 'nella pagina Feedback',
    content: content(FEEDBACK_FORM_SECTIONS),
    texts: FEEDBACK_TEXTS,
    locks: {},
    gates: {},
    sources: [],
  },
  staff: {
    ...SHEET,
    key: 'staff',
    title: 'Scheda dello staff',
    description: 'La scheda personale che ogni persona dello staff compila dopo l’approvazione.',
    people: { one: 'la persona', many: 'le persone dello staff' },
    content: content(STAFF_FORM_SECTIONS),
    locks: {
      ...SHEET_LOCKS,
      contractType: { reason: 'Vale solo per lo staff.', types: ['select', 'dropdown'], free: true },
    },
  },
  volunteer: {
    ...SHEET,
    key: 'volunteer',
    title: 'Scheda del v-team',
    description: 'La scheda personale che ogni volontario e volontaria compila dopo l’approvazione.',
    people: { one: 'la persona', many: 'le persone del v-team' },
    content: content(VOLUNTEER_FORM_SECTIONS),
    locks: SHEET_LOCKS,
  },
}

/** What the code says of question `id` of a form, when it reads it. */
export function lockOf(key: FormKey, id: string): QuestionLock | undefined {
  const { locks } = FORMS[key]
  return Object.hasOwn(locks, id) ? locks[id] : undefined
}

/**
 * A saved form with the questions the code changed since: the one on photos in the place of the two it had, which
 * go with those taken out. In the form at once, in the saved row at the administration's next save.
 */
export function upgradeForm(key: FormKey, form: FormContent): FormContent {
  if (key !== 'family' || formQuestions(form.sections).some(question => question.id === PHOTO_USE.id)) return form
  const before = new Set(PHOTO_USE_BEFORE.map(question => question.id))
  const out = formQuestions(form.sections).filter(question => before.has(question.id))
  let placed = false
  const sections = form.sections.map(section => ({
    ...section,
    questions: section.questions.flatMap(question => {
      if (!before.has(question.id)) return [question]
      if (placed) return []
      placed = true
      return [PHOTO_USE]
    }),
  }))
  // Without either (a form never saved so, but the lock would ask for it): at the end of the last section.
  if (!placed) sections.at(-1)?.questions.push(PHOTO_USE)
  return {
    ...form,
    // The second question may have been alone in its section.
    sections: sections.filter(section => section.questions.length),
    retired: [...form.retired.filter(question => !before.has(question.id)), ...out],
  }
}

/** The words of a fixed field: the administration's, or the starting ones. */
export function formText(key: FormKey, texts: FormContent['texts'] | undefined, id: string): FormText {
  if (texts && Object.hasOwn(texts, id)) return texts[id]!
  const { label, help } = FORMS[key].texts.find(text => text.id === id)!
  return help ? { label, help } : { label }
}

/** Only the words that differ from the starting ones: a change of those in the code reaches the others. */
export function changedTexts(key: FormKey, texts: FormContent['texts']): FormContent['texts'] {
  return Object.fromEntries(
    FORMS[key].texts.flatMap(({ id, label, help }) => {
      const given = texts[id]
      if (!given || (given.label === label && (given.help ?? '') === (help ?? ''))) return []
      return [[id, given.help ? given : { label: given.label }]]
    }),
  )
}

/** How a fixed field is asked: as the administration chose, or as usual. */
export function fieldMode(key: FormKey, fields: FormContent['fields'] | undefined, id: string): FieldMode {
  if (fields && Object.hasOwn(fields, id)) return fields[id]!
  return FORMS[key].texts.find(text => text.id === id)?.mode ?? 'required'
}

/** Only the fields asked otherwise than usual. */
export function changedFields(key: FormKey, fields: FormContent['fields']): FormContent['fields'] {
  return Object.fromEntries(
    FORMS[key].texts.flatMap(({ id, mode }) => {
      const given = Object.hasOwn(fields, id) ? fields[id] : undefined
      return mode && given && given !== mode ? [[id, given]] : []
    }),
  )
}

/** The health questions of a form, by id: those of its reserved section. */
export function reservedIds(key: FormKey, sections: FormContent['sections']): ReadonlySet<string> {
  const { reserved } = FORMS[key]
  return new Set(sections.find(section => section.id === reserved)?.questions.map(question => question.id))
}

// ─── What conditions read besides the questions ────────────────────────────────────────────────────

const defined = (values: Record<string, FormAnswers[string] | undefined>): FormContext =>
  Object.fromEntries(Object.entries(values).filter((entry): entry is [string, FormAnswers[string]] => entry[1] != null))

export function familyContext(family: {
  composition: Partial<FamilyComposition>
  region?: string | null
}): FormContext {
  const { adults, youngWithCondition, youngWithoutCondition } = family.composition
  return defined({
    '@adults': adults,
    '@youngWithCondition': youngWithCondition,
    '@youngWithoutCondition': youngWithoutCondition,
    '@region': family.region || undefined,
  })
}

const ageOf = (birthDate: string | null | undefined) =>
  birthDate && /^\d{4}-\d{2}-\d{2}$/.test(birthDate) ? ageOn(birthDate, todayIso()) : null

export function sheetContext(sheet: { birthDate?: string | null; region?: string | null }): FormContext {
  return defined({ '@age': ageOf(sheet.birthDate), '@region': sheet.region || undefined })
}

export function memberContext(member: {
  kind?: MemberKind | null
  hasDisability: boolean
  birthDate?: string | null
  gender?: string | null
  relationship?: string | null
  isReferent?: boolean
}): FormContext {
  const age = ageOf(member.birthDate)
  return defined({
    '@kind': member.kind,
    '@withCondition': member.kind === 'young' && member.hasDisability,
    '@age': age,
    '@gender': member.gender || undefined,
    '@relationship': member.relationship || undefined,
    '@isReferent': member.isReferent ?? false,
  })
}
