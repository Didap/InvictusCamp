// Communications (docs/spec.md, 3.7): the audience of a message, the message itself, the filters of
// the email log. The same schemas feed the composer's UForm and the API.
import { z } from 'zod'
import type { Audience, AudienceType, PastAudience, SavedAudience } from '../types/domain'
import {
  CONTACT_KINDS,
  CONVOCATION_STATUSES,
  EMAIL_STATUSES,
  enumLabel,
  PARTICIPATION_KINDS,
  PARTICIPATION_STATUSES,
  STAFF_TEAMS,
  type ContactKind,
  type ConvocationStatus,
  type ParticipationKind,
  type ParticipationStatus,
  type StaffTeam,
} from '../utils/constants'
import { AUTOMATIC_EMAIL_KEYS, AUTOMATIC_EMAILS } from '../utils/automatic-emails'
import { andList, orList, plural } from '../utils/format'
import { fieldIssue, MESSAGE_FIELDS, messageIssue } from '../utils/message-fields'
import { richTextChecked } from '../utils/rich-text'
import { ID_LIST_MAX, zListQuery, zOptional, zRequiredText, zText } from './common'
import { zGroupIds } from './contacts'
import { zRequiredRichText, zRichText } from './rich-text'

export const AUDIENCE_TYPES = [
  'contacts',
  'session_families',
  'session_staff',
  'users',
] as const satisfies readonly AudienceType[]

/** The choices of the composer; `users` only when it is opened from the page of a person. */
export const AUDIENCE_TYPE_META: Record<AudienceType, { label: string; description: string; icon: string }> = {
  contacts: {
    label: 'Contatti dell’anagrafica',
    description: 'Gruppi, tipi di contatto o singole persone',
    icon: 'i-lucide-book-user',
  },
  session_families: {
    label: 'Le famiglie di una sessione',
    description: 'Titolari e riserve, per stato',
    icon: 'i-lucide-calendar-heart',
  },
  session_staff: {
    label: 'Staff o v-team di una sessione',
    description: 'Per squadra e stato della convocazione',
    icon: 'i-lucide-calendar-check',
  },
  users: {
    label: 'Persone scelte',
    description: 'Le persone da cui hai aperto il messaggio',
    icon: 'i-lucide-user-check',
  },
  training: {
    label: 'Interessati a una formazione',
    description: 'Chi ha detto che una formazione gli interessa',
    icon: 'i-lucide-graduation-cap',
  },
}

/** The audiences of accounts of before: how they read, and the contacts a draft of theirs starts again from. */
const PAST_AUDIENCES: Record<PastAudience['type'], { label: string; kinds: ContactKind[] }> = {
  all_families: { label: 'Tutte le famiglie', kinds: ['family'] },
  all_staff: { label: 'Tutto lo staff approvato', kinds: ['staff', 'volunteer'] },
  staff_candidates: { label: 'Candidature da valutare', kinds: [] },
}

/** The most contacts picked one by one (their names are read by id): over it, a group. */
export const AUDIENCE_CONTACTS_MAX = ID_LIST_MAX

/** Families of a session written to unless the administration chooses otherwise: those who know about it. */
export const DEFAULT_FAMILY_STATUSES: ParticipationStatus[] = ['invited', 'confirmed']
/** Staff of a session written to by default: convocation sent or accepted. */
export const DEFAULT_STAFF_STATUSES: ConvocationStatus[] = ['sent', 'accepted']

const zSessionId = z.uuid({ error: 'Scegli una sessione' })

