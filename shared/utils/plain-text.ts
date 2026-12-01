// Plain text the administration writes (a message, the release of a family): its paragraphs, and the fields
// in braces it fills by itself for each recipient.
import { orList } from './format'

/**
 * The paragraphs of a text: blank lines separate them, a single line break stays one (joined by `lineBreak`).
 * Lines lose their trailing spaces, paragraphs their blank edges, empty paragraphs go.
 */
export function textParagraphs(text: string, lineBreak = '\n'): string[] {
  return text
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .split(/\n[ \t]*\n/)
    .map(paragraph =>
      paragraph
        .split('\n')
        .map(line => line.trimEnd())
        .join(lineBreak)
        .trim(),
    )
    .filter(Boolean)
}

/** A field written well: letters, digits, underscore. */
export const FIELD = /\{([\p{L}\d_]+)\}/gu

/** What takes the place of a stretch of text. */
export interface TextEdit {
  start: number
  end: number
  text: string
}

/** Applies the edits, in order and never overlapping, to a text. */
export function applyEdits(text: string, edits: TextEdit[]): string {
  let result = ''
  let from = 0
  for (const edit of edits) {
    result += text.slice(from, edit.start) + edit.text
    from = edit.end
  }
  return result + text.slice(from)
}

/** The fields of one kind of text: which names exist, how to fill them, what to say of one that does not exist. */
export function textFields<Name extends string>(names: readonly Name[]) {
  const isField = (name: string): name is Name => (names as readonly string[]).includes(name)
  const list = orList(names.map(name => `{${name}}`))
  /** Where the values go; fields without a value, and anything else in braces, stay as they are. */
  const edits = (text: string, values: Partial<Record<Name, string>>): TextEdit[] =>
    [...text.matchAll(FIELD)].flatMap(match => {
      const name = match[1]!
      const value = isField(name) ? values[name] : undefined
      return value === undefined ? [] : [{ start: match.index, end: match.index + match[0].length, text: value }]
    })
  return {
    isField,
    edits,
    /** Writes the values in. */
    fill: (text: string, values: Partial<Record<Name, string>>) => applyEdits(text, edits(text, values)),
    /** What to say of a field in braces that does not fill itself. */
    unknown: (field: string) => `${field} non si compila da solo: usa ${list}.`,
  }
}
