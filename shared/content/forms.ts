// The forms the administration builds, those of the families (docs/spec.md 3.8) and the personal sheet of each team
// (3.4), with what the code needs of each: the starting form, the words of its fixed fields, the questions the code
// reads, what conditions can read besides the questions. The administration's version is in `questionnaires`
// (server/domain/questionnaires.ts), edited in /admin/moduli, /admin/staff/modulo and /admin/v-team/modulo.
import type { FamilyComposition } from '../schemas/families'
import {
  isMemberForm,
  type FieldMode,
  type FormAnswers,
  type FormContent,
  type FormContext,
  type FormKey,
  type FormQuestion,
  type FormText,
  type MemberFormKey,
} from '../types/forms'
import { ENUM_META, ITALIAN_REGIONS, type FormQuestionType } from '../utils/constants'
import { ageOn, todayIso } from '../utils/dates'
import { formQuestions, optionOf, settleConditions } from '../utils/forms'
import {
  ACCOMMODATION_NEED_LABELS,
  EMERGENCY_CONTACTS,
  FAMILY_FORM_SECTIONS,
  PHOTO_USE,
  PHOTO_USE_BEFORE,
  PHOTO_USES,
} from './family-form'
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
  /** Those options and no other, nor «Altro»: the code reads each of them. */
  closed?: boolean
  /** The canteen lists its options, with words of its own. */
  canteen?: boolean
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
  /** Sent once, never filled in again. */
  once?: boolean
  content: FormContent
  texts: readonly FixedText[]
  locks: Readonly<Record<string, QuestionLock>>
  /** The section of health data, behind the consent of who answers: the last one, its questions never required. */
  reserved?: string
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

const AGE_SOURCE: FormQuestion = { id: '@age', label: 'Età', type: 'number', min: 0 }
const REGION_SOURCE: FormQuestion = {
  id: '@region',
  label: 'Regione di residenza',
  type: 'dropdown',
  options: ITALIAN_REGIONS.map(optionOf),
}

/** The fields of a residence, of a family and of the staff. */
const RESIDENCE_TEXTS: FixedText[] = [
  { id: 'address', group: 'Residenza', label: 'Via e numero civico' },
  { id: 'city', group: 'Residenza', label: 'Città' },
  { id: 'postalCode', group: 'Residenza', label: 'CAP' },
  { id: 'region', group: 'Residenza', label: 'Regione' },
  { id: 'province', group: 'Residenza', label: 'Provincia', help: 'La sigla, per esempio TA.', withHelp: true },
]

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
  ...RESIDENCE_TEXTS,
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

/** The choice the family starts a card with, as each form words its own. */
const MEMBER_CHOICES: Readonly<Record<MemberFormKey, FormText>> = {
  adults: { label: 'Adulto' },
  youngWithCondition: {
    label: 'Ragazzo o ragazza con patologie',
    help: 'Una patologia grave o cronica, un disturbo del neurosviluppo o una disabilità, anche genetica.',
  },
  youngWithoutCondition: {
    label: 'Ragazzo o ragazza senza patologie',
    help: 'Per esempio un fratello o una sorella.',
  },
}

const memberTexts = (key: MemberFormKey): FixedText[] => [
  { id: 'choice', name: 'Nome della scelta', group: 'Scelta iniziale', withHelp: true, ...MEMBER_CHOICES[key] },
  { id: 'firstName', group: 'Dati della persona', label: 'Nome' },
  { id: 'lastName', group: 'Dati della persona', label: 'Cognome' },
  { id: 'birthDate', group: 'Dati della persona', label: 'Data di nascita' },
  { id: 'gender', group: 'Dati della persona', label: 'Genere', withHelp: true },
  // The others' relationship is to the young person with a condition, who has none.
  ...(key === 'youngWithCondition'
    ? []
    : [
        {
          id: 'relationship',
          name: 'Legame di parentela ({nome} è il ragazzo o la ragazza con patologia)',
          group: 'Dati della persona',
          label: 'Legame di parentela rispetto a {nome}',
        },
      ]),
  {
    id: 'isReferent',
    group: 'Dati della persona',
    label: 'Persona di riferimento',
    help: 'Chi parla con il camp per organizzare il soggiorno. Può essercene più di una.',
    withHelp: true,
  },
  {
    id: 'birthPlace',
    group: 'Per la liberatoria',
    label: 'Luogo di nascita',
    help: 'Il comune, o lo Stato se è nato o nata all’estero.',
    withHelp: true,
  },
  { id: 'fiscalCode', group: 'Per la liberatoria', label: 'Codice fiscale' },
  ...(key === 'youngWithCondition'
    ? [
        {
          id: 'underGuardianship',
          group: 'Per la liberatoria',
          label: 'Ha un tutore o un amministratore di sostegno',
          help: 'Lo chiediamo dai 18 anni. Se sì, la sua liberatoria la firmi tu; se no, la firma da sé con un codice che riceve via email.',
          withHelp: true,
        },
      ]
    : []),
  {
    id: 'email',
    group: 'Per la liberatoria',
    label: 'Email',
    help: 'Dai 18 anni ognuno firma la sua liberatoria: gli mandiamo il codice per firmarla a questo indirizzo.',
    withHelp: true,
  },
  { id: 'phone', group: 'Per la liberatoria', label: 'Telefono' },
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
  ...RESIDENCE_TEXTS,
]

