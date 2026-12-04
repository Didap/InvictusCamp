// The one layout of every email: cream page, white card, the brand mark, one clear action.
// Table-based and inline-styled so it renders the same in Gmail, Outlook and Apple Mail.
// Copy rules (DESIGN.md, Voice): plain Italian, short sentences, the "tu" form, no em dashes.
import { FOUNDATION, FOUNDATION_LINES } from '../../shared/content/foundation'
import { WRITE_TO_US_PATH } from '../../shared/utils/routes'
import type { EmailContext } from './types'

export const C = {
  page: '#fcf9ef',
  card: '#ffffff',
  ink: '#1f1d19',
  muted: '#5c5649',
  border: '#e6e0d1',
  primary: '#1d5fb0',
  soft: '#f6f2e6',
}

export const FONT = "'Atkinson Hyperlegible Next', 'Segoe UI', Arial, Helvetica, sans-serif"

/** A formatted text ready for an email (server/emails/rich-text.ts): its HTML, safe and styled, and its text version. */
export interface FormattedText {
  html: string
  text: string
}

export interface EmailContent {
  /** Hidden preview line shown by mail clients next to the subject. */
  preheader: string
  title: string
  /** "Ciao Anna," */
  greeting?: string
  body: FormattedText
  /** Label and value rows (dates, place, document). */
  details?: { label: string; value: string }[]
  action?: { label: string; url: string }
  /** After the button. */
  after?: FormattedText
  /** Small print under the card (why you received this, what to do if it was not you). */
  footnote?: string
  /** For a contact of the «Anagrafica», who may have no account: the link to receive no more messages. */
  unsubscribeUrl?: string
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

/** An absolute link into the app. */
export function appLink(ctx: EmailContext, path: string): string {
  return new URL(path, ctx.appUrl).toString()
}

export function link(href: string, inner: string): string {
  return `<a href="${escapeHtml(href)}" style="color:${C.primary};text-decoration:underline;word-break:break-word">${inner}</a>`
}

/** The style of a paragraph. */
export const PARAGRAPH = `margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.6;color:${C.ink}`

/** Why the email arrived, last line of the small print. */
const ACCOUNT_REASON = 'Ricevi questa email perché hai un account sul gestionale del camp.'
const CONTACT_REASON = 'Ricevi questa email perché sei tra i contatti del camp.'

/** First lines of the small print when emails leave from noreply@ with no reply-to: a reply reaches nobody. */
function noReplyNotice(ctx: EmailContext): { html: string; text: string } | null {
  if (ctx.repliesRead) return null
  const url = appLink(ctx, WRITE_TO_US_PATH)
  const why = 'l’indirizzo da cui parte non riceve messaggi. Per scriverci,'
  return {
    html: `<strong style="color:${C.ink}">Non rispondere a questa email</strong>: ${why} ${link(url, 'trovi i nostri contatti sul portale')}.<br><br>`,
    text: `NON RISPONDERE A QUESTA EMAIL: ${why} trovi i nostri contatti sul portale: ${url}`,
  }
}

export function renderEmail(ctx: EmailContext, content: EmailContent): { html: string; text: string } {
  const noReply = noReplyNotice(ctx)
  // The Fondazione's disclaimer (Nicola, 04/12/2026), the same as at the foot of the public pages.
  const [owner, place] = FOUNDATION_LINES
  const foundation = `<strong>${escapeHtml(owner)}</strong><br>${escapeHtml(place)}<br><a href="mailto:${FOUNDATION.email}" style="color:${C.muted};text-decoration:underline">${FOUNDATION.email}</a>`
  const details = content.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;background:${C.soft};border-radius:8px">${content.details
        .map(
          row =>
            `<tr><td style="padding:10px 14px;font-family:${FONT};font-size:14px;line-height:1.4;color:${C.muted};width:38%;vertical-align:top">${escapeHtml(row.label)}</td><td style="padding:10px 14px;font-family:${FONT};font-size:15px;line-height:1.4;color:${C.ink};font-weight:600;vertical-align:top">${escapeHtml(row.value)}</td></tr>`,
        )
        .join('')}</table>`
    : ''

  const action = content.action
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="border-radius:8px;background:${C.primary}"><a href="${escapeHtml(content.action.url)}" style="display:inline-block;padding:14px 24px;font-family:${FONT};font-size:16px;font-weight:700;line-height:1;color:#ffffff;text-decoration:none;border-radius:8px">${escapeHtml(content.action.label)}</a></td></tr></table>
<p style="margin:0 0 16px;font-family:${FONT};font-size:13px;line-height:1.5;color:${C.muted}">Se il pulsante non funziona, copia questo indirizzo nel browser:<br><a href="${escapeHtml(content.action.url)}" style="color:${C.primary};word-break:break-all">${escapeHtml(content.action.url)}</a></p>`
    : ''

  const html = `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(content.title)}</title>
</head>
<body style="margin:0;padding:0;background:${C.page}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(content.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page}">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 20px">
<img src="${escapeHtml(appLink(ctx, '/brand/logo-mark.png'))}" width="36" height="36" alt="" style="display:inline-block;vertical-align:middle;border:0">
<span style="display:inline-block;vertical-align:middle;margin-left:10px;font-family:${FONT};font-size:17px;font-weight:700;color:${C.ink}">Invictus Camp</span>
</td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:12px;padding:32px 28px">
<h1 style="margin:0 0 20px;font-family:${FONT};font-size:22px;line-height:1.3;font-weight:700;color:${C.ink}">${escapeHtml(content.title)}</h1>
${content.greeting ? `<p style="${PARAGRAPH}">${escapeHtml(content.greeting)}</p>` : ''}
${content.body.html}
${details}
${action}
${content.after?.html ?? ''}
</td></tr>
<tr><td style="padding:20px 8px 0;font-family:${FONT};font-size:13px;line-height:1.5;color:${C.muted}">
${noReply?.html ?? ''}
${content.footnote ? `${escapeHtml(content.footnote)}<br><br>` : ''}${foundation}<br><br>${
    content.unsubscribeUrl
      ? `${CONTACT_REASON} <a href="${escapeHtml(content.unsubscribeUrl)}" style="color:${C.muted};text-decoration:underline">Non voglio più ricevere questi messaggi</a>.`
      : ACCOUNT_REASON
  }
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`

  const text = [
    content.title,
    '',
    ...(content.greeting ? [content.greeting, ''] : []),
    ...(content.body.text ? [content.body.text, ''] : []),
    ...(content.details ?? []).map(row => `${row.label}: ${row.value}`),
    ...(content.details?.length ? [''] : []),
    ...(content.action ? [`${content.action.label}: ${content.action.url}`, ''] : []),
    ...(content.after?.text ? [content.after.text, ''] : []),
    ...(noReply ? [noReply.text, ''] : []),
    ...(content.footnote ? [content.footnote, ''] : []),
    ...FOUNDATION_LINES,
    FOUNDATION.email,
    ...(content.unsubscribeUrl
      ? ['', CONTACT_REASON, `Per non ricevere più questi messaggi: ${content.unsubscribeUrl}`]
      : []),
  ].join('\n')

  return { html, text }
}
