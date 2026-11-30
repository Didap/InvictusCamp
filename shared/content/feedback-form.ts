// The starting form of the end-of-session questionnaire of the families (docs/spec.md 3.13), the same
// questions as 2026 so that the years compare. The activities to vote come from the programme of the session
// (its copy, fixed when the session closes); the rest is this, and the administration changes it from
// /admin/famiglie/moduli/feedback (server/domain/questionnaires.ts). Answers are stored in
// feedback_responses: the activities by label in `votes`, the rest by question id in `answers`.
import type { FormScale, FormSection } from '../types/forms'

/**
 * The votes after the activities, by question id. The answers sent before the form could be changed hold them
 * in `votes`, under these labels.
 */
export const FEEDBACK_VOTES: Readonly<Record<string, string>> = {
  infoBefore: 'Informazioni ricevute prima dell’arrivo',
  welcome: 'Accoglienza del primo giorno',
  sensoryRoom: 'Stanza sensoriale',
  staff: 'Staff',
  volunteers: 'V-Team (volontari)',
}

/** The scale the administration sums up as votes; any other reads among the comments. */
export const VOTE_SCALE: FormScale = { min: 1, max: 5 }

export const FEEDBACK_FORM_SECTIONS: FormSection[] = [
  {
    id: 'camp',
    title: 'Il resto del camp',
    description: 'Un voto da 1 (per niente) a 5 (moltissimo). Se non sai cosa rispondere, lascia vuoto.',
    questions: Object.entries(FEEDBACK_VOTES).map(([id, label]) => ({ id, label, type: 'scale', scale: VOTE_SCALE })),
  },
  {
    id: 'words',
    title: 'Raccontaci',
    questions: [
      {
        id: 'suggestions',
        label: 'Cosa possiamo migliorare?',
        short: 'Suggerimenti e feedback',
        type: 'textarea',
      },
      {
        id: 'information',
        label: 'C’è qualcosa che avresti voluto sapere prima di arrivare?',
        short: 'Informazioni: cosa avresti voluto sapere',
        type: 'textarea',
      },
      {
        id: 'extraActivities',
        label: 'Quali attività ti piacerebbe trovare al camp?',
        short: 'Attività extra',
        type: 'textarea',
      },
      {
        id: 'meaning',
        label: 'Che cos’è Invictus Camp per te?',
        short: 'Che cos’è Invictus Camp per te',
        type: 'textarea',
      },
      {
        id: 'message',
        label: 'Vuoi lasciare un messaggio allo staff e ai volontari?',
        short: 'Messaggio a staff e volontari',
        type: 'textarea',
      },
      { id: 'final', label: 'Vuoi aggiungere qualcos’altro?', short: 'Commenti finali', type: 'textarea' },
    ],
  },
]