export const zAudience = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('contacts'),
    groupIds: zGroupIds,
    kinds: z.array(z.enum(CONTACT_KINDS)).max(CONTACT_KINDS.length),
    contactIds: z.array(z.uuid()).max(AUDIENCE_CONTACTS_MAX, {
      error: `Al massimo ${AUDIENCE_CONTACTS_MAX} contatti scelti uno per uno: per scrivere a di più usa un gruppo`,
    }),
  }),
  z.object({
    type: z.literal('session_families'),
    sessionId: zSessionId,
    kinds: z.array(z.enum(PARTICIPATION_KINDS)).max(PARTICIPATION_KINDS.length).optional(),
    statuses: z.array(z.enum(PARTICIPATION_STATUSES)).max(PARTICIPATION_STATUSES.length).optional(),
  }),
  z.object({
    type: z.literal('session_staff'),
    sessionId: zSessionId,
    teams: z.array(z.enum(STAFF_TEAMS)).max(STAFF_TEAMS.length).optional(),
    statuses: z.array(z.enum(CONVOCATION_STATUSES)).max(CONVOCATION_STATUSES.length).optional(),
  }),
  z.object({
    type: z.literal('users'),
    userIds: z
      .array(z.uuid())
      .min(1, { error: 'Scegli almeno una persona' })
      .max(1000, { error: 'Al massimo 1000 persone' }),
  }),
  z.object({ type: z.literal('training'), optionId: z.uuid({ error: 'Scegli una formazione' }) }),
]) satisfies z.ZodType<Audience>

export const audienceRequestSchema = z.object({ audience: zAudience })

const zBody = zRichText(60_000)
const zRequiredBody = zRequiredRichText(60_000)

const communicationFields = z.object({
  subject: zRequiredText(200),
  body: zRequiredBody,
  audience: zAudience,
})

/** Adds the issue `check` finds in the subject and in the words of the body, each under its own field. */
function checkTexts(check: (text: string) => string | null) {
  return (message: { subject: string; body: string }, ctx: z.RefinementCtx) => {
    const texts = { subject: message.subject, body: richTextChecked(message.body) }
    for (const key of ['subject', 'body'] as const) {
      const issue = check(texts[key])
      if (issue) ctx.addIssue({ code: 'custom', path: [key], message: issue })
    }
  }
}

/**
 * A message sent now. The fields in braces must be ones filled by themselves, and the parts in square
 * brackets of a template must be completed.
 */
export const communicationSchema = communicationFields.superRefine((message, ctx) => {
  // A session audience whose session is still to choose counts as one: its own error says what is missing.
  const hasSession = audienceSessionId(message.audience) !== null
  checkTexts(text => messageIssue(text, hasSession))(message, ctx)
})
export type CommunicationInput = z.infer<typeof communicationSchema>

/** A draft can be saved before the body is written, and with the template's parts still to complete. */
export const communicationDraftSchema = communicationFields.extend({ body: zBody })
export type CommunicationDraftInput = z.infer<typeof communicationDraftSchema>

/**
 * The message as written, and what its fields become for one recipient. `mailing`: to the contacts of the
 * «Anagrafica», with the link to stop receiving the messages.
 */
export const emailPreviewSchema = z.object({
  subject: zText(200),
  body: zBody,
  values: z.partialRecord(z.enum(MESSAGE_FIELDS), z.string().max(300)),
  mailing: z.boolean(),
})

/** A saved message to start from. Its parts in square brackets are completed in each message. */
export const messageTemplateSchema = z
  .object({ name: zRequiredText(80), subject: zRequiredText(200), body: zRequiredBody })
  .superRefine(checkTexts(text => fieldIssue(text)))
export type MessageTemplateInput = z.infer<typeof messageTemplateSchema>

/** Empty query values ("?status=") read as missing. */
export const communicationListQuery = zListQuery.extend({
  sessionId: zOptional(z.uuid()),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})

export const emailLogQuery = zListQuery.extend({
  template: zOptional(z.string().trim().max(60)),
  status: zOptional(z.enum(EMAIL_STATUSES)),
  sessionId: zOptional(z.uuid()),
  communicationId: zOptional(z.uuid()),
  /** Only the last N days. */
  days: zOptional(z.coerce.number().int().min(1).max(366)),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
})
export type EmailLogQuery = z.infer<typeof emailLogQuery>

