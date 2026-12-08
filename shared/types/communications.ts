// DTOs of the communications area: the composer, the messages sent, the email log.
import type { AdminArea, EmailStatus, SessionStatus } from '../utils/constants'
import type { IsoDay } from '../utils/dates'
import type { SavedAudience } from './domain'

/** A person who would receive a message. */
export interface AudienceRecipient {
  /** What {nome} becomes in the message; '' for a contact without a name. */
  firstName: string
  /** '' for a contact without a name. */
  name: string
  email: string
}

/** POST /api/admin/communications/audience: who receives a message, before it is sent. */
export interface AudienceSummary {
  /** "Famiglie di «Sessione 1 · Giugno 2027» (titolari e riserve; stato: invitata o confermata)". */
  label: string
  count: number
  /**
   * Who matches but receives nothing: an account disabled or, in the audiences of accounts, with the invitation
   * not accepted or the address not confirmed.
   */
  excluded: number
  /** Contacts that match but asked for no more messages. */
  unsubscribed: number
  recipients: AudienceRecipient[]
}

/** A session the composer can write to. */
export interface CommunicationSessionOption {
  id: string
  title: string
  startDate: string
  endDate: string
  status: SessionStatus
}

/** GET /api/admin/communications/options */
export interface CommunicationOptions {
  sessions: CommunicationSessionOption[]
}

/** A row of GET /api/admin/communications. A draft has no `sentAt`. */
export interface CommunicationListItem {
  id: string
  subject: string
  audience: SavedAudience
  audienceLabel: string
  recipientCount: number
  sessionId: string | null
  sessionTitle: string | null
  /** Who sent it (or wrote the draft). */
  sentByName: string | null
  sentAt: string | null
  createdAt: string
}

/** One email of a communication, with its delivery status. */
export interface CommunicationRecipient {
  emailId: string
  userId: string | null
  contactId: string | null
  name: string | null
  email: string
  status: EmailStatus
  error: string | null
  createdAt: string
}

/** GET /api/admin/communications/:id */
export interface CommunicationDetail extends CommunicationListItem {
  body: string
  delivery: Record<EmailStatus, number>
  recipients: CommunicationRecipient[]
}

/** POST /api/admin/communications and POST /api/admin/communications/:id/send */
export interface CommunicationSendResult extends DeliveryReport {
  id: string
  recipients: number
}

/** What happened to a group of emails handed to deliver(). */
export interface DeliveryReport {
  sent: number
  failed: number
  simulated: number
  /** Over the daily limit: they leave by themselves, see GET /api/admin/email-log/queue. */
  queued: number
  /** Not sent: their automatic email is switched off (Comunicazioni › Automatiche). */
  disabled: number
  /** An access link among them waits in the queue: it leaves at this time («01:00»), when the count restarts. */
  later?: string
}

/** What an endpoint that sends an access link answers: `later`, when the link waits in the queue, the time it leaves. */
export interface AccessLinkResult {
  later?: string
}

/**
 * When a group of queued emails is expected to leave: right away, when the count restarts (the access emails that
 * found the day full), or at 23:59.
 */
export interface EmailDeparture {
  day: IsoDay
  time: 'now' | 'reset' | 'last'
}

/** A queued email, in order of departure. */
export interface EmailQueueItem {
  id: string
  toEmail: string
  toName: string | null
  subject: string
  template: string
  createdAt: string
  departure: EmailDeparture
}

/** GET /api/admin/email-log/quota: today's count against the limit and the expected departures. */
export interface EmailQuotaSummary {
  used: number
  /** How many more ordinary emails can leave today before the queue starts; the messages to contacts always wait. */
  ordinaryLeft: number
  queued: number
  departures: (EmailDeparture & { count: number })[]
  /** When the count restarts, in Italian time: Resend's day is UTC, so "01:00" or "02:00" in summer. */
  resetTime: string
}

/** What the quota bar shows: the summary, and whether emails are only recorded (no Resend key). */
export interface EmailQuotaStatus extends EmailQuotaSummary {
  simulated: boolean
}

/** GET /api/admin/email-log/queue: the summary and the first of the queue, in order. */
export interface EmailQueueOverview extends EmailQuotaSummary {
  items: EmailQueueItem[]
}

/** POST /api/admin/communications/preview: the email as it will look. */
export interface EmailPreview {
  subject: string
  html: string
}

/** A row of GET /api/admin/email-log. */
export interface EmailLogItem {
  id: string
  template: string
  toEmail: string
  toUserId: string | null
  toName: string | null
  subject: string
  status: EmailStatus
  error: string | null
  /** False for access emails (links, codes): their content is never kept. */
  hasContent: boolean
  sessionId: string | null
  sessionTitle: string | null
  communicationId: string | null
  createdAt: string
}

/** GET /api/admin/email-log/:id */
export interface EmailLogDetail extends EmailLogItem {
  html: string | null
}

/** A row of GET /api/admin/message-templates: a saved message the composer starts from. */
export interface MessageTemplate {
  id: string
  name: string
  subject: string
  body: string
  /** Who changes or deletes it: this area and the general one (docs/spec.md 3.18); every area uses it. */
  area: AdminArea
}
