// Every document the gestionale makes as a PDF, in the look of the personal sheet (staff-sheet-pdf.ts, docs/spec.md
// 3.8): the stripe, a kicker over the name beside the logo, then blocks flowing over as many A4 pages as they need,
// titles in blue, tables, boxes and lines to sign (the blocks of shared/content/release.ts), the Fondazione's
// disclaimer at the foot of each page. The releases (releaseFile in releases.ts) and the documents of a session (mensa,
// alloggi, programma, gruppi) are made here. Measures in millimetres from the top left corner, type in points.
// Explicit imports only.
import type { PDFPage } from 'pdf-lib'
import type { ReleaseBlock, ReleaseRun } from '../../shared/content/release'
import { todayIso, type DayRange } from '../../shared/utils/dates'
import { formatDay, formatDayRange } from '../../shared/utils/format'
import { sessionFileName } from './csv'
import { newPdf } from './pdf'
import { LOGO, MARK } from './staff-sheet-assets'
import {
  BLUE,
  BOTTOM,
  bytes,
  drawBox,
  drawHead,
  drawLine,
  drawLines,
  drawPageNumber,
  drawRunningHead,
  drawRuns,
  drawShape,
  GAP,
  HAIRLINE,
  LINE,
  lineOf,
  loadFonts,
  MARGIN,
  MUTED,
  NAVY,
  newPage,
  PAPER,
  roundedPath,
  runLines,
  SOFT,
  STYLES,
  upper,
  WIDTH,
  wrapped,
  type Run,
  type Style,
} from './staff-sheet-pdf'

const TEXT: Style = { face: 'regular', size: 9.8, line: lineOf(9.8, 1.42), color: NAVY }
const STYLE = {
  bold: { ...TEXT, face: 'bold' },
  h2: { face: 'title', size: 12, line: lineOf(12, 1.25), color: BLUE.text },
  h3: { face: 'bold', size: 10.5, line: lineOf(10.5, 1.3), color: NAVY },
  value: { face: 'bold', size: 10, line: lineOf(10, 1.3), color: NAVY },
  sign: { face: 'regular', size: 8.2, line: lineOf(8.2, 1.3), color: MUTED },
} satisfies Record<string, Style>

const SPACE = { paragraph: 2.2, item: 1.2, h2: 6, h3: 3.5, afterHeading: 2 }
type Heading = Extract<ReleaseBlock, { type: 'heading' }>
/** The look of a title by level, and the space over it. */
const HEADING = { 2: { style: STYLE.h2, space: SPACE.h2 }, 3: { style: STYLE.h3, space: SPACE.h3 } }
const INDENT = 6
const MARKER = 4.5
const BOX = { size: 3.6, gap: 2.6, radius: 0.7, border: 0.3 }
const TABLE = { x: 5, y: 3.5, label: 44, row: 2.2, radius: 3 }
const SIGN = { height: 12, gap: 8, after: 4, label: 1.5 }
/** A title stays on its page only with this many lines of the text after it. */
const KEEP_LINES = 3

/** The runs of a block in the styles of its text: bold where it is. */
const styled = (runs: ReleaseRun[], regular: Style, bold: Style = STYLE.bold): Run[] =>
  runs.map(run => ({ text: run.text, style: run.bold ? bold : regular }))

/** A box beside the first line of its words: ticked with a check mark, or empty. */
function drawCheckbox(page: PDFPage, x: number, top: number, checked: boolean) {
  const { size, radius, border } = BOX
  const y = top + (TEXT.line - size) / 2
  drawShape(page, roundedPath(size, size, radius), x, y, checked ? BLUE.solid : NAVY)
  if (!checked) {
    const inner = size - border * 2
    drawShape(page, roundedPath(inner, inner, radius - border), x + border, y + border, PAPER)
    return
  }
  const point = (px: number, py: number) => `${(px * size) / 10} ${(py * size) / 10}`
  const check = `M ${point(2.3, 5.2)} L ${point(4.2, 7.1)} L ${point(7.8, 3.1)} L ${point(8.7, 3.9)} L ${point(4.2, 8.7)} L ${point(1.4, 6)} Z`
  drawShape(page, check, x, y, PAPER)
}

export interface DocumentPdf {
  /** What the document is, over the name: «Liberatoria», «Pasti per il fornitore». */
  kicker: string
  /** Whom or what it is about: who takes part, the session. */
  name: string
  subtitle: string
  blocks: ReleaseBlock[]
  /** What the reader of every page should know, over the footer: «Dati riservati: …». */
  notice?: string
}

/** Room the notice takes over the footer, and the gap under it. */
const NOTICE = { room: STYLES.footer.line + 2, gap: 1.5 }

