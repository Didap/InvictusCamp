// The message written in the dashboard (template `communication`), its text formatted in the composer
// (shared/utils/rich-text.ts). Not sensitive: the log keeps its content.
import { fillMessageFields, fillMessageNodes, type MessageFieldValues } from '../../shared/utils/message-fields'
import { linkAddresses, parseRichText } from '../../shared/utils/rich-text'
import type { AdminArea } from '../../shared/utils/constants'
import { unsubscribePath } from '../../shared/utils/routes'
import { appLink, oneLine, renderEmail, type FormattedText } from './layout'
import { firstWords, formattedText } from './rich-text'
import type { EmailContext, EmailMessage } from './types'

/** A message ready for its emails: the same for every recipient its fields read the same for. */
export interface MessageContent {
  subject: string
  preheader: string
  body: FormattedText
}

/** As for the automatic emails, the addresses written become links before the fields: a name never does. */
export function messageContent(subject: string, html: string, values: MessageFieldValues): MessageContent {
  const nodes = fillMessageNodes(linkAddresses(parseRichText(html)), values)
  return {
    subject: oneLine(fillMessageFields(subject, values)),
    preheader: firstWords(nodes),
    body: formattedText(nodes),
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
  /** The area of the message (communications.area); a preview has none. */
  area?: AdminArea
}

export function communicationEmail(ctx: EmailContext, input: CommunicationEmailInput): EmailMessage {
  const { subject, preheader, body } = input.content
  const rendered = renderEmail(ctx, {
    preheader,
    title: subject,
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
    ...(input.area ? { area: input.area } : {}),
  }
}
