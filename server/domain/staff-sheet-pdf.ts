// The personal sheet of a person of the staff or the v-team as a PDF, as the template of the Fondazione has it (docs/spec.md
// 3.4): the stripe, the name and the logo, the numbered cards, the declaration with its signature lines. Measures are those
// of the template, in millimetres from the top left corner, type in points. The questions of the form change: the cards
// after the first pair up two by two while they are short, the others take the whole width, and what does not fit
// goes on as many A4 pages as it needs. Explicit imports only.
import fontkit from '@pdf-lib/fontkit'
import {
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSpacing,
  type PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from 'pdf-lib'
import { FOUNDATION, FOUNDATION_LINES } from '../../shared/content/foundation'
import { LOCALE, enumLabel, type StaffTeam } from '../../shared/utils/constants'
import { newPdf, textLines, toWinAnsi } from './pdf'
import { BODY, BODY_BOLD, DISPLAY, DISPLAY_SMALL, LOGO, MARK, MONO, MOTTO } from './staff-sheet-assets'

export interface SheetPdfField {
  label: string
  value: string
  /** A code to read letter by letter, a short value in a pill, an email that on two lines breaks at the «@». */
  look?: 'code' | 'pill' | 'email'
}
export interface SheetPdfCard {
  title: string
  fields: SheetPdfField[]
}
export interface SheetPdf {
  name: string
  team: StaffTeam
  /** «Dati personali», the first card, always as wide as the page. */
  personal: SheetPdfField[]
  cards: SheetPdfCard[]
}

const KICKER = 'Scheda riepilogativa dei dati personali'
const PURPOSE = {
  lead: 'Finalità del documento.',
  text: 'La presente scheda riepiloga i dati anagrafici e le informazioni comunicati dalla persona interessata. Tali dati costituiscono la base per lo svolgimento degli adempimenti previsti per la collaborazione con Invictus Camp.',
}
const PERSONAL_TITLE = 'Dati personali'
/** The title of the section the form starts with, whatever it is in the form. */
export const COLLABORATION_TITLE = 'Dati per la collaborazione'
const DECLARATION_TITLE = 'Dichiarazione'
const DECLARATION =
  'Con la sottoscrizione della presente scheda si dichiara che i dati riportati sono veritieri, corretti e aggiornati, e ci si impegna a comunicare tempestivamente a Invictus Camp ogni eventuale variazione.'
const SIGNATURE_LINES = ['Luogo e data', 'Firma']
const MOTTO_TEXT = 'from joy to equality'

// ─── Measures and styles ───────────────────────────────────────────────────────────────────────────

const PT = 72 / 25.4
const PAGE = { width: 210, height: 297 }
export const MARGIN = 16
export const WIDTH = PAGE.width - MARGIN * 2
const TOP = 20
/** The line over the footer: a card ends before it. */
const FOOTER = 270.3
export const BOTTOM = FOOTER - 2
export const GAP = 5
const HALF = (WIDTH - GAP) / 2
export const HAIRLINE = 0.265
/** What the number of the page takes beside the running head. */
const PAGE_NUMBER = 40
const CARD = { border: 1.6, radius: 4, top: 5, side: 6, bottom: 5.5 }
const BADGE = 6
const TITLE_GAP = 2.5
const TITLE_AFTER = 4
const ROW_GAP = 3.6
const COLUMN_GAP = 6
const SIGNATURE = { before: 8, height: 13, gap: 8, label: 1.82 }
/** The tallest card that goes in half a page's width, with another one beside it. */
const HALF_MAX = 85
/** In a wide card a question or an answer of more lines than these takes the whole width. */
const COLUMN_LINES = 3

const hex = (value: string): RGB => {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16) / 255)
  return rgb(r!, g!, b!)
}
export const NAVY = hex('#1e2340')
export const MUTED = hex('#5b6178')
export const SOFT = hex('#8a8fa3')
const CREAM = hex('#faf7f2')
export const PAPER = hex('#fffdf9')
export const LINE = hex('#e7e1d6')

