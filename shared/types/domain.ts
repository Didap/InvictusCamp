import type { FormAnswers } from './forms'
import type {
  ContactKind,
  ConvocationStatus,
  ParticipationKind,
  ParticipationStatus,
  ProgrammeBlockKind,
  ProgrammeGroup,
  StaffTeam,
} from '../utils/constants'

export type { FormAnswers } from './forms'

/**
 * Health details of a young person with a condition (special category data: visible to the family itself
 * and to the administration only): the answers to the questions of DISABILITY_IDS
 * (shared/content/member-form.ts), a choice as the id of its option. The code reads the two named here.
 */
export type DisabilityInfo = FormAnswers & {
  conditions?: string[]
  /** Selettività alimentare: the canteen reads it. */
  foodSelectivity?: string
}

/**
 * «Informazioni utili» of any member, behind the same consent (food allergies are health data): what the
 * canteen and the staff need. Keys of ALLERGIES and DIETS.
 */
export interface UsefulInfo {
  allergies?: string[]
  diet?: string
  notes?: string
}

/** A staff member's allergies and intolerances that are not to food (dust mites, cat hair…): never to the canteen. */
export interface NonFoodAllergies {
  allergies?: string[]
  /** «Altro»: what the list does not have. */
  other?: string
}

/** Who a communication from the dashboard goes to (resolved by server/domain/audiences.ts). */
export type Audience =
  /** The contacts of the «Anagrafica» in any of the groups, of any of the types, or picked one by one. */
  | { type: 'contacts'; groupIds: string[]; kinds: ContactKind[]; contactIds: string[] }
  | {
      type: 'session_families'
      sessionId: string
      kinds?: ParticipationKind[]
      statuses?: ParticipationStatus[]
    }
  | { type: 'session_staff'; sessionId: string; teams?: StaffTeam[]; statuses?: ConvocationStatus[] }
  | { type: 'users'; userIds: string[] }
  /** Who said they are interested in a training option (the training area, docs/spec.md 3.18). */
  | { type: 'training'; optionId: string }

export type AudienceType = Audience['type']

/** Audiences of accounts, before the «Anagrafica»: only in the messages sent and the drafts saved then. */
export type PastAudience = { type: 'all_families' } | { type: 'all_staff' } | { type: 'staff_candidates' }

/** What a `communications` row holds. */
export type SavedAudience = Audience | PastAudience

/** One group's turn in a `groups` block: the activity (null = still to decide) and who leads it. */
export interface ProgrammeGroupTurn {
  activity: string | null
  lead: string
}

/**
 * A block of the week programme (docs/spec.md 3.10). Times are 'HH:MM' or '' (no time, e.g. breakfast).
 * `note` is for everyone in the session; `toConfirm` too (families read "Da confermare"). `staffNote`
 * is for administration and staff only (programmeForViewer).
 */
export interface ProgrammeBlock {
  id: string
  start: string
  end: string
  title: string
  kind: ProgrammeBlockKind
  note: string
  staffNote: string
  /** Who leads the block. */
  lead: string
  /** Still to confirm. */
  toConfirm: boolean
  /** Only on `groups` blocks: what each group does. */
  groups?: Record<ProgrammeGroup, ProgrammeGroupTurn>
}

export interface ProgrammeDay {
  id: string
  /** e.g. Lunedì. */
  name: string
  /** e.g. Arrivo. */
  subtitle: string
  blocks: ProgrammeBlock[]
}

/** The week of a programme (jsonb of `programmes.content`). */
export interface ProgrammeContent {
  days: ProgrammeDay[]
  /** The activities the groups rotate through, in the order the rotation lists them. */
  activities: string[]
}