/** What each template is, in the log: the automatic emails, then the keys that only older rows carry. */
export const EMAIL_TEMPLATE_LABELS: Record<string, string> = {
  ...Object.fromEntries(AUTOMATIC_EMAIL_KEYS.map(key => [key, AUTOMATIC_EMAILS[key].label])),
  communication: 'Comunicazione',
  // Before the invitation had one text per role.
  'auth.invite': 'Invito all’accesso',
}

export function emailTemplateLabel(template: string): string {
  return EMAIL_TEMPLATE_LABELS[template] ?? template
}

// ─── The composer's state ──────────────────────────────────────────────────────────────────────────

/** Every control of the audience picker, whatever the chosen type. */
export interface AudienceDraft {
  type: AudienceType
  groupIds: string[]
  contactKinds: ContactKind[]
  contactIds: string[]
  sessionId?: string
  kinds: ParticipationKind[]
  familyStatuses: ParticipationStatus[]
  staffTeams: StaffTeam[]
  staffStatuses: ConvocationStatus[]
  userIds: string[]
  /** The training option, for its interested. */
  optionId?: string
}

export function emptyAudienceDraft(type: AudienceType = 'contacts'): AudienceDraft {
  return {
    type,
    groupIds: [],
    contactKinds: [],
    contactIds: [],
    kinds: [...PARTICIPATION_KINDS],
    familyStatuses: [...DEFAULT_FAMILY_STATUSES],
    staffTeams: [...STAFF_TEAMS],
    staffStatuses: [...DEFAULT_STAFF_STATUSES],
    userIds: [],
  }
}

/** The audience the picker describes; a session type without a session keeps an empty id (invalid). */
export function audienceFromDraft(draft: AudienceDraft): Audience {
  switch (draft.type) {
    case 'contacts':
      return {
        type: draft.type,
        groupIds: [...draft.groupIds],
        kinds: [...draft.contactKinds],
        contactIds: [...draft.contactIds],
      }
    case 'session_families':
      return {
        type: draft.type,
        sessionId: draft.sessionId ?? '',
        kinds: [...draft.kinds],
        statuses: [...draft.familyStatuses],
      }
    case 'session_staff':
      return {
        type: draft.type,
        sessionId: draft.sessionId ?? '',
        teams: [...draft.staffTeams],
        statuses: [...draft.staffStatuses],
      }
    case 'users':
      return { type: draft.type, userIds: [...draft.userIds] }
    case 'training':
      return { type: draft.type, optionId: draft.optionId ?? '' }
  }
}

export function draftFromAudience(audience: SavedAudience): AudienceDraft {
  if (isPastAudience(audience)) {
    return { ...emptyAudienceDraft(), contactKinds: [...PAST_AUDIENCES[audience.type].kinds] }
  }
  const draft = emptyAudienceDraft(audience.type)
  if (audience.type === 'contacts') {
    draft.groupIds = [...audience.groupIds]
    draft.contactKinds = [...audience.kinds]
    draft.contactIds = [...audience.contactIds]
  } else if (audience.type === 'session_families') {
    draft.sessionId = audience.sessionId
    if (audience.kinds) draft.kinds = [...audience.kinds]
    if (audience.statuses) draft.familyStatuses = [...audience.statuses]
  } else if (audience.type === 'session_staff') {
    draft.sessionId = audience.sessionId
    if (audience.teams) draft.staffTeams = [...audience.teams]
    if (audience.statuses) draft.staffStatuses = [...audience.statuses]
  } else if (audience.type === 'users') {
    draft.userIds = [...audience.userIds]
  } else if (audience.type === 'training') {
    draft.optionId = audience.optionId
  }
  return draft
}

function isPastAudience(audience: SavedAudience): audience is PastAudience {
  return Object.hasOwn(PAST_AUDIENCES, audience.type)
}

