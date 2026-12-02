// The release of a person as a PDF (docs/spec.md 3.8), in the look of the personal sheet (staff-sheet-pdf.ts): the
// stripe, the name of who takes part beside the logo, then the text of the Fondazione flowing over as many A4 pages
// as it needs, its titles in blue, its tables, boxes and lines to sign drawn from the blocks of
// shared/content/release.ts. Measures in millimetres from the top left corner, type in points. Explicit imports only.
import type { PDFPage } from 'pdf-lib'
import type { ReleaseBlock, ReleaseRun } from '../../shared/content/release'
import { newPdf, toWinAnsi } from './pdf'
import { LOGO, MARK } from './staff-sheet-assets'
import {
  BLUE,
  BOTTOM,
  bytes,
  drawBox,
  drawHead,
  drawLine,
  drawPageNumber,
  drawRunningHead,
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
  SOFT,
  STYLES,
  upper,
  widthOf,
  WIDTH,
  wrapped,
  type Fonts,
  type Style,
} from './staff-sheet-pdf'

const KICKER = 'Liberatoria'

const TEXT: Style = { face: 'regular', size: 9.8, line: lineOf(9.8, 1.42), color: NAVY }
const STYLE = {
  bold: { ...TEXT, face: 'bold' },
  h2: { face: 'title', size: 12, line: lineOf(12, 1.25), color: BLUE.text },
  h3: { face: 'bold', size: 10.5, line: lineOf(10.5, 1.3), color: NAVY },
  value: { face: 'bold', size: 10, line: lineOf(10, 1.3), color: NAVY },
  sign: { face: 'regular', size: 8.2, line: lineOf(8.2, 1.3), color: MUTED },
} satisfies Record<string, Style>

const SPACE = { paragraph: 2.2, item: 1.2, h2: 6, h3: 3.5, afterHeading: 2 }
const INDENT = 6
const MARKER = 4.5
const BOX = { size: 3.6, gap: 2.6, radius: 0.7, border: 0.3 }
const TABLE = { x: 5, y: 3.5, label: 44, row: 2.2, radius: 3 }
const SIGN = { height: 12, gap: 8, after: 4, label: 1.5 }
/** A title stays on its page only with this many lines of what follows. */
const KEEP_LINES = 3

/** Some words of one style, on one line. */
interface Word {
  text: string
  style: Style
}
type Line = Word[]

/**
 * The words of some runs in lines of at most `width`, broken at the spaces: a run may start inside a word
 * («DICHIARA» in bold, then «,»), a word wider than the line (an address) is cut where it must. A "\n" breaks the
 * line; a letter the fonts lack becomes its plain form, as everywhere in the PDFs (toWinAnsi).
 */
