// The formatted text of a message (docs/spec.md, 3.7): paragraphs, two levels of headings, lists, quotes, lines,
// bold, italic, underline, strikethrough and links. It is kept as HTML, always rewritten from this short list: any
// other tag or attribute goes and its text stays, so what is saved, shown and sent is safe by construction.
import { applyEdits, FIELD, textParagraphs, type TextEdit } from './plain-text'

type RichMark = 'strong' | 'em' | 'u' | 's'
type RichBlock = 'p' | 'h2' | 'h3' | 'ul' | 'ol' | 'li' | 'blockquote'
export type RichNode =
  | { text: string }
  | { tag: 'br' | 'hr' }
  | { tag: RichMark | RichBlock; children: RichNode[]; start?: number }
  | { tag: 'a'; href: string; children: RichNode[] }
type RichParent = Extract<RichNode, { children: RichNode[] }>

/** How each tag an editor or a paste may write is kept. */
const TAGS: Record<string, RichMark | RichBlock | 'a' | 'br' | 'hr'> = {
  ...{ p: 'p', h1: 'h2', h2: 'h2', h3: 'h3', h4: 'h3', h5: 'h3', h6: 'h3' },
  ...{ ul: 'ul', ol: 'ol', li: 'li', blockquote: 'blockquote', br: 'br', hr: 'hr', a: 'a' },
  ...{ strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'u', s: 's', del: 's', strike: 's' },
}
const MARKS: readonly string[] = ['strong', 'em', 'u', 's', 'a']
/** Blocks that hold words only; the others hold blocks (`li` both). */
const LINES: readonly string[] = ['p', 'h2', 'h3']
const LISTS: readonly string[] = ['ul', 'ol']
const MAX_DEPTH = 20

