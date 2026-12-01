// A formatted text (shared/utils/rich-text.ts) as the HTML of an email: every block carries its own
// styles, since mail clients drop the ones of the page. Built from the parsed nodes, never from the HTML written.
import { isRichParent, richTextContent, richTextPlain, type RichNode } from '../../shared/utils/rich-text'
import { C, escapeHtml, FONT, link, oneLine, PARAGRAPH, type FormattedText } from './layout'

const LIST = `${PARAGRAPH};padding:0 0 0 24px`
const BLOCKS = {
  p: PARAGRAPH,
  h2: `margin:24px 0 12px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:700;color:${C.ink}`,
  h3: `margin:20px 0 8px;font-family:${FONT};font-size:17px;line-height:1.4;font-weight:700;color:${C.ink}`,
  ul: LIST,
  ol: LIST,
  li: 'margin:0 0 6px',
  blockquote: `margin:0 0 16px;padding:2px 0 2px 16px;border-left:3px solid ${C.border};color:${C.muted}`,
}

/** `tight`: in an item of a list, where the paragraphs leave less space. */
function render(node: RichNode, tight = false): string {
  if ('text' in node) return escapeHtml(node.text)
  if (!isRichParent(node)) {
    return node.tag === 'br' ? '<br>' : `<hr style="margin:24px 0;border:0;border-top:1px solid ${C.border}">`
  }
  if (node.tag === 'a') return link(node.href, renderAll(node.children))
  if (!(node.tag in BLOCKS)) return `<${node.tag}>${renderAll(node.children)}</${node.tag}>`
  const tag = node.tag as keyof typeof BLOCKS
  const style = tight && tag === 'p' ? 'margin:0 0 6px' : BLOCKS[tag]
  // A blank line is a paragraph without words: it keeps its height.
  const inner = renderAll(node.children, tag === 'li') || (tag === 'p' ? '<br>' : '')
  const start = node.start ? ` start="${node.start}"` : ''
  return `<${tag}${start} style="${style}">${inner}</${tag}>`
}

const renderAll = (nodes: RichNode[], tight?: boolean): string => nodes.map(node => render(node, tight)).join('')

export function formattedText(nodes: RichNode[]): FormattedText {
  return { html: renderAll(nodes), text: richTextPlain(nodes) }
}

/** The line mail clients show next to the subject, when nobody wrote one: the first words. */
export function firstWords(nodes: RichNode[]): string {
  const words = oneLine(richTextContent(nodes))
  return words.length > 140 ? `${words.slice(0, 139)}…` : words
}
