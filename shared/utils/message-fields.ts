// The fields of a written message filled for each recipient (docs/spec.md, 3.7), and the parts in square
// brackets that a template leaves to complete by hand before sending.
import { LOCALE } from './constants'
import type { DayRange } from './dates'
import { formatDayRange } from './format'
import { applyEdits, FIELD, textFields, type TextEdit } from './plain-text'
import { editNodes, parseRichText, richTextHtml, type RichNode } from './rich-text'

/** {nome}: the first name of the recipient; {sessione} and {date}: the title and the days of the session. */
export const MESSAGE_FIELDS = ['nome', 'sessione', 'date'] as const
type MessageField = (typeof MESSAGE_FIELDS)[number]
export type MessageFieldValues = Partial<Record<MessageField, string>>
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
): MessageFieldValues {
  return {
    nome: firstName,
    sessione: session?.title,
    date: session ? formatDayRange(session.startDate, session.endDate, 'long') : undefined,
  }
}

/**
 * Where the values go in a text; fields without a value, and anything else in braces, stay as they are. For a
 * contact without a name «Ciao {nome},» becomes «Ciao,», and «{nome}, ti aspettiamo» starts from «Ti aspettiamo».
 */
function fieldEdits(text: string, values: MessageFieldValues): TextEdit[] {
  const edits: TextEdit[] = []
  for (const match of text.matchAll(FIELD)) {
    const name = match[1]!
    const value = fields.isField(name) ? values[name] : undefined
    if (value === undefined) continue
    const end = match.index + match[0].length
    if (value) {
      edits.push({ start: match.index, end, text: value })
      continue
    }
    const before = text.slice(edits.at(-1)?.end ?? 0, match.index)
    if (match.index > 0 && text[match.index - 1] !== '\n') {
      edits.push({ start: match.index - /[ \t]*$/.exec(before)![0].length, end, text: '' })
      continue
    }
    const next = end + /^(?:[,:;.!][ \t]*|[ \t]+)?/.exec(text.slice(end))![0].length
    edits.push({ start: match.index, end: next, text: '' })
    const [letter] = /^\p{Ll}/u.exec(text.slice(next)) ?? []
    if (letter) edits.push({ start: next, end: next + letter.length, text: letter.toLocaleUpperCase(LOCALE) })
  }
  return edits
}

/** Writes the values in a plain text, the subject. */
export function fillMessageFields(text: string, values: MessageFieldValues): string {
  return applyEdits(text, fieldEdits(text, values))
}

/** Writes the values in a formatted text, the body (shared/utils/rich-text.ts), in place. */
export function fillMessageNodes(nodes: RichNode[], values: MessageFieldValues): RichNode[] {
  return editNodes(nodes, line => fieldEdits(line, values))
}

/** The same from HTML to HTML. */
export function fillMessageBody(html: string, values: MessageFieldValues): string {
  return richTextHtml(fillMessageNodes(parseRichText(html), values))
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