function runLines(fonts: Fonts, runs: ReleaseRun[], width: number, regular: Style, bold: Style): Line[] {
  const lines: Line[] = [[]]
  let used = 0
  let spaced = false
  const breakLine = () => {
    lines.push([])
    used = 0
    spaced = false
  }
  const place = (text: string, style: Style) => {
    const space = spaced && lines.at(-1)!.length ? ' ' : ''
    if (space && used + widthOf(fonts, space + text, style) > width) breakLine()
    const word = (spaced && lines.at(-1)!.length ? ' ' : '') + text
    lines.at(-1)!.push({ text: word, style })
    used += widthOf(fonts, word, style)
    spaced = false
  }
  for (const run of runs) {
    const style = run.bold ? bold : regular
    for (const [at, part] of run.text.split('\n').entries()) {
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

function drawWords(page: PDFPage, fonts: Fonts, line: Line, x: number, top: number) {
  for (const word of line) {
    drawLine(page, fonts, word.text, x, top, word.style)
    x += widthOf(fonts, word.text, word.style)
  }
}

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

export interface ReleasePdf {
  /** Who takes part: the name of the head. */
  name: string
  subtitle: string
  blocks: ReleaseBlock[]
}

export async function releasePdf(title: string, release: ReleasePdf): Promise<Uint8Array> {
  const pdf = await newPdf(title)
  const fonts = await loadFonts(pdf)
  const [logo, mark] = await Promise.all([pdf.embedPng(bytes(LOGO)), pdf.embedPng(bytes(MARK))])

  let page = newPage(pdf, fonts, mark)
  let y = drawHead(page, fonts, logo, { kicker: KICKER, name: release.name, subtitle: release.subtitle }) + GAP
  let pageTop = y
  const turn = () => {
    page = newPage(pdf, fonts, mark)
    pageTop = y = drawRunningHead(page, fonts, `${KICKER} · ${release.name}`) + GAP
  }
  /** On this page if `height` fits, otherwise on a new one. */
  const room = (height: number) => {
    if (y + height > BOTTOM && y > pageTop) turn()
  }
  /** Lines of words, each on this page if it fits: a long paragraph goes on in the next. `beside` draws by each. */
  const drawFlow = (lines: Line[], x: number, style: Style, beside?: (top: number, first: boolean) => void) => {
    for (const [at, line] of lines.entries()) {
      room(style.line)
      beside?.(y, at === 0)
      drawWords(page, fonts, line, x, y)
      y += style.line
    }
  }

  const { blocks } = release
  for (let at = 0; at < blocks.length; at++) {
    const block = blocks[at]!
    const next = blocks[at + 1]
    switch (block.type) {
      case 'heading': {
        const style = block.level === 2 ? STYLE.h2 : STYLE.h3
        const lines = runLines(fonts, block.runs, WIDTH, style, style)
        if (y > pageTop) y += block.level === 2 ? SPACE.h2 : SPACE.h3
        room(lines.length * style.line + SPACE.afterHeading + KEEP_LINES * TEXT.line)
        drawFlow(lines, MARGIN, style)
        y += SPACE.afterHeading
        break
      }
      case 'paragraph': {
        const indent = MARGIN + (block.depth + (block.quote ? 1 : 0)) * INDENT
        const lines = runLines(fonts, block.runs, MARGIN + WIDTH - indent, TEXT, STYLE.bold)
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
        const indent = MARGIN + block.depth * INDENT
        const text = indent + BOX.size + BOX.gap
        const lines = runLines(fonts, block.runs, MARGIN + WIDTH - text, TEXT, STYLE.bold)
        drawFlow(lines, text, TEXT, (lineTop, first) => first && drawCheckbox(page, indent, lineTop, block.checked))
        y += SPACE.paragraph
        break
      }
      case 'table': {
        if (!block.rows.length) break
        const valueWidth = WIDTH - TABLE.x * 2 - TABLE.label
        const rows = block.rows.map(row => ({
          label: wrapped(fonts, upper(row.label), STYLES.label, TABLE.label - 3),
          value: wrapped(fonts, row.value || ' ', STYLE.value, valueWidth),
        }))
        const heights = rows.map(row =>
          Math.max(row.label.length * STYLES.label.line, row.value.length * STYLE.value.line),
        )
        const height = heights.reduce((total, h) => total + h, 0) + TABLE.row * (rows.length - 1) + TABLE.y * 2
        room(height)
        drawShape(page, roundedPath(WIDTH, height, TABLE.radius), MARGIN, y, PAPER)
        let rowTop = y + TABLE.y
        for (const [index, row] of rows.entries()) {
          const labelTop = rowTop + (STYLE.value.line - STYLES.label.line) / 2
          for (const [line, text] of row.label.entries()) {
            drawLine(page, fonts, text, MARGIN + TABLE.x, labelTop + line * STYLES.label.line, STYLES.label)
          }
          for (const [line, text] of row.value.entries()) {
            drawLine(page, fonts, text, MARGIN + TABLE.x + TABLE.label, rowTop + line * STYLE.value.line, STYLE.value)
          }
          rowTop += heights[index]! + TABLE.row
        }
        y += height + SPACE.paragraph
        break
      }
      case 'sign': {
        // Two lines to sign one after the other stand side by side: «Luogo e data», «Firma».
        const pair = next?.type === 'sign' ? [block, next] : [block]
        at += pair.length - 1
        const width = (WIDTH - SIGN.gap) / 2
        const labels = pair.map(sign => wrapped(fonts, sign.label, STYLE.sign, width))
        const height = SIGN.height + SIGN.label + Math.max(...labels.map(lines => lines.length)) * STYLE.sign.line
        room(height)
        const line = y + SIGN.height
        for (const [index, lines] of labels.entries()) {
          const x = MARGIN + index * (width + SIGN.gap)
          drawBox(page, x, line - HAIRLINE, width, HAIRLINE, NAVY)
          for (const [row, text] of lines.entries()) {
            drawLine(page, fonts, text, x, line + SIGN.label + row * STYLE.sign.line, STYLE.sign)
          }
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
  }
  return pdf.save()
}