interface Accent {
  solid: RGB
  text: RGB
  tint: RGB
}
export const BLUE: Accent = { solid: hex('#2177bb'), text: hex('#1d6aa6'), tint: hex('#e3eef8') }
const GREEN: Accent = { solid: hex('#008d36'), text: hex('#007a2f'), tint: hex('#e2f2e7') }
const ORANGE: Accent = { solid: hex('#f29100'), text: hex('#b85f00'), tint: hex('#fff1dc') }
const PURPLE: Accent = { solid: hex('#93197f'), text: hex('#93197f'), tint: hex('#f5e6f2') }
const STRIPE = [BLUE, GREEN, ORANGE, PURPLE]
/** The cards take these in turn; purple is the declaration's. */
const CARD_ACCENTS = [BLUE, GREEN, ORANGE]

/** The faces, and what each rises over and falls under its baseline, in ems. */
const FACES = {
  regular: { data: BODY, ascent: 0.95, descent: 0.29 },
  bold: { data: BODY_BOLD, ascent: 0.95, descent: 0.29 },
  display: { data: DISPLAY, ascent: 0.93, descent: 0.27 },
  title: { data: DISPLAY_SMALL, ascent: 0.93, descent: 0.27 },
  motto: { data: MOTTO, ascent: 0.93, descent: 0.27 },
  mono: { data: MONO, ascent: 0.78, descent: 0.34 },
}
type Face = keyof typeof FACES
export type Fonts = Record<Face, PDFFont>

export interface Style {
  face: Face
  /** Points. */
  size: number
  /** The height of a line, in millimetres. */
  line: number
  color: RGB
  /** Between two letters, in ems. */
  spacing?: number
}
export const lineOf = (size: number, height: number) => (size / PT) * height
export const STYLES = {
  kicker: { face: 'bold', size: 8.5, line: 3.7, color: BLUE.text, spacing: 0.16 },
  name: { face: 'display', size: 25, line: lineOf(25, 1.02), color: NAVY },
  subtitle: { face: 'regular', size: 9.5, line: 4.23, color: MUTED },
  purpose: { face: 'regular', size: 10, line: lineOf(10, 1.5), color: MUTED },
  purposeLead: { face: 'bold', size: 10, line: lineOf(10, 1.5), color: NAVY },
  title: { face: 'title', size: 12.5, line: 5.29, color: NAVY },
  number: { face: 'title', size: 9, line: BADGE, color: NAVY },
  label: { face: 'bold', size: 7.5, line: 3.18, color: SOFT, spacing: 0.1 },
  value: { face: 'bold', size: 11, line: lineOf(11, 1.25), color: NAVY },
  code: { face: 'mono', size: 11, line: lineOf(11, 1.25), color: NAVY, spacing: 0.06 },
  pill: { face: 'bold', size: 10.5, line: lineOf(10.5, 1.25), color: NAVY },
  declaration: { face: 'regular', size: 10.5, line: lineOf(10.5, 1.45), color: NAVY },
  footer: { face: 'regular', size: 7.8, line: 3.44, color: MUTED },
  footerName: { face: 'bold', size: 7.8, line: 3.44, color: MUTED },
  footerMotto: { face: 'motto', size: 7.8, line: 3.44, color: BLUE.text },
} satisfies Record<string, Style>
const PILL = { x: 3.2, y: 0.8 }
const LABEL_AFTER = 1

// ─── The contents of a card, measured ──────────────────────────────────────────────────────────────

