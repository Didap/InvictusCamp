// The release (liberatoria) of a person (docs/spec.md 3.8), as the Fondazione wrote it: one text per kind
// (RELEASE_KINDS), edited from /admin/famiglie/liberatoria (table release_texts; until the first save the texts of
// release-texts.ts), formatted (titles, bold, lists) and filled with who signs, who takes part, the emergency
// contacts, the family's choice on photos and its consent on health data. Signed in Documenti, its PDF drawn by
// server/domain/release-pdf.ts from the blocks below. No health data: no field carries any.
import type { ReleaseKind } from '../utils/constants'
import { andList, formatDay } from '../utils/format'
import { FIELD, textFields } from '../utils/plain-text'
import { isRichParent, parseRichText, richTextContent, type RichNode } from '../utils/rich-text'
import type { PhotoUse } from './family-form'
import { FOUNDATION } from './foundation'

export interface ReleasePerson {
  name: string
  birthDate: string | null
  birthPlace: string
  fiscalCode: string
}

/** What the release of one person is written from: its digest says when to make it again. */
export interface ReleaseInput {
  kind: ReleaseKind
  /** Who signs, «il sottoscritto»: the holder of the family's account. */
  signer: ReleasePerson & { residence: string; phone: string; email: string }
  /** Who takes part, when someone else signs for them: a minor, or an adult the holder represents as guardian. */
  participant: ReleasePerson | null
  /** The emergency contacts of the family's data, one or two. */
  contacts: { name: string; phone: string }[]
  photoUse: PhotoUse
  /** The family's explicit consent to the processing of health data (`families.healthDataConsentAt`). */
  healthConsent: boolean
}

/** Alone in a paragraph, each becomes a table. */
const TABLES = ['firmatario', 'partecipante', 'ente', 'contatti'] as const
/** At the start of a paragraph: a ticked box, the box of the consent on health data, of an option on photos, a line to sign. */
const MARKS = ['casella', 'consenso_salute', 'uso_esterno', 'uso_interno', 'nessun_uso', 'firma'] as const
type TableField = (typeof TABLES)[number]
type MarkField = (typeof MARKS)[number]
export const RELEASE_FIELDS = [...TABLES, ...MARKS] as const
const fields = textFields(RELEASE_FIELDS)

/** The box of each option of the question on photos: the family's choice is the one ticked. */
const PHOTO_MARKS = { uso_esterno: 'promotional', uso_interno: 'private', nessun_uso: 'none' } as const

export const RELEASE_TEXT_MAX = 100_000

/** The help under the text in the editor. */
export const RELEASE_FIELDS_HELP =
  'Si compilano da soli per ogni persona. Da soli in un paragrafo diventano una tabella: {firmatario} (chi firma), {partecipante} (il minore o la persona con tutore: solo nel testo per loro), {ente} (i dati della Fondazione), {contatti} (i contatti di emergenza). All’inizio di un paragrafo: {casella} diventa una casella spuntata; {consenso_salute} la casella del consenso ai dati sulla salute, spuntata se la famiglia l’ha dato; {uso_esterno}, {uso_interno} e {nessun_uso} le caselle della scelta su foto e video, spuntata quella della famiglia; {firma} una riga da firmare, con le parole del paragrafo sotto (due di seguito stanno affiancate).'

export const releaseTitle = (name: string) => `Liberatoria · ${name}`

/** The boxes ticked before the code, for each signature of the Fondazione's form (server/domain/signatures.ts). */
export const RELEASE_APPROVALS = [
  { id: 'privacy', label: 'Ho letto l’informativa privacy e presto i consensi spuntati nel documento' },
  { id: 'image', label: 'Confermo la scelta sull’uso dell’immagine indicata nel documento' },
  { id: 'declaration', label: 'Ho letto tutto il modulo, ne ho compreso il contenuto e ne accetto le condizioni' },
  {
    id: 'clauses',
    label: 'Approvo specificamente le clausole elencate nell’ultimo articolo (artt. 1341 e 1342 del Codice civile)',
  },
] as const
export type ReleaseApproval = (typeof RELEASE_APPROVALS)[number]['id']
export const RELEASE_APPROVAL_IDS = RELEASE_APPROVALS.map(approval => approval.id) as [
  ReleaseApproval,
  ...ReleaseApproval[],
]