export async function documentPdf(title: string, document: DocumentPdf): Promise<Uint8Array> {
  const pdf = await newPdf(title)
  const fonts = await loadFonts(pdf)
  const [logo, mark] = await Promise.all([pdf.embedPng(bytes(LOGO)), pdf.embedPng(bytes(MARK))])
  const bottom = document.notice ? BOTTOM - NOTICE.room : BOTTOM

  let page = newPage(pdf, fonts, mark)
  let y = drawHead(page, fonts, logo, document) + GAP
  let pageTop = y
  const turn = () => {
    page = newPage(pdf, fonts, mark)
    pageTop = y = drawRunningHead(page, fonts, `${document.kicker} · ${document.name}`) + GAP
  }
  /** On this page if `height` fits, otherwise on a new one. */
  const room = (height: number) => {
    if (y + height > bottom && y > pageTop) turn()
  }
  const headingLines = ({ runs, level }: Heading) =>
    runLines(fonts, styled(runs, HEADING[level].style, HEADING[level].style), WIDTH)
  const paragraphLayout = (block: Extract<ReleaseBlock, { type: 'paragraph' }>) => {
    const indent = MARGIN + (block.depth + (block.quote ? 1 : 0)) * INDENT
    return { indent, lines: runLines(fonts, styled(block.runs, TEXT), MARGIN + WIDTH - indent) }
  }
  const boxLayout = (block: Extract<ReleaseBlock, { type: 'box' }>) => {
    const indent = MARGIN + block.depth * INDENT
    const text = indent + BOX.size + BOX.gap
    return { indent, text, lines: runLines(fonts, styled(block.runs, TEXT), MARGIN + WIDTH - text) }
  }
  const tableLayout = (block: Extract<ReleaseBlock, { type: 'table' }>) => {
    const valueWidth = WIDTH - TABLE.x * 2 - TABLE.label
    const rows = block.rows.map(row => ({
      label: wrapped(fonts, upper(row.label), STYLES.label, TABLE.label - 3),
      value: wrapped(fonts, row.value || ' ', STYLE.value, valueWidth),
    }))
    const heights = rows.map(row => Math.max(row.label.length * STYLES.label.line, row.value.length * STYLE.value.line))
    const height = heights.reduce((total, h) => total + h, 0) + TABLE.row * (rows.length - 1) + TABLE.y * 2
    return { rows, heights, height: rows.length ? height : 0 }
  }
  /** Two lines to sign one after the other stand side by side: «Luogo e data», «Firma». */
  const signPair = (at: number) => {
    const [block, next] = [blocks[at], blocks[at + 1]]
    return (next?.type === 'sign' ? [block, next] : [block]) as Extract<ReleaseBlock, { type: 'sign' }>[]
  }
  const signLayout = (pair: Extract<ReleaseBlock, { type: 'sign' }>[]) => {
    const width = (WIDTH - SIGN.gap) / 2
    const labels = pair.map(sign => wrapped(fonts, sign.label, STYLE.sign, width))
    const height = SIGN.height + SIGN.label + Math.max(...labels.map(lines => lines.length)) * STYLE.sign.line
    return { width, labels, height }
  }
  /**
   * How much of block `at` has to fit for it to start on a page: a title with the start of what follows it, the first
   * lines of a text, a table or a pair of lines to sign whole.
   */
  const lead = (at: number): number => {
    const block = blocks[at]
    switch (block?.type) {
      case undefined:
        return 0
      case 'heading':
        return HEADING[block.level].space + headingRoom(block, at)
      case 'paragraph':
        return Math.min(paragraphLayout(block).lines.length, KEEP_LINES) * TEXT.line
      case 'box':
        return Math.min(boxLayout(block).lines.length, KEEP_LINES) * TEXT.line
      case 'table':
        return tableLayout(block).height
      case 'sign':
        return signLayout(signPair(at)).height
      case 'rule':
        return HAIRLINE + SPACE.paragraph
    }
  }
  /**
   * The room title `at` needs on its page: its lines with the start of what follows it when the two fit in a page,
   * else with only the first lines (a table taller than that starts the next page, the title does not go alone on one).
   */
  const headingRoom = (block: Heading, at: number) => {
    const own = headingLines(block).length * HEADING[block.level].style.line + SPACE.afterHeading
    const after = lead(at + 1)
    return own + (own + after <= bottom - pageTop ? after : KEEP_LINES * TEXT.line)
  }
  /** Lines of words, each on this page if it fits: a long paragraph goes on in the next. `beside` draws by each. */
  const drawFlow = (lines: Run[][], x: number, style: Style, beside?: (top: number, first: boolean) => void) => {
    for (const [at, line] of lines.entries()) {
      room(style.line)
      beside?.(y, at === 0)
      drawRuns(page, fonts, line, x, y)
      y += style.line
    }
  }

  const { blocks } = document
  for (let at = 0; at < blocks.length; at++) {
    const block = blocks[at]!
    const next = blocks[at + 1]
    switch (block.type) {
      case 'heading': {
        const { style, space } = HEADING[block.level]
        if (y > pageTop) y += space
        // A title stays on its page only with the start of what follows it.
        room(headingRoom(block, at))
        drawFlow(headingLines(block), MARGIN, style)
        y += SPACE.afterHeading
        break
      }
      case 'paragraph': {
        const { indent, lines } = paragraphLayout(block)
        drawFlow(lines, indent, TEXT, (lineTop, first) => {
          if (first && block.marker) drawLine(page, fonts, block.marker, indent - MARKER, lineTop, TEXT)
          // A quote: a bar beside each line, on whatever page it falls.
          if (block.quote) drawBox(page, indent - INDENT + 1, lineTop, 0.8, TEXT.line, LINE)
        })
        const inList = block.marker && next?.type === 'paragraph' && next.marker
        y += inList ? SPACE.item : SPACE.paragraph
        break
      }
      case 'box': {
        const { indent, text, lines } = boxLayout(block)
        drawFlow(lines, text, TEXT, (lineTop, first) => first && drawCheckbox(page, indent, lineTop, block.checked))
        y += SPACE.paragraph
        break
      }
      case 'table': {
        const { rows, heights, height } = tableLayout(block)
        if (!rows.length) break
        room(height)
        drawShape(page, roundedPath(WIDTH, height, TABLE.radius), MARGIN, y, PAPER)
        let rowTop = y + TABLE.y
        for (const [index, row] of rows.entries()) {
          const labelTop = rowTop + (STYLE.value.line - STYLES.label.line) / 2
          drawLines(page, fonts, row.label, MARGIN + TABLE.x, labelTop, STYLES.label)
          drawLines(page, fonts, row.value, MARGIN + TABLE.x + TABLE.label, rowTop, STYLE.value)
          rowTop += heights[index]! + TABLE.row
        }
        y += height + SPACE.paragraph
        break
      }
      case 'sign': {
        const pair = signPair(at)
        at += pair.length - 1
        const { width, labels, height } = signLayout(pair)
        room(height)
        const line = y + SIGN.height
        for (const [index, lines] of labels.entries()) {
          const x = MARGIN + index * (width + SIGN.gap)
          drawBox(page, x, line - HAIRLINE, width, HAIRLINE, NAVY)
          drawLines(page, fonts, lines, x, line + SIGN.label, STYLE.sign)
        }
        y += height + SIGN.after
        break
      }
      case 'rule':
        room(HAIRLINE + SPACE.paragraph)
        drawBox(page, MARGIN, y + 1, WIDTH, HAIRLINE, SOFT)
        y += 1 + HAIRLINE + SPACE.paragraph
        break
    }
  }

  const pages = pdf.getPages()
  for (const [at, following] of pages.entries()) {
    if (at) drawPageNumber(following, fonts, `Pagina ${at + 1} di ${pages.length}`)
    if (document.notice) drawLine(following, fonts, document.notice, MARGIN, bottom + NOTICE.gap, STYLES.footer)
  }
  return pdf.save()
}