const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^<>"']|"[^"<>]*"|'[^'<>]*')*)>|[^<]+|</g
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i
const START = /\bstart\s*=\s*["']?(\d{1,4})\b/i
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decode(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (match, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? match
    const code = dec ? Number(dec) : Number.parseInt(hex, 16)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** An address that can be linked (web, email, phone), completed when it has no scheme; null for anything else. */
export function safeHref(value: string): string | null {
  // Browsers ignore control characters inside a scheme: "java\nscript:".
  const href = [...value]
    .filter(char => char >= ' ' && char !== '\u007f')
    .join('')
    .trim()
    .replaceAll(' ', '%20')
  if (/^(?:https?:\/\/|mailto:|tel:)./i.test(href)) return href
  if (!href || /^[a-z][a-z\d+.-]*:(?!\d)/i.test(href) || /^[/#?.]/.test(href)) return null
  if (/^[^@/]+@[^@/]+\.[^@/]+$/.test(href)) return `mailto:${href}`
  return /^[^/]+\.[^/]{2,}/.test(href) ? `https://${href}` : null
}

export const isRichParent = (node: RichNode): node is RichParent => 'children' in node
const isInline = (node: RichNode) => 'text' in node || node.tag === 'br' || MARKS.includes(node.tag)

/** The blocks of a formatted text. Reads any HTML and keeps only what TAGS lists. */
export function parseRichText(html: string): RichNode[] {
  const root: RichNode[] = []
  const stack: RichParent[] = []
  const top = () => stack.at(-1)
  const add = (node: RichNode) => (top()?.children ?? root).push(node)
  const open = (node: RichParent) => {
    add(node)
    stack.push(node)
  }
  const leave = (leaving: (node: RichParent) => boolean) => {
    while (stack.length && leaving(top()!)) stack.pop()
  }
  /** Out of the words of the current line, where a block can start. */
  const leaveLine = () => leave(node => MARKS.includes(node.tag) || LINES.includes(node.tag))
  /** Words need a line: a paragraph, or the item of a list. */
  const enterLine = () => {
    const parent = top()
    if (!parent || parent.tag === 'blockquote') open({ tag: 'p', children: [] })
    else if (LISTS.includes(parent.tag)) open({ tag: 'li', children: [] })
  }

  let skipping: string | null = null
  for (const [token, slash, name, attributes] of html.matchAll(TOKEN)) {
    const tagName = name?.toLowerCase()
    if (skipping) {
      if (slash && tagName === skipping) skipping = null
      continue
    }
    if (!tagName) {
      if (token.startsWith('<!--')) continue
      const text = decode(token)
      const parent = top()
      const betweenBlocks = !parent || parent.tag === 'blockquote' || LISTS.includes(parent.tag)
      if (betweenBlocks && !text.trim()) continue
      enterLine()
      add({ text: text.replace(/[\r\n\t]+/g, ' ') })
      continue
    }
    if (!slash && ['script', 'style', 'title', 'template'].includes(tagName)) {
      skipping = tagName
      continue
    }
    const tag = Object.hasOwn(TAGS, tagName) ? TAGS[tagName]! : null
    if (!tag) {
      // A container of a page or of another editor still separates what it holds.
      if (['div', 'section', 'article', 'table', 'tr'].includes(tagName)) leaveLine()
      continue
    }
    if (slash) {
      const index = stack.findLastIndex(node => node.tag === tag)
      // A mark closes only inside its own line.
      if (index >= 0 && (!MARKS.includes(tag) || stack.slice(index).every(node => MARKS.includes(node.tag)))) {
        stack.length = index
      }
      continue
    }
    if (tag === 'br') {
      enterLine()
      add({ tag })
      continue
    }
    if (tag === 'hr') {
      leave(node => node.tag !== 'blockquote' && node.tag !== 'li')
      add({ tag })
      continue
    }
    if (stack.length >= MAX_DEPTH) continue
    if (tag === 'a') {
      const [, double, single, bare] = HREF.exec(attributes ?? '') ?? []
      const href = safeHref(decode(double ?? single ?? bare ?? ''))
      // Never a link inside a link; without an address its words stay.
      if (!href || stack.some(node => node.tag === 'a')) continue
      enterLine()
      open({ tag, href, children: [] })
    } else if (MARKS.includes(tag)) {
      enterLine()
      open({ tag, children: [] })
    } else if (tag === 'li') {
      leave(node => !LISTS.includes(node.tag))
      if (stack.length) open({ tag, children: [] })
      else leaveLine()
    } else {
      leaveLine()
      if (top() && LISTS.includes(top()!.tag) && !LISTS.includes(tag)) open({ tag: 'li', children: [] })
      // A list taken up again after a paragraph keeps its numbers.
      const start = tag === 'ol' ? Number(START.exec(attributes ?? '')?.[1] ?? 1) : 1
      open(start > 1 ? { tag, children: [], start } : { tag, children: [] })
    }
  }
  return trimBlocks(root)
}

/** Whether a node shows nothing: an empty paragraph, a mark without words. */
function isBlank(node: RichNode): boolean {
  if ('text' in node) return !node.text.trim()
  if (node.tag === 'hr') return false
  return !isRichParent(node) || node.children.every(isBlank)
}

/** Without the blank lines at the edges; the ones in the middle are there on purpose. */
function trimBlocks(nodes: RichNode[]): RichNode[] {
  const first = nodes.findIndex(node => !isBlank(node))
  return first < 0 ? [] : nodes.slice(first, nodes.findLastIndex(node => !isBlank(node)) + 1)
}

/** `shown`: as a page shows it, not as it is kept (shownRichText). */
function serialize(node: RichNode, shown = false): string {
  if ('text' in node) return escape(node.text)
  if (!isRichParent(node)) return `<${node.tag}>`
  const inner = node.children.map(child => serialize(child, shown)).join('')
  if (node.tag === 'a') {
    const newTab = shown && /^https?:/i.test(node.href) ? ' target="_blank" rel="noopener"' : ''
    return `<a href="${escape(node.href).replaceAll('"', '&quot;')}"${newTab}>${inner}</a>`
  }
  const start = node.start ? ` start="${node.start}"` : ''
  const tag = (shown && SHOWN_HEADINGS[node.tag]) || node.tag
  return MARKS.includes(node.tag) && !inner ? '' : `<${tag}${start}>${inner}</${tag}>`
}

/** Under the headings of the page around the text. */
const SHOWN_HEADINGS: Record<string, string> = { h2: 'h4', h3: 'h5' }

export const richTextHtml = (nodes: RichNode[]) => nodes.map(node => serialize(node)).join('')

/** A formatted text for a page (IcRichText): its headings under those around it, its web links in a new tab. */
export const shownRichText = (html: string) =>
  parseRichText(html)
    .map(node => serialize(node, true))
    .join('')

/** Any HTML as the HTML kept here; '' when it says nothing. */
export const cleanRichText = (html: string) => richTextHtml(parseRichText(html))

/** The same for what a form sends: without a tag it is a plain text, from a page opened before the editor. */
export const readRichText = (value: string) =>
  /<[a-z]/i.test(value) ? cleanRichText(value) : richTextHtml(plainNodes(value))

// ─── Lines ─────────────────────────────────────────────────────────────────────────────────────────

/** The lines of words: what a paragraph, a heading or an item of a list holds, up to the next block. */
function linesOf(nodes: RichNode[]): RichNode[][] {
  const lines: RichNode[][] = []
  let line: RichNode[] = []
  const end = () => {
    if (line.length) lines.push(line)
    line = []
  }
  for (const node of nodes) {
    if (isInline(node)) line.push(node)
    else {
      end()
      if (isRichParent(node)) lines.push(...linesOf(node.children))
    }
  }
  end()
  return lines
}

type Leaf = { text: string } | { tag: 'br' | 'hr' }
const leavesOf = (nodes: RichNode[]): Leaf[] =>
  nodes.flatMap(node => (isRichParent(node) ? leavesOf(node.children) : [node]))
const leafText = (leaf: Leaf) => ('text' in leaf ? leaf.text : '\n')

/** The words alone, a line per block: what the checks read. */
export function richTextContent(html: string | RichNode[]): string {
  return linesOf(typeof html === 'string' ? parseRichText(html) : html)
    .map(line => leavesOf(line).map(leafText).join(''))
    .join('\n')
}

/**
 * Edits the words of some nodes, in place, line by line, whatever their format: the new words take the one of the first
 * they replace, so a field half in bold is still one field. The addresses of the links are edited too.
 */
export function editNodes(nodes: RichNode[], editsOf: (line: string) => TextEdit[]): RichNode[] {
  for (const line of linesOf(nodes)) {
    const leaves = leavesOf(line)
    const edits = editsOf(leaves.map(leafText).join(''))
    let offset = 0
    for (const leaf of leaves) {
      const start = offset
      const end = start + leafText(leaf).length
      offset = end
      if (!('text' in leaf)) continue
      const own = edits
        .filter(edit => edit.start < end && edit.end > start)
        .map(edit => ({
          start: Math.max(edit.start, start) - start,
          end: Math.min(edit.end, end) - start,
          text: edit.start >= start ? edit.text : '',
        }))
      leaf.text = applyEdits(leaf.text, own)
    }
  }
  for (const link of linksOf(nodes)) {
    const edits = editsOf(link.href).map(edit => ({ ...edit, text: encodeURIComponent(edit.text) }))
    link.href = applyEdits(link.href, edits)
  }
  return nodes
}

const linksOf = (nodes: RichNode[]): Extract<RichNode, { tag: 'a' }>[] =>
  nodes.flatMap(node => (!isRichParent(node) ? [] : node.tag === 'a' ? [node] : linksOf(node.children)))

/** What the checks of a text read: its words and the addresses of its links. */
export function richTextChecked(html: string): string {
  const nodes = parseRichText(html)
  return [richTextContent(nodes), ...linksOf(nodes).map(link => link.href)].join('\n')
}

// ─── Links ─────────────────────────────────────────────────────────────────────────────────────────

/** A web address written in the text, without the punctuation that closes the sentence; it may hold fields. */
const WEB_ADDRESS = new RegExp(
  `\\b(?:https?://|www\\.)(?:[^\\s<>"«»{}]|${FIELD.source})*(?:[^\\s<>"«».,;:!?)\\]{}'’]|${FIELD.source})`,
  'giu',
)

/** Some words split at the web addresses written in them, which become links. */
function linkedWords(text: string): RichNode[] {
  const nodes: RichNode[] = []
  let from = 0
  for (const match of text.matchAll(WEB_ADDRESS)) {
    const href = safeHref(match[0])
    if (!href) continue
    if (match.index > from) nodes.push({ text: text.slice(from, match.index) })
    nodes.push({ tag: 'a', href, children: [{ text: match[0] }] })
    from = match.index + match[0].length
  }
  if (from < text.length) nodes.push({ text: text.slice(from) })
  return nodes
}

/** The nodes with the web addresses written in their words as links, out of the links already there. */
export function linkAddresses(nodes: RichNode[]): RichNode[] {
  return nodes.flatMap((node): RichNode[] => {
    if ('text' in node) return linkedWords(node.text)
    if (!isRichParent(node) || node.tag === 'a') return [node]
    return [{ ...node, children: linkAddresses(node.children) }]
  })
}

// ─── Plain text ────────────────────────────────────────────────────────────────────────────────────

/** The address after the words of a link, unless they already are the address. */
function plainInline(node: RichNode): string {
  if ('text' in node) return node.text
  if (!isRichParent(node)) return '\n'
  const inner = node.children.map(plainInline).join('')
  if (node.tag !== 'a') return inner
  const address = node.href.replace(/^(?:mailto|tel):/i, '')
  return [address, node.href].some(value => value.replace(/^https?:\/\//i, '') === inner.replace(/^https?:\/\//i, ''))
    ? inner
    : `${inner} (${address})`
}

/** A plain text as nodes: blank lines separate its paragraphs, a single line break stays one. */
export function plainNodes(text: string): RichNode[] {
  return textParagraphs(text).map(paragraph => ({
    tag: 'p',
    children: paragraph
      .split('\n')
      .flatMap((line, index) => [...(index ? [{ tag: 'br' as const }] : []), { text: line }]),
  }))
}

/** The text version of an email: lists with their dashes or numbers, the address of each link after its words. */
export function richTextPlain(nodes: RichNode[]): string {
  const blocks: string[] = []
  let line = ''
  const end = () => {
    if (line.trim()) blocks.push(line)
    line = ''
  }
  for (const node of nodes) {
    if (isInline(node)) {
      line += plainInline(node)
      continue
    }
    end()
    if (!isRichParent(node)) blocks.push('---')
    else if (LISTS.includes(node.tag)) {
      const items = node.children.filter(isRichParent).map((item, index) => {
        const bullet = node.tag === 'ol' ? `${(node.start ?? 1) + index}. ` : '- '
        return bullet + richTextPlain(item.children).replaceAll(/\n+/g, `\n${' '.repeat(bullet.length)}`)
      })
      if (items.length) blocks.push(items.join('\n'))
    } else {
      const inner = richTextPlain(node.children)
      if (inner) blocks.push(node.tag === 'blockquote' ? inner.replace(/^/gm, '> ') : inner)
    }
  }
  end()
  return blocks.join('\n\n')
}
