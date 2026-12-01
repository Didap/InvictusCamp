// The message written in the dashboard (template `communication`), its text formatted in the composer
// (shared/utils/rich-text.ts). Not sensitive: the log keeps its content. Here too what the automatic emails, whose
// texts are plain, share with it.
import { textParagraphs } from '../../shared/utils/plain-text'
import { parseRichText, richTextContent, richTextPlain } from '../../shared/utils/rich-text'
import { unsubscribePath } from '../../shared/utils/routes'
import { appLink, renderEmail, type EmailContent } from './layout'
import { richTextEmailHtml } from './rich-text'
import type { EmailContext, EmailMessage } from './types'

/** Stands for a line break inside a paragraph while the layout escapes the text. */
const LINE_BREAK = '\u2028'

/** Paragraphs of a plain text body; lines inside a paragraph are joined by LINE_BREAK. */
export function bodyParagraphs(body: string): string[] {
  return textParagraphs(body, LINE_BREAK)
}

export function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

/** renderEmail for paragraphs from bodyParagraphs(): their line breaks become <br> and new lines again. */
export function renderTextEmail(ctx: EmailContext, content: EmailContent): { html: string; text: string } {
  const rendered = renderEmail(ctx, content)
  return { html: rendered.html.replaceAll(LINE_BREAK, '<br>'), text: rendered.text.replaceAll(LINE_BREAK, '\n') }
}

/** A message ready for its emails: the same for every recipient its fields read the same for. */
export interface MessageContent {
  subject: string
  preheader: string
  body: { html: string; text: string }
}

export function messageContent(subject: string, html: string): MessageContent {
  const nodes = parseRichText(html)
  const preview = oneLine(richTextContent(nodes))
  return {
    subject: oneLine(subject),
    preheader: preview.length > 140 ? `${preview.slice(0, 139)}…` : preview,
    body: { html: richTextEmailHtml(nodes), text: richTextPlain(nodes) },
  }
}

export interface CommunicationEmailInput {
  to: string
  toUserId?: string | null
  content: MessageContent
  communicationId?: string | null
  sessionId?: string | null
  /** A contact of the «Anagrafica»: the email carries its link to unsubscribe. */
  contactId?: string | null
}

export function communicationEmail(ctx: EmailContext, input: CommunicationEmailInput): EmailMessage {
  const { subject, preheader, body } = input.content
  const rendered = renderEmail(ctx, {
    preheader,
    title: subject,
    paragraphs: [],
    body,
    footnote: 'Messaggio di Invictus Camp.',
    ...(input.contactId ? { unsubscribeUrl: appLink(ctx, unsubscribePath(input.contactId)) } : {}),
  })
  return {
    to: input.to,
    toUserId: input.toUserId ?? null,
    template: 'communication',
    subject,
    html: rendered.html,
    text: rendered.text,
    communicationId: input.communicationId ?? null,
    sessionId: input.sessionId ?? null,
    contactId: input.contactId ?? null,
  }
}