/** The people the editor's preview fills the texts with. */
export const SAMPLE_RELEASE_INPUTS: Record<ReleaseKind, ReleaseInput> = {
  adult: {
    kind: 'adult',
    signer: {
      name: 'Anna Rossi',
      birthDate: '1985-04-12',
      birthPlace: 'Taranto',
      fiscalCode: 'RSSNNA85D52L049X',
      residence: 'Via Roma 10, 74024 Manduria (TA)',
      phone: '+39 333 123 4567',
      email: 'anna.rossi@example.com',
    },
    participant: null,
    contacts: [
      { name: 'Marco Rossi', phone: '+39 333 765 4321' },
      { name: 'Lucia Bianchi', phone: '+39 099 123 456' },
    ],
    photoUse: 'private',
    healthConsent: true,
  },
  guardian: {
    kind: 'guardian',
    signer: {
      name: 'Anna Rossi',
      birthDate: '1985-04-12',
      birthPlace: 'Taranto',
      fiscalCode: 'RSSNNA85D52L049X',
      residence: 'Via Roma 10, 74024 Manduria (TA)',
      phone: '+39 333 123 4567',
      email: 'anna.rossi@example.com',
    },
    participant: { name: 'Luca Rossi', birthDate: '2015-06-21', birthPlace: 'Taranto', fiscalCode: 'RSSLCU15H21L049Y' },
    contacts: [{ name: 'Marco Rossi', phone: '+39 333 765 4321' }],
    photoUse: 'promotional',
    healthConsent: true,
  },
}

// ─── The text, checked ─────────────────────────────────────────────────────────────────────────────

/** Anything in braces on one line, written well or not: "{ ente }", "{data-nascita}", "{}". */
const BRACED = /\{[^{}\n]*\}/g
const fieldAt = (line: string) => /^\{([\p{L}\d_]+)\}/u.exec(line)?.[1]
const has = (lines: string[], name: string) => lines.some(line => line.includes(`{${name}}`))

/**
 * What stops the text from being a release of this kind, or null: a field it cannot fill, a brace left alone, a
 * table or a box out of its place (what the PDF would leave in braces), a field missing.
 */
export function releaseFieldIssue(body: string, kind: ReleaseKind): string | null {
  const lines = richTextContent(body).split('\n')
  for (const line of lines) {
    for (const [field] of line.matchAll(BRACED)) {
      if (!fields.isField(field.slice(1, -1))) return fields.unknown(field)
    }
    if (/[{}]/.test(line.replace(BRACED, ''))) {
      return 'C’è una parentesi graffa aperta o chiusa da sola: le graffe servono solo per i campi, come {ente}.'
    }
  }
  for (const block of releaseBlocks(body, SAMPLE_RELEASE_INPUTS[kind])) {
    const [field] = 'runs' in block ? (plain(block.runs).match(FIELD) ?? []) : []
    if (!field) continue
    return isTable(field.slice(1, -1))
      ? `${field} va da solo in un paragrafo: diventa una tabella.`
      : `${field} va all’inizio di un paragrafo.`
  }
  if (kind === 'adult' && has(lines, 'partecipante')) {
    return '{partecipante} c’è solo nella liberatoria per minori e persone con tutore: qui firma chi partecipa.'
  }
  const required = [
    'firmatario',
    ...(kind === 'guardian' ? ['partecipante'] : []),
    'contatti',
    'consenso_salute',
    ...Object.keys(PHOTO_MARKS),
  ]
  const missing = required.filter(name => !has(lines, name))
  if (!missing.length) return null
  return `${missing.length === 1 ? 'Manca' : 'Mancano'} ${andList(missing.map(name => `{${name}}`))}: la liberatoria li compila per ogni persona.`
}

// ─── The text, filled: blocks for the PDF ──────────────────────────────────────────────────────────

export interface ReleaseRun {
  text: string
  bold: boolean
}
export interface ReleaseRow {
  label: string
  value: string
}
export type ReleaseBlock =
  | { type: 'heading'; level: 2 | 3; runs: ReleaseRun[] }
  /** `marker` before the words: a bullet or a number; `depth` the level of the list, `quote` inside a quote. */
  | { type: 'paragraph'; runs: ReleaseRun[]; marker?: string; depth: number; quote: boolean }
  | { type: 'box'; checked: boolean; runs: ReleaseRun[]; depth: number }
  | { type: 'sign'; label: string }
  | { type: 'table'; rows: ReleaseRow[] }
  | { type: 'rule' }

function personRows(person: ReleasePerson): ReleaseRow[] {
  return [
    { label: 'Nome e cognome', value: person.name },
    { label: 'Data di nascita', value: formatDay(person.birthDate, 'long') },
    { label: 'Luogo di nascita', value: person.birthPlace },
    { label: 'Codice fiscale', value: person.fiscalCode },
  ]
}

