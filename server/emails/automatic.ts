// Renders an automatic email (shared/utils/automatic-emails.ts) with the texts the administration wrote,
// or its defaults: the fields in braces filled for the recipient, the facts and the button's address
// from the platform. The body and the closing are formatted (shared/utils/rich-text.ts): the web addresses written in
// them become links before the fields are filled, so a name that looks like one never does
// (but in the outcome of a candidacy, which the administration reads and edits with the name already in it).
import {
  automaticEmailDefinition,
  fillEmailFields,
  fillEmailNodes,
  type AutomaticEmailKey,
  type EmailFieldValues,
  type EmailTexts,
  type EmailTextsByKey,
} from '../../shared/utils/automatic-emails'
import { linkAddresses, parseRichText, plainNodes, type RichNode } from '../../shared/utils/rich-text'
import { oneLine, renderEmail } from './layout'
import { firstWords, formattedText } from './rich-text'
import type { EmailContext, EmailMessage } from './types'

export interface AutomaticEmailInput {
  to: string
  toUserId?: string | null
  values: EmailFieldValues
  /** Label and value rows the platform fills (dates, place, document, code). */
  details?: { label: string; value: string }[]
  /** Where the button leads; without it the email has no button. */
  actionUrl?: string
  /** Replaces the body for this one email, formatted too (the outcome the administration wrote when sending it). */
  body?: string
  /** A plain text written for this one email (a convocation's message), after the body. */
  extra?: string | null
  sessionId?: string | null
  sensitive?: boolean
  devNote?: string
}

/** The texts the email goes out with: those written in the dashboard, or its defaults. */
export function emailTexts(texts: EmailTextsByKey | undefined, key: AutomaticEmailKey): EmailTexts {
  return texts?.[key] ?? automaticEmailDefinition(key).defaults
}

export function automaticEmail(ctx: EmailContext, key: AutomaticEmailKey, input: AutomaticEmailInput): EmailMessage {
  const texts = emailTexts(ctx.texts, key)
  const line = (text: string) => oneLine(fillEmailFields(key, text, input.values))
  const filled = (nodes: RichNode[]) => fillEmailNodes(key, linkAddresses(nodes), input.values)
  const body = filled([...parseRichText(input.body ?? texts.body), ...plainNodes(input.extra ?? '')])
  const actionLabel = line(texts.actionLabel)

  const { html, text } = renderEmail(ctx, {
    preheader: line(texts.preheader) || firstWords(body),
    title: line(texts.title),
    greeting: line(texts.greeting) || undefined,
    body: formattedText(body),
    details: input.details,
    action: input.actionUrl && actionLabel ? { label: actionLabel, url: input.actionUrl } : undefined,
    after: formattedText(filled(parseRichText(texts.after))),
    footnote: line(texts.footnote) || undefined,
  })
  return {
    to: input.to,
    toUserId: input.toUserId ?? null,
    template: key,
    subject: line(texts.subject),
    html,
    text,
    sessionId: input.sessionId ?? null,
    ...(ctx.off?.has(key) ? { switchedOff: true } : {}),
    ...(input.sensitive ? { sensitive: true } : {}),
    ...(input.devNote ? { devNote: input.devNote } : {}),
  }
}
