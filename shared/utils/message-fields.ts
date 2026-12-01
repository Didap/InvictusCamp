// The fields of a written message filled for each recipient (docs/spec.md, 3.7), and the parts in square
// brackets that a template leaves to complete by hand before sending.
import { LOCALE } from './constants'
import type { DayRange } from './dates'
import { formatDayRange } from './format'
import { FIELD, textFields } from './plain-text'

/** {nome}: the first name of the recipient; {sessione} and {date}: the title and the days of the session. */
const MESSAGE_FIELDS = ['nome', 'sessione', 'date'] as const
type MessageField = (typeof MESSAGE_FIELDS)[number]
const fields = textFields(MESSAGE_FIELDS)
/** What {sessione} and {date} are written from. */
export type FieldSession = DayRange & { title: string }

/** The help under the text of a message and of a template. */
export const MESSAGE_FIELDS_HELP =
  'Si compilano da soli per ogni destinatario {nome} e, se scrivi a una sessione, {sessione} e {date}. Le parti tra parentesi quadre vanno completate prima dell’invio.'

const TO_COMPLETE = /\[[^\]\n]+\]/

/** The values of the fields for one recipient: '' is a contact without a name; without a value a field stays. */
export function messageFieldValues(
  firstName: string | undefined,
  session: FieldSession | null | undefined,
): Partial<Record<MessageField, string>> {
  return {
    nome: firstName,
    sessione: session?.title,
    date: session ? formatDayRange(session.startDate, session.endDate, 'long') : undefined,
  }
}

/**
 * Writes the values in; fields without a value, and anything else in braces, stay as they are. For a contact
 * without a name «Ciao {nome},» becomes «Ciao,», and «{nome}, ti aspettiamo» starts from «Ti aspettiamo».
 */
export function fillMessageFields(text: string, values: Partial<Record<MessageField, string>>): string {
  if (values.nome !== '') return fields.fill(text, values)
  const unnamed = text
    .replace(/^\{nome\}[,:;.!]?[ \t]*(.?)/gmu, (_, next: string) => next.toLocaleUpperCase(LOCALE))
    .replace(/[ \t]*\{nome\}/g, '')
  return fields.fill(unnamed, values)
}

/**
 * The first field in braces that cannot be filled, or null: one that does not exist ("{cognome}"), or a
 * session field when the message does not go to a session.
 */
export function fieldIssue(text: string, hasSession = true): string | null {
  for (const [field, name] of text.matchAll(FIELD)) {
    if (!fields.isField(name!)) return fields.unknown(field)
    if (!hasSession && name !== 'nome') {
      return `${field} si compila solo se scrivi alle famiglie o allo staff di una sessione.`
    }
  }
  return null
}

/** What stops a message from leaving as written, or null. */
export function messageIssue(text: string, hasSession: boolean): string | null {
  const blank = TO_COMPLETE.exec(text)
  return blank ? `Completa ${blank[0]} prima dell’invio.` : fieldIssue(text, hasSession)
}