/**
 * The blocks of the session documents: a title, a subtitle, a text (a line break in it starts a new line). The
 * canteen, lodgings, programme and groups build them, sessionPdf draws them as the blocks of a document.
 */
export type PdfBlock = string | { heading: string } | { label: string }

/** Text without bold, as the runs of a block. */
export const plain = (text: string): ReleaseRun[] => [{ text, bold: false }]
export const paragraph = (text: string): ReleaseBlock => ({
  type: 'paragraph',
  runs: plain(text),
  depth: 0,
  quote: false,
})

/** The simple blocks of the session documents as the blocks of a document: a title, a subtitle, text (its lines kept). */
function sessionBlock(block: PdfBlock): ReleaseBlock {
  if (typeof block === 'string') return paragraph(block)
  return 'heading' in block
    ? { type: 'heading', level: 2, runs: plain(block.heading) }
    : { type: 'heading', level: 3, runs: plain(block.label) }
}

/**
 * A PDF about a session, the twin of sessionCsv: what it is over the session's title and dates, then the blocks; on
 * every page what the reader should know and the day it was made.
 */
export async function sessionPdf(
  session: DayRange & { title: string },
  file: { prefix: string; title: string; blocks: PdfBlock[]; notice: string },
): Promise<{ filename: string; data: Uint8Array }> {
  return {
    filename: sessionFileName(session, file.prefix, 'pdf'),
    data: await documentPdf(file.title, {
      kicker: file.title,
      name: session.title,
      subtitle: formatDayRange(session.startDate, session.endDate, 'long'),
      blocks: file.blocks.map(sessionBlock),
      notice: `${file.notice} Aggiornato al ${formatDay(todayIso(), 'numeric')}.`,
    }),
  }
}
