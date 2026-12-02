// The questions of the family data (/famiglia/profilo), after the residence and the composition of the
// family, which have columns of their own (families, family_members). The administration changes them from
// /admin/moduli/family (table `questionnaires`, server/domain/questionnaires.ts): what is here is only
// the starting form, used until the first save there. Answers are stored in families.form_answers by
// question id, a choice as the id of its option: here the id is the first label the option had.
import type { FormOption, FormQuestion, FormSection } from '../types/forms'
import { LODGING_FEATURES, type LodgingFeature } from '../utils/constants'
import { optionOf } from '../utils/forms'

/**
 * The options of `accommodationNeeds`, one per lodging feature, by id: the Alloggi tab of a session flags a
 * family placed in a lodging without what it asked for (shared/utils/lodgings.ts, accommodationNeeds).
 */
export const ACCOMMODATION_NEED_LABELS: Readonly<Record<LodgingFeature, string>> = {
  kitchen: 'Cucina',
  accessible_bathroom: 'Bagno senza barriere architettoniche',
  microwave: 'Microonde',
}

const options = (...labels: string[]): FormOption[] => labels.map(optionOf)

/** Who the camp calls in an emergency: the release of every member carries them, two lines as in the Fondazione's. */
export const EMERGENCY_CONTACTS: FormSection = {
  id: 'emergency',
  title: 'Contatti di emergenza',
  description:
    'Le persone da chiamare se succede qualcosa durante il soggiorno: le riportiamo nella liberatoria di ogni componente.',
  questions: [
    { id: 'emergencyName1', label: 'Primo contatto: nome e cognome', type: 'text', required: true },
    { id: 'emergencyPhone1', label: 'Primo contatto: telefono', type: 'text', required: true },
    { id: 'emergencyName2', label: 'Secondo contatto: nome e cognome', type: 'text' },
    { id: 'emergencyPhone2', label: 'Secondo contatto: telefono', type: 'text' },
  ],
}

/** What a family allows of its photos and videos: the release carries the words of the option it chose. */
export const PHOTO_USES = ['none', 'private', 'promotional'] as const
export type PhotoUse = (typeof PHOTO_USES)[number]

export const PHOTO_USE: FormQuestion = {
  id: 'photoUse',
  label: 'Durante le sessioni realizziamo foto e video. Esprimete la vostra preferenza.',
  short: 'Foto e video',
  type: 'select',
  required: true,
  options: [
    {
      id: 'none',
      label: 'Nessuna foto',
      description:
        'Eliminiamo tutte le foto in cui appare un membro della vostra famiglia, ad eccezione di quelle di gruppo.',
    },
    {
      id: 'private',
      label: 'Uso privato',
      description:
        'Vi inviamo tutte le foto condividendole anche con le altre famiglie presenti nella stessa sessione. Non le utilizziamo per fini promozionali.',
    },
    {
      id: 'promotional',
      label: 'Uso promozionale',
      description:
        'Vi inviamo tutte le foto della sessione e ci autorizzate a pubblicarle sui nostri canali, supportando così il progetto!',
    },
  ],
  link: { label: 'Per maggiori info e chiarimenti, clicca qui', url: '/privacy#foto' },
}

/**
 * The two questions photoUse took the place of (30/11/2026). The answers given to them stay, read as of questions
 * taken out; they are not the new one's: none of them allowed sharing the photos with the other families.
 */
export const PHOTO_USE_BEFORE: FormQuestion[] = [
  {
    id: 'photoConsent',
    label: 'Autorizzi foto e riprese video della tua famiglia durante il soggiorno?',
    type: 'boolean',
    required: true,
  },
  {
    id: 'publicationConsent',
    label: 'Autorizzi la pubblicazione di foto e video sui canali del camp?',
    type: 'boolean',
    required: true,
  },
]

export const FAMILY_FORM_SECTIONS: FormSection[] = [
  {
    id: 'about',
    title: 'Come ci hai conosciuto',
    questions: [
      {
        id: 'howDidYouHear',
        label: 'Come hai scoperto Invictus Camp?',
        type: 'select',
        options: options('Passaparola', 'Social network', 'Associazione o ente', 'Struttura sanitaria', 'Altro'),
        required: true,
      },
      {
        id: 'association',
        label: 'Associazione di appartenenza',
        type: 'text',
        help: 'Se la tua famiglia fa parte di un’associazione, scrivi quale.',
      },
    ],
  },
  {
    id: 'stay',
    title: 'Il soggiorno',
    questions: [
      {
        id: 'sessionPreferences',
        label: 'Quali sessioni preferisci?',
        type: 'multiselect',
        options: options('Sessioni nel weekend (2 notti)', 'Sessioni settimanali estive (4 notti)'),
        required: true,
        help: 'Puoi sceglierle entrambe.',
      },
      {
        id: 'accommodationNeeds',
        label: 'Esigenze per l’alloggio',
        type: 'multiselect',
        options: LODGING_FEATURES.map(feature => optionOf(ACCOMMODATION_NEED_LABELS[feature])),
        help: 'Scegli solo quello che ti serve.',
      },
      {
        id: 'dog',
        label: 'Avete un cane che viaggia con voi?',
        type: 'boolean',
        required: true,
        help: 'I cani non possono stare negli appartamenti del camp. Se viene con voi, ti diamo i contatti delle pensioni per cani della zona: il costo è a carico della famiglia, non del camp.',
      },
    ],
  },
  EMERGENCY_CONTACTS,
  {
    id: 'release',
    title: 'Autorizzazioni',
    description:
      'La tua risposta finisce nella liberatoria che prepariamo con i dati dei componenti: la trovi da firmare in Documenti.',
    questions: [PHOTO_USE],
  },
]