function tableRows(field: TableField, input: ReleaseInput): ReleaseRow[] {
  switch (field) {
    case 'firmatario': {
      const { signer } = input
      return [
        ...personRows(signer),
        { label: 'Residenza', value: signer.residence },
        { label: 'Telefono', value: signer.phone },
        { label: 'Email', value: signer.email },
      ]
    }
    case 'partecipante':
      return input.participant ? personRows(input.participant) : []
    case 'ente':
      return [
        { label: 'Denominazione', value: FOUNDATION.name },
        { label: 'Sede legale', value: FOUNDATION.address },
        { label: 'Codice fiscale', value: FOUNDATION.fiscalCode },
        { label: 'Email', value: FOUNDATION.email },
        { label: 'PEC', value: FOUNDATION.certifiedEmail },
      ]
    case 'contatti':
      return input.contacts.map((contact, at) => ({
        label: `Contatto di emergenza ${at + 1}`,
        value: `${contact.name}, tel. ${contact.phone}`,
      }))
  }
}

const INLINE: readonly string[] = ['strong', 'em', 'u', 's', 'a', 'br']

/** The words of some inline nodes, bold where they are. A line break stays a "\n". */
function runsOf(nodes: RichNode[], bold = false): ReleaseRun[] {
  return nodes.flatMap((node): ReleaseRun[] => {
    if ('text' in node) return [{ text: node.text, bold }]
    if (!isRichParent(node)) return node.tag === 'br' ? [{ text: '\n', bold }] : []
    return runsOf(node.children, bold || node.tag === 'strong')
  })
}

/** The runs without their first `count` letters and the spaces after them. */
function dropStart(runs: ReleaseRun[], count: number): ReleaseRun[] {
  const rest: ReleaseRun[] = []
  let left = count
  for (const run of runs) {
    let text = run.text.slice(Math.min(left, run.text.length))
    left = Math.max(0, left - run.text.length)
    if (!rest.length) text = text.trimStart()
    if (text) rest.push({ ...run, text })
  }
  return rest
}

const plain = (runs: ReleaseRun[]) => runs.map(run => run.text).join('')
const isTable = (name: string | undefined): name is TableField => (TABLES as readonly string[]).includes(name ?? '')
const isMark = (name: string | undefined): name is MarkField => (MARKS as readonly string[]).includes(name ?? '')

/** A line of words as its block: a table, a box, a line to sign, or the words as they are. */
function lineBlock(
  runs: ReleaseRun[],
  input: ReleaseInput,
  place: { marker?: string; depth: number; quote: boolean },
): ReleaseBlock | null {
  const words = plain(runs).trim()
  if (!words) return null
  const field = fieldAt(words)
  if (isTable(field) && words === `{${field}}`) return { type: 'table', rows: tableRows(field, input) }
  if (!isMark(field)) return { type: 'paragraph', runs, ...place }
  const rest = dropStart(runs, plain(runs).indexOf('{') + field.length + 2)
  if (field === 'firma') return { type: 'sign', label: plain(rest).trim() || 'Firma' }
  const checked =
    field === 'casella' || (field === 'consenso_salute' ? input.healthConsent : PHOTO_MARKS[field] === input.photoUse)
  return { type: 'box', checked, runs: rest, depth: place.depth }
}

/**
 * The text of a release filled for one person, as blocks: headings, paragraphs and items of lists with their words
 * and bold, the tables, the boxes and the lines to sign of the fields. The same text and input give the same blocks.
 */
export function releaseBlocks(body: string, input: ReleaseInput): ReleaseBlock[] {
  const blocks: ReleaseBlock[] = []
  const walk = (nodes: RichNode[], depth: number, quote: boolean) => {
    let inline: RichNode[] = []
    const flush = () => {
      const block = lineBlock(runsOf(inline), input, { depth, quote })
      if (block) blocks.push(block)
      inline = []
    }
    for (const node of nodes) {
      if ('text' in node || INLINE.includes(node.tag)) {
        inline.push(node)
        continue
      }
      flush()
      if (!isRichParent(node)) blocks.push({ type: 'rule' })
      else if (node.tag === 'h2' || node.tag === 'h3') {
        const runs = runsOf(node.children)
        if (plain(runs).trim()) blocks.push({ type: 'heading', level: node.tag === 'h2' ? 2 : 3, runs })
      } else if (node.tag === 'p') {
        inline = node.children
        flush()
      } else if (node.tag === 'blockquote') walk(node.children, depth, true)
      else if (node.tag === 'ul' || node.tag === 'ol') {
        let number = node.start ?? 1
        for (const item of node.children.filter(isRichParent)) {
          // The first line of an item carries its marker; what follows in it (more lines, a list) stays indented.
          const first = blocks.length
          walk(item.children, depth + 1, quote)
          const block = blocks[first]
          const marker = node.tag === 'ol' ? `${number++}.` : '•'
          if (block?.type === 'paragraph' && block.depth === depth + 1) blocks[first] = { ...block, marker }
        }
      }
    }
    flush()
  }
  walk(parseRichText(body), 0, false)
  return blocks
}