/** Whether the composer still has to choose someone: no group, no type, no contact. */
export function isEmptyAudience(audience: Audience): boolean {
  if (audience.type === 'contacts') {
    return !audience.groupIds.length && !audience.kinds.length && !audience.contactIds.length
  }
  return audience.type === 'users' && !audience.userIds.length
}

/** The session an audience belongs to, if any. */
export function audienceSessionId(audience: SavedAudience): string | null {
  return audience.type === 'session_families' || audience.type === 'session_staff' ? audience.sessionId : null
}

/** What describeAudience needs to name what an audience holds by id. */
interface AudienceNames {
  sessionTitle?: string | null
  /** The name of a group of the «Anagrafica»; null when it was deleted. */
  groupName?: (id: string) => string | null
}

/**
 * One line that says who receives a message: "Famiglie di «Sessione 1» (titolari e riserve; invitata o confermata)",
 * "Anagrafica: gruppo «Donatori», tipo Famiglia, 2 contatti scelti".
 */
export function describeAudience(audience: SavedAudience, names: AudienceNames = {}): string {
  if (isPastAudience(audience)) return PAST_AUDIENCES[audience.type].label
  const session = names.sessionTitle ? `«${names.sessionTitle}»` : 'una sessione'
  switch (audience.type) {
    case 'contacts': {
      const groupIds = [...new Set(audience.groupIds)]
      const kinds = [...new Set(audience.kinds)]
      if (kinds.length === CONTACT_KINDS.length) return 'Tutta l’anagrafica'
      const groups = groupIds.map(id => {
        const name = names.groupName?.(id)
        return name ? `«${name}»` : 'uno eliminato'
      })
      const parts = [
        groups.length && `${groups.length === 1 ? 'gruppo' : 'gruppi'} ${andList(groups)}`,
        kinds.length &&
          `${kinds.length === 1 ? 'tipo' : 'tipi'} ${andList(kinds.map(kind => enumLabel('contactKind', kind)))}`,
        audience.contactIds.length && plural(new Set(audience.contactIds).size, 'contatto scelto', 'contatti scelti'),
      ].filter(Boolean)
      return parts.length ? `Anagrafica: ${parts.join(', ')}` : 'Anagrafica (nessuno scelto)'
    }
    case 'session_families': {
      const parts: string[] = []
      const kinds = audience.kinds ?? [...PARTICIPATION_KINDS]
      if (kinds.length === 1) parts.push(kinds[0] === 'slot' ? 'solo titolari' : 'solo riserve')
      else if (kinds.length === 0) parts.push('nessun tipo scelto')
      else parts.push('titolari e riserve')
      const statuses = audience.statuses ?? [...PARTICIPATION_STATUSES]
      if (statuses.length < PARTICIPATION_STATUSES.length) {
        parts.push(
          statuses.length
            ? `stato: ${orList(statuses.map(s => enumLabel('participationStatus', s).toLowerCase()))}`
            : 'nessuno stato scelto',
        )
      }
      return `Famiglie di ${session} (${parts.join('; ')})`
    }
    case 'session_staff': {
      const teams = [...new Set(audience.teams ?? STAFF_TEAMS)]
      const who = teams.length === 1 ? enumLabel('staffTeam', teams[0]!) : 'Staff e v-team'
      if (!teams.length) return `${who} di ${session} (nessuna squadra scelta)`
      const statuses = [...new Set(audience.statuses ?? CONVOCATION_STATUSES)]
      if (statuses.length >= CONVOCATION_STATUSES.length) return `${who} di ${session}`
      return statuses.length
        ? `${who} di ${session} (convocazione: ${orList(statuses.map(s => enumLabel('convocationStatus', s).toLowerCase()))})`
        : `${who} di ${session} (nessuno stato scelto)`
    }
    case 'users':
      return plural(new Set(audience.userIds).size, 'persona scelta', 'persone scelte')
    case 'training':
      return 'Interessati a una formazione'
  }
}