/** The needs the canteen lists, with words of its own for each option. */
const FOOD_LOCKS: FormDefinition['locks'] = {
  allergies: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['multiselect'], canteen: true },
  diet: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['select', 'dropdown'], canteen: true },
}

const SHEET_LOCKS: FormDefinition['locks'] = {
  shirtSize: { reason: 'La scheda la tiene con i dati della persona.', types: ['select', 'dropdown'], free: true },
  ...FOOD_LOCKS,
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
  sources: [AGE_SOURCE, REGION_SOURCE],
} satisfies Partial<FormDefinition>

const CANTEEN_LOCKS: FormDefinition['locks'] = {
  ...FOOD_LOCKS,
  infoNotes: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['text', 'textarea'] },
}

function memberForm(
  key: MemberFormKey,
  definition: Pick<FormDefinition, 'title' | 'description' | 'icon'> & { locks?: FormDefinition['locks'] },
): FormDefinition {
  const guest = key === 'youngWithCondition'
  return {
    ...definition,
    key,
    people: FAMILY,
    where: 'Componenti',
    intro: `La famiglia sceglie questo modulo all’inizio della scheda e vede queste sezioni dopo nome, data di nascita${guest ? '' : ', parentela'} e genere, solo se ha dato il consenso ai dati sulla salute. Dove scrivi {nome}, la famiglia legge il nome della persona.`,
    warning: {
      title: 'Le risposte sono dati riservati',
      description:
        'Tutto quello che chiedi qui è dietro il consenso ai dati sulla salute: nel gestionale lo leggono la famiglia e l’amministrazione, e ogni lettura dell’amministrazione è registrata. Allergie, preferenze alimentari, selettività e note arrivano con il nome anche a chi prepara i pasti. Se la famiglia ritira il consenso si cancella.',
      icon: 'i-lucide-lock',
    },
    keptIn: 'nella scheda di ogni famiglia, tra i dati sulla salute',
    content: content(MEMBER_FORM_SECTIONS[key]),
    texts: memberTexts(key),
    locks: { ...definition.locks, ...CANTEEN_LOCKS },
    sources: [
      AGE_SOURCE,
      {
        id: '@gender',
        label: 'Genere',
        type: 'select',
        options: Object.entries(ENUM_META.memberGender).map(([id, { label }]) => ({ id, label })),
      },
      ...(guest
        ? []
        : [
            {
              id: '@relationship',
              label: 'Legame di parentela',
              type: 'select' as const,
              options: Object.entries(ENUM_META.memberRelationship).map(([id, { label }]) => ({ id, label })),
            },
          ]),
      { id: '@isReferent', label: 'È persona di riferimento', type: 'boolean' },
    ],
  }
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
        'Patologie, terapie, allergie e diete si chiedono nelle schede dei componenti, che chiedono il consenso della famiglia e registrano chi le legge. Qui solo domande sulla famiglia e sul soggiorno.',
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
      ...Object.fromEntries(
        EMERGENCY_CONTACTS.questions.map(question => [
          question.id,
          {
            reason: 'La legge la liberatoria di ogni componente, che riporta i contatti di emergenza.',
            types: ['text'],
            // The second contact is the administration's to make required.
            ...(question.required ? { required: true } : {}),
            always: true,
          } satisfies QuestionLock,
        ]),
      ),
      photoUse: {
        reason:
          'La legge la liberatoria da firmare, che riporta le parole dell’opzione scelta; l’informativa privacy ne dice il significato in breve.',
        types: ['select', 'dropdown'],
        required: true,
        always: true,
        options: PHOTO_USES,
        closed: true,
      },
    },
    sources: [
      { id: '@adults', label: 'Adulti', type: 'number', min: 0 },
      { id: '@youngWithCondition', label: 'Ragazzi con patologia o disabilità', type: 'number', min: 0 },
      { id: '@youngWithoutCondition', label: 'Fratelli e sorelle', type: 'number', min: 0 },
      REGION_SOURCE,
    ],
  },
  adults: memberForm('adults', {
    title: 'Scheda persona adulta',
    description: 'Le domande su ogni adulto della famiglia: allergie, alimentazione, informazioni utili.',
    icon: 'i-lucide-user-round',
  }),
  youngWithCondition: memberForm('youngWithCondition', {
    title: 'Scheda ragazzi/e con esigenze specifiche (disabilità, patologie, disturbi del neurosviluppo ecc.)',
    description:
      'Le domande sui ragazzi e le ragazze con patologie o disabilità: salute, bisogni, allergie, informazioni utili.',
    icon: 'i-lucide-accessibility',
    locks: {
      conditions: { reason: 'La legge il filtro per patologia nell’elenco delle famiglie.', types: ['multiselect'] },
      foodSelectivity: { reason: 'La legge la pagina Mensa delle sessioni.', types: ['text', 'textarea'] },
    },
  }),
  youngWithoutCondition: memberForm('youngWithoutCondition', {
    title: 'Scheda fratelli/sorelle',
    description:
      'Le domande su fratelli, sorelle e altri ragazzi senza patologie o disabilità: allergie, alimentazione, informazioni utili.',
    icon: 'i-lucide-smile',
  }),
  feedback: {
    key: 'feedback',
    title: 'Questionario di fine sessione',
    description: 'Quello che le famiglie rispondono quando la loro sessione è conclusa.',
    icon: 'i-lucide-message-square-heart',
    people: FAMILY,
    where: 'Sessioni',
    intro: 'La famiglia vede queste sezioni dopo i voti alle attività, che vengono dal programma della sessione.',
    warning: {
      title: 'Le risposte arrivano senza nome e si inviano una volta',
      description:
        'Le famiglie che hanno già inviato non vedono le domande nuove. Le scale da 1 a 5 finiscono nei voti della pagina Feedback, le altre risposte nei commenti.',
      icon: 'i-lucide-info',
    },
    keptIn: 'nella pagina Feedback',
    once: true,
    content: content(FEEDBACK_FORM_SECTIONS),
    texts: FEEDBACK_TEXTS,
    locks: {},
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

/** A saved form with what the code changed since: in the form at once, in the saved row at the next save. */
export function upgradeForm(key: FormKey, form: FormContent): FormContent {
  if (key === 'family') return withEmergencyContacts(withPhotoUse(form))
  return isMemberForm(key) ? ofOneGroup(key, form) : form
}

/** What the conditions of the one form the cards had read, the same for everyone in a group. */
const GROUP_CONTEXT: Readonly<Record<MemberFormKey, FormContext>> = {
  adults: { '@kind': 'adult', '@withCondition': false },
  youngWithCondition: { '@kind': 'young', '@withCondition': true, '@relationship': null },
  youngWithoutCondition: { '@kind': 'young', '@withCondition': false },
}

/**
 * Until 30/11/2026 the cards had one form, which the migration 0039 copied into those of the three groups: each
 * keeps what it showed to its own, without the conditions that told the groups apart.
 */
function ofOneGroup(key: MemberFormKey, form: FormContent): FormContent {
  const guest = key === 'youngWithCondition'
  const own = form.sections.map(section => ({
    ...section,
    questions: section.questions.filter(question => guest || !DISABILITY_IDS.includes(question.id)),
  }))
  const texts = new Set(FORMS[key].texts.map(text => text.id))
  return {
    ...form,
    sections: settleConditions(
      own.filter(section => section.questions.length),
      { ...GROUP_CONTEXT[key], ...(guest ? {} : Object.fromEntries(DISABILITY_IDS.map(id => [id, null]))) },
      question => !!lockOf(key, question.id),
    ),
    texts: Object.fromEntries(Object.entries(form.texts).filter(([id]) => texts.has(id))),
  }
}

/** The question on photos in the place of the two it had, which go with those taken out. */
function withPhotoUse(form: FormContent): FormContent {
  if (formQuestions(form.sections).some(question => question.id === PHOTO_USE.id)) return form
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

/** The emergency contacts (02/12/2026), in a form saved before them: their section, before the one on photos. */
function withEmergencyContacts(form: FormContent): FormContent {
  const ids = new Set(EMERGENCY_CONTACTS.questions.map(question => question.id))
  if ([...formQuestions(form.sections), ...form.retired].some(question => ids.has(question.id))) return form
  const at = form.sections.findIndex(section => section.questions.some(question => question.id === PHOTO_USE.id))
  const sections = [...form.sections]
  sections.splice(at < 0 ? sections.length : at, 0, EMERGENCY_CONTACTS)
  return { ...form, sections }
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

/** What a fixed field that is not asked cannot say. */
const SOURCE_FIELDS: Readonly<Record<string, string>> = { '@age': 'birthDate', '@region': 'residence' }
const asksFor = (key: FormKey, fields: FormContent['fields'] | undefined, source: string) =>
  !SOURCE_FIELDS[source] || fieldMode(key, fields, SOURCE_FIELDS[source]) !== 'off'

/** What conditions of a form can read besides its questions: not what it does not ask. */
export function formSources(key: FormKey, fields: FormContent['fields'] | undefined): FormQuestion[] {
  return FORMS[key].sources.filter(source => asksFor(key, fields, source.id))
}

export function sheetContext(
  key: FormKey,
  fields: FormContent['fields'] | undefined,
  sheet: { birthDate?: string | null; region?: string | null },
): FormContext {
  const known = { '@age': ageOf(sheet.birthDate), '@region': sheet.region || undefined }
  return defined(Object.fromEntries(Object.entries(known).filter(([id]) => asksFor(key, fields, id))))
}

export function memberContext(member: {
  birthDate?: string | null
  gender?: string | null
  relationship?: string | null
  isReferent?: boolean
}): FormContext {
  const age = ageOf(member.birthDate)
  return defined({
    '@age': age,
    '@gender': member.gender || undefined,
    '@relationship': member.relationship || undefined,
    '@isReferent': member.isReferent ?? false,
  })
}
