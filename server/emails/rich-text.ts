// The formatted text of a message (shared/utils/rich-text.ts) as the HTML of an email: every block carries its own
// styles, since mail clients drop the ones of the page. Built from the parsed nodes, never from the HTML written.
import { isRichParent, type RichNode } from '../../shared/utils/rich-text'
import { C, escapeHtml, FONT, link, linkedText } from './layout'

const TEXT = `font-family:${FONT};font-size:16px;line-height:1.6;color:${C.ink}`
const LIST = `margin:0 0 16px;padding:0 0 0 24px;${TEXT}`
const BLOCKS = {
  p: `margin:0 0 16px;${TEXT}`,
  h2: `margin:24px 0 12px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:700;color:${C.ink}`,
  h3: `margin:20px 0 8px;font-family:${FONT};font-size:17px;line-height:1.4;font-weight:700;color:${C.ink}`,
  ul: LIST,
  ol: LIST,
  li: 'margin:0 0 6px',
  blockquote: `margin:0 0 16px;padding:2px 0 2px 16px;border-left:3px solid ${C.border};color:${C.muted}`,
}

/** `tight`: in an item of a list, where the first paragraphs leave no space of their own; `linked`: in a link. */
function render(node: RichNode, inside: { tight?: boolean; linked?: boolean } = {}): string {
  if ('text' in node) return inside.linked ? escapeHtml(node.text) : linkedText(node.text)
  if (!isRichParent(node)) {
    return node.tag === 'br' ? '<br>' : `<hr style="margin:24px 0;border:0;border-top:1px solid ${C.border}">`
  }
  if (node.tag === 'a') return link(node.href, renderAll(node.children, { linked: true }))
  if (!(node.tag in BLOCKS)) return `<${node.tag}>${renderAll(node.children, inside)}</${node.tag}>`
  const tag = node.tag as keyof typeof BLOCKS
  const style = inside.tight && tag === 'p' ? 'margin:0 0 6px' : BLOCKS[tag]
  // A blank line is a paragraph without words: it keeps its height.
  const inner = renderAll(node.children, { tight: tag === 'li' }) || (tag === 'p' ? '<br>' : '')
  const start = node.start ? ` start="${node.start}"` : ''
  return `<${tag}${start} style="${style}">${inner}</${tag}>`
}

const renderAll = (nodes: RichNode[], inside?: Parameters<typeof render>[1]): string =>
  nodes.map(node => render(node, inside)).join('')

export const richTextEmailHtml = (nodes: RichNode[]): string => renderAll(nodes)