interface Line {
  text: string
  style: Style
  height: number
}
/** A field in a row, `x` from the left of the card's text. */
interface Cell {
  x: number
  lines: Line[]
}
type Row = Cell[]
interface Card {
  number: number
  accent: Accent
  title: string[]
  rows: Row[]
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const rowHeight = (row: Row) => Math.max(...row.map(cell => sum(cell.lines.map(line => line.height))))
const rowsHeight = (rows: Row[]) => sum(rows.map(rowHeight)) + ROW_GAP * Math.max(rows.length - 1, 0)
const titleHeight = (title: string[]) => Math.max(BADGE, title.length * STYLES.title.line)
/** What a card takes around its rows. */
const frameHeight = (card: Card) => CARD.border + CARD.top + titleHeight(card.title) + TITLE_AFTER + CARD.bottom
const cardHeight = (card: Card) => frameHeight(card) + rowsHeight(card.rows)
const innerWidth = (width: number) => width - CARD.side * 2

const spacingOf = (style: Style) => (style.spacing ?? 0) * style.size

const letterWidths = new WeakMap<PDFFont, Map<string, number>>()
/** A letter's width in ems, read once per font: none of them kerns, a text is as wide as its letters. */
function letterWidth(font: PDFFont, letter: string): number {
  let widths = letterWidths.get(font)
  if (!widths) letterWidths.set(font, (widths = new Map()))
  let width = widths.get(letter)
  if (width === undefined) widths.set(letter, (width = font.widthOfTextAtSize(letter, 1)))
  return width
}
/** Millimetres. The letters of `text` are spaced, the last one too, as in the template. */
export function widthOf(fonts: Fonts, text: string, style: Style): number {
  const font = fonts[style.face]
  let width = 0
  for (const letter of text) width += letterWidth(font, letter) * style.size + spacingOf(style)
  return width / PT
}
export function wrapped(fonts: Fonts, text: string, style: Style, width: number): string[] {
  return textLines(fonts[style.face], text, width, part => widthOf(fonts, part, style))
}
export const upper = (text: string) => text.toLocaleUpperCase(LOCALE)

const isLabel = (line: Line) => line.style === STYLES.label
const labelCount = (lines: Line[]) => lines.filter(isLabel).length

function valueLines(fonts: Fonts, { value, look }: SheetPdfField, width: number): Line[] {
  if (look === 'pill') {
    const { pill } = STYLES
    const lines = wrapped(fonts, value, pill, width - PILL.x * 2)
    if (lines.length === 1) return [{ text: lines[0]!, style: pill, height: pill.line + PILL.y * 2 }]
  }
  const style = look === 'code' ? STYLES.code : STYLES.value
  const broken = look === 'email' && widthOf(fonts, value, style) > width ? value.replace('@', '\n@') : value
  return wrapped(fonts, broken, style, width).map(text => ({ text, style, height: style.line }))
}

function cellLines(fonts: Fonts, field: SheetPdfField, width: number): Line[] {
  const { label } = STYLES
  const labels = wrapped(fonts, upper(field.label), label, width)
  return [
    ...labels.map((text, at) => ({
      text,
      style: label,
      height: label.line + (at === labels.length - 1 ? LABEL_AFTER : 0),
    })),
    ...valueLines(fonts, field, width),
  ]
}

/** The fields in `columns`, row after row; a long answer takes a row of its own. */
function fieldRows(fonts: Fonts, fields: SheetPdfField[], width: number, columns: number): Row[] {
  const column = (width - COLUMN_GAP * (columns - 1)) / columns
  const rows: Row[] = []
  let open: Row | null = null
  for (const field of fields) {
    const lines = cellLines(fonts, field, column)
    const labels = labelCount(lines)
    if (columns > 1 && Math.max(labels, lines.length - labels) > COLUMN_LINES) {
      rows.push([{ x: 0, lines: cellLines(fonts, field, width) }])
      open = null
      continue
    }
    if (!open || open.length === columns) rows.push((open = []))
    open.push({ x: open.length * (column + COLUMN_GAP), lines })
  }
  return rows
}

/**
 * The part of a row that fits in `room` and the rest; nothing when that leaves fewer than two lines of an answer. In a
 * page of its `own` a line is enough.
 */
function cutRow(row: Row, room: number, own: boolean): [Row, Row] | null {
  const head: Row = []
  const tail: Row = []
  for (const { x, lines } of row) {
    let left = room
    let taken = 0
    while (taken < lines.length && lines[taken]!.height <= left) left -= lines[taken++]!.height
    if (taken < Math.min(lines.length, own ? 1 : labelCount(lines) + 2)) return null
    head.push({ x, lines: lines.slice(0, taken) })
    tail.push({ x, lines: lines.slice(taken) })
  }
  return [head, tail]
}

/** The rows that fit in `room`, the last one cut if it can be, and the rest. */
function cutRows(rows: Row[], room: number, own: boolean): [Row[], Row[]] {
  let left = room
  for (const [at, row] of rows.entries()) {
    const height = rowHeight(row)
    if (height > left) {
      const [before, after] = [rows.slice(0, at), rows.slice(at + 1)]
      const cut = cutRow(row, left, own && !at)
      return cut
        ? [
            [...before, cut[0]],
            [cut[1], ...after],
          ]
        : [before, [row, ...after]]
    }
    left -= height + ROW_GAP
  }
  return [rows, []]
}

// ─── Drawing ───────────────────────────────────────────────────────────────────────────────────────

const fromTop = (y: number) => (PAGE.height - y) * PT

export function drawLine(page: PDFPage, fonts: Fonts, text: string, x: number, top: number, style: Style) {
  const font = fonts[style.face]
  const { ascent, descent } = FACES[style.face]
  const em = style.size / PT
  const baseline = top + (style.line - (ascent + descent) * em) / 2 + ascent * em
  page.pushOperators(pushGraphicsState(), setCharacterSpacing(spacingOf(style)))
  page.drawText(text, { x: x * PT, y: fromTop(baseline), size: style.size, font, color: style.color })
  page.pushOperators(popGraphicsState())
}

/** Lines of one style under each other; returns where they end. */
export function drawLines(page: PDFPage, fonts: Fonts, lines: string[], x: number, top: number, style: Style): number {
  for (const [at, line] of lines.entries()) drawLine(page, fonts, line, x, top + at * style.line, style)
  return top + lines.length * style.line
}

export function drawBox(page: PDFPage, x: number, top: number, width: number, height: number, color: RGB) {
  page.drawRectangle({ x: x * PT, y: fromTop(top + height), width: width * PT, height: height * PT, color })
}

/** An SVG path in millimetres, filled, its origin at `x`, `top`. */
export function drawShape(page: PDFPage, path: string, x: number, top: number, color: RGB) {
  page.drawSvgPath(path, { x: x * PT, y: fromTop(top), scale: PT, color })
}

/** A rectangle with rounded corners: `left` the radius of the two on the left, `right` of the others. */
export function roundedPath(width: number, height: number, left: number, right = left): string {
  return [
    `M ${left} 0 H ${width - right} A ${right} ${right} 0 0 1 ${width} ${right}`,
    `V ${height - right} A ${right} ${right} 0 0 1 ${width - right} ${height}`,
    `H ${left} A ${left} ${left} 0 0 1 0 ${height - left} V ${left} A ${left} ${left} 0 0 1 ${left} 0 Z`,
  ].join(' ')
}

/** The coloured top edge of a card: it thins out along the two corners. */
function edgePath(width: number): string {
  const { radius: r, border } = CARD
  const inner = r - border
  return [
    `M 0 ${r} A ${r} ${r} 0 0 1 ${r} 0 H ${width - r} A ${r} ${r} 0 0 1 ${width} ${r}`,
    `A ${r} ${inner} 0 0 0 ${width - r} ${border} H ${r} A ${r} ${inner} 0 0 0 0 ${r} Z`,
  ].join(' ')
}

/** The card and its title, `height` tall; returns where its contents start. */
function drawFrame(page: PDFPage, fonts: Fonts, card: Card, x: number, top: number, width: number, height: number) {
  drawShape(page, roundedPath(width, height, CARD.radius), x, top, PAPER)
  drawShape(page, edgePath(width), x, top, card.accent.solid)
  const left = x + CARD.side
  const head = top + CARD.border + CARD.top
  const title = titleHeight(card.title)
  page.drawCircle({
    x: (left + BADGE / 2) * PT,
    y: fromTop(head + title / 2),
    size: (BADGE / 2) * PT,
    color: card.accent.tint,
  })
  const number = String(card.number)
  const numberX = left + (BADGE - widthOf(fonts, number, STYLES.number)) / 2
  const numberStyle = { ...STYLES.number, color: card.accent.text }
  drawLine(page, fonts, number, numberX, head + (title - BADGE) / 2, numberStyle)
  const first = head + (title - card.title.length * STYLES.title.line) / 2
  drawLines(page, fonts, card.title, left + BADGE + TITLE_GAP, first, STYLES.title)
  return { left, top: head + title + TITLE_AFTER }
}

function drawCard(page: PDFPage, fonts: Fonts, card: Card, x: number, top: number, width: number, height: number) {
  const body = drawFrame(page, fonts, card, x, top, width, height)
  let y = body.top
  for (const row of card.rows) {
    for (const cell of row) {
      let lineTop = y
      for (const line of cell.lines) {
        const left = body.left + cell.x
        if (line.style === STYLES.pill) {
          const pill = { width: widthOf(fonts, line.text, line.style) + PILL.x * 2, height: line.height }
          drawShape(page, roundedPath(pill.width, pill.height, pill.height / 2), left, lineTop, card.accent.tint)
          const style = { ...line.style, color: card.accent.text }
          drawLine(page, fonts, line.text, left + PILL.x, lineTop + PILL.y, style)
        } else drawLine(page, fonts, line.text, left, lineTop, line.style)
        lineTop += line.height
      }
    }
    y += rowHeight(row) + ROW_GAP
  }
}

export interface Run {
  text: string
  style: Style
}
/** Runs of different styles one after the other, on one line. */
export function drawRuns(page: PDFPage, fonts: Fonts, runs: Run[], x: number, top: number) {
  for (const { text, style } of runs) {
    drawLine(page, fonts, text, x, top, style)
    x += widthOf(fonts, text, style)
  }
}
/**
 * The words of `runs` in lines of at most `width`, broken at the spaces: a run may start inside a word («DICHIARA» in
 * bold, then «,»), a word wider than the line (an address) is cut where it must. A "\n" breaks the line; a letter the
 * fonts lack becomes its plain form, as everywhere in the PDFs (toWinAnsi).
 */
export function runLines(fonts: Fonts, runs: Run[], width: number): Run[][] {
  const lines: Run[][] = [[]]
  let used = 0
  let spaced = false
  const breakLine = () => {
    lines.push([])
    used = 0
    spaced = false
  }
  const place = (text: string, style: Style) => {
    let space = spaced && lines.at(-1)!.length ? ' ' : ''
    if (space && used + widthOf(fonts, space + text, style) > width) {
      breakLine()
      space = ''
    }
    lines.at(-1)!.push({ text: space + text, style })
    used += widthOf(fonts, space + text, style)
    spaced = false
  }
  for (const { text, style } of runs) {
    for (const [at, part] of text.split('\n').entries()) {
      if (at) breakLine()
      for (const piece of toWinAnsi(fonts[style.face], part).split(/( +)/)) {
        if (piece.startsWith(' ')) spaced = true
        else if (piece) {
          for (const [index, chunk] of wrapped(fonts, piece, style, width).entries()) {
            if (index) breakLine()
            place(chunk, style)
          }
        }
      }
    }
  }
  return lines
}

/** A new page with what they all have: the background, the stripe, the faint mark and the footer. */
export function newPage(pdf: PDFDocument, fonts: Fonts, mark: PDFImage): PDFPage {
  const page = pdf.addPage([PAGE.width * PT, PAGE.height * PT])
  drawBox(page, 0, 0, PAGE.width, PAGE.height, CREAM)
  const width = 105
  const height = (width * mark.height) / mark.width
  page.drawImage(mark, {
    x: (PAGE.width + 28 - width) * PT,
    y: -26 * PT,
    width: width * PT,
    height: height * PT,
    opacity: 0.06,
  })
  for (const [at, accent] of STRIPE.entries()) {
    const band = PAGE.width / STRIPE.length
    drawBox(page, at * band, 0, band, 3.2, accent.solid)
  }
  drawBox(page, MARGIN, FOOTER, WIDTH, HAIRLINE, LINE)
  // The Fondazione's disclaimer (Nicola, 04/12/2026), as at the foot of the public pages and of every email.
  const top = FOOTER + HAIRLINE + 4
  const [owner, place] = FOUNDATION_LINES
  drawLine(page, fonts, owner, MARGIN, top, STYLES.footerName)
  const motto = MARGIN + WIDTH - widthOf(fonts, MOTTO_TEXT, STYLES.footerMotto)
  drawLine(page, fonts, MOTTO_TEXT, motto, top, STYLES.footerMotto)
  drawLine(page, fonts, `${place} · ${FOUNDATION.email}`, MARGIN, top + STYLES.footer.line, STYLES.footer)
  return page
}

/** What the head of a first page says: the kicker over the name, a line under it, what the document is for. */
interface PdfHead {
  kicker: string
  name: string
  subtitle: string
  purpose?: { lead: string; text: string }
}

/** The head of the first page: the name beside the logo, then what the document is for; returns where it ends. */
export function drawHead(page: PDFPage, fonts: Fonts, logo: PDFImage, head: PdfHead): number {
  const image = { width: 33, height: (33 * logo.height) / logo.width }
  const name = wrapped(fonts, head.name, STYLES.name, WIDTH - image.width - 10)
  const afterKicker = 2.2
  const beforeSubtitle = 2.4
  const text = STYLES.kicker.line + afterKicker + name.length * STYLES.name.line + beforeSubtitle + STYLES.subtitle.line
  const height = Math.max(image.height, text)
  page.drawImage(logo, {
    x: (MARGIN + WIDTH - image.width) * PT,
    y: fromTop(TOP + (height + image.height) / 2),
    width: image.width * PT,
    height: image.height * PT,
  })
  let y = TOP + (height - text) / 2
  drawLine(page, fonts, upper(head.kicker), MARGIN, y, STYLES.kicker)
  y = drawLines(page, fonts, name, MARGIN, y + STYLES.kicker.line + afterKicker, STYLES.name)
  drawLine(page, fonts, toWinAnsi(fonts.regular, head.subtitle), MARGIN, y + beforeSubtitle, STYLES.subtitle)
  const rule = TOP + height + 6
  drawBox(page, MARGIN, rule, WIDTH, HAIRLINE, LINE)
  if (!head.purpose) return rule + HAIRLINE

  const box = { top: rule + HAIRLINE + 6, border: 1.2, x: 5, y: 4 }
  const runs: Run[] = [
    { text: head.purpose.lead, style: STYLES.purposeLead },
    { text: head.purpose.text, style: STYLES.purpose },
  ]
  const lines = runLines(fonts, runs, WIDTH - box.border - box.x * 2)
  const boxHeight = lines.length * STYLES.purpose.line + box.y * 2
  drawBox(page, MARGIN, box.top, box.border, boxHeight, NAVY)
  drawShape(page, roundedPath(WIDTH - box.border, boxHeight, 0, 3), MARGIN + box.border, box.top, PAPER)
  for (const [at, line] of lines.entries()) {
    const lineTop = box.top + box.y + at * STYLES.purpose.line
    drawRuns(page, fonts, line, MARGIN + box.border + box.x, lineTop)
  }
  return box.top + boxHeight
}

/** The head of the pages after the first: what the document is and whose; returns where it ends. */
export function drawRunningHead(page: PDFPage, fonts: Fonts, text: string): number {
  const lines = wrapped(fonts, upper(text), STYLES.kicker, WIDTH - PAGE_NUMBER)
  const rule = drawLines(page, fonts, lines, MARGIN, TOP, STYLES.kicker) + 4
  drawBox(page, MARGIN, rule, WIDTH, HAIRLINE, LINE)
  return rule + HAIRLINE
}
export function drawPageNumber(page: PDFPage, fonts: Fonts, text: string) {
  const top = TOP + (STYLES.kicker.line - STYLES.subtitle.line) / 2
  drawLine(page, fonts, text, MARGIN + WIDTH - widthOf(fonts, text, STYLES.subtitle), top, STYLES.subtitle)
}

/** The declaration with its two lines to sign: never across two pages. */
function declarationOf(fonts: Fonts, number: number) {
  const card: Card = { number, accent: PURPLE, title: [DECLARATION_TITLE], rows: [] }
  const lines = wrapped(fonts, DECLARATION, STYLES.declaration, innerWidth(WIDTH))
  const height = frameHeight(card) + lines.length * STYLES.declaration.line + SIGNATURE.before + SIGNATURE.height
  const draw = (page: PDFPage, top: number) => {
    const body = drawFrame(page, fonts, card, MARGIN, top, WIDTH, height)
    const end = drawLines(page, fonts, lines, body.left, body.top, STYLES.declaration)
    const line = end + SIGNATURE.before + SIGNATURE.height
    const width = (innerWidth(WIDTH) - SIGNATURE.gap) / 2
    for (const [at, label] of SIGNATURE_LINES.entries()) {
      const x = body.left + at * (width + SIGNATURE.gap)
      drawBox(page, x, line - HAIRLINE, width, HAIRLINE, NAVY)
      drawLine(page, fonts, upper(label), x, line + SIGNATURE.label, STYLES.label)
    }
  }
  return { height, draw }
}

// ─── The sheet ─────────────────────────────────────────────────────────────────────────────────────

export const bytes = (base64: string) => Buffer.from(base64, 'base64')

export async function loadFonts(pdf: PDFDocument): Promise<Fonts> {
  pdf.registerFontkit(fontkit)
  const fonts = Object.entries(FACES).map(async ([face, { data }]) => [face, await pdf.embedFont(bytes(data))])
  return Object.fromEntries(await Promise.all(fonts)) as Fonts
}

export async function staffSheetPdf(title: string, sheet: SheetPdf): Promise<Uint8Array> {
  const pdf = await newPdf(title)
  const fonts = await loadFonts(pdf)
  const [logo, mark] = await Promise.all([pdf.embedPng(bytes(LOGO)), pdf.embedPng(bytes(MARK))])

  let page = newPage(pdf, fonts, mark)
  const head: PdfHead = {
    kicker: KICKER,
    name: sheet.name,
    subtitle: `${enumLabel('staffTeam', sheet.team)} Invictus Camp · ${FOUNDATION.name}`,
    purpose: PURPOSE,
  }
  let y = drawHead(page, fonts, logo, head) + GAP
  let pageTop = y
  const turn = () => {
    page = newPage(pdf, fonts, mark)
    pageTop = y = drawRunningHead(page, fonts, `${KICKER} · ${sheet.name}`) + GAP
  }
  /** On this page if `height` fits, otherwise on a new one. */
  const keepTogether = (height: number) => {
    if (y + height > BOTTOM && y > pageTop) turn()
  }

  const titleLines = (title: string, width: number) =>
    wrapped(fonts, title, STYLES.title, innerWidth(width) - BADGE - TITLE_GAP)
  const cardOf = (number: number, content: SheetPdfCard, width: number, columns: number): Card => ({
    number,
    accent: CARD_ACCENTS[(number - 1) % CARD_ACCENTS.length]!,
    title: titleLines(content.title, width),
    rows: fieldRows(fonts, content.fields, innerWidth(width), columns),
  })
  /** As wide as the page; a tall one goes on in the next pages. */
  const placeWide = (number: number, content: SheetPdfCard, columns: number) => {
    let card = cardOf(number, content, WIDTH, columns)
    if (cardHeight(card) <= HALF_MAX) keepTogether(cardHeight(card))
    for (;;) {
      const own = y === pageTop && pdf.getPageCount() > 1
      const [head, tail] = cutRows(card.rows, BOTTOM - y - frameHeight(card), own)
      if (head.length) {
        const part = { ...card, rows: head }
        drawCard(page, fonts, part, MARGIN, y, WIDTH, cardHeight(part))
        y += cardHeight(part) + GAP
        if (!tail.length) return
        card = { ...card, title: titleLines(`${content.title} (segue)`, WIDTH) }
      }
      card = { ...card, rows: tail }
      turn()
    }
  }

  placeWide(1, { title: PERSONAL_TITLE, fields: sheet.personal }, 3)
  for (let at = 0; at < sheet.cards.length;) {
    const pair = sheet.cards.slice(at, at + 2).map((content, beside) => cardOf(at + beside + 2, content, HALF, 1))
    const height = Math.max(...pair.map(cardHeight))
    if (pair.length < 2 || height > HALF_MAX) {
      placeWide(at + 2, sheet.cards[at]!, 2)
      at += 1
      continue
    }
    keepTogether(height)
    for (const [beside, card] of pair.entries()) {
      drawCard(page, fonts, card, MARGIN + beside * (HALF + GAP), y, HALF, height)
    }
    y += height + GAP
    at += 2
  }
  const declaration = declarationOf(fonts, sheet.cards.length + 2)
  keepTogether(declaration.height)
  declaration.draw(page, y)

  const pages = pdf.getPages()
  for (const [at, following] of pages.entries()) {
    if (at) drawPageNumber(following, fonts, `Pagina ${at + 1} di ${pages.length}`)
  }
  return pdf.save()
}
