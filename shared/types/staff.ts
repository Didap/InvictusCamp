// DTOs of the staff area (applications, review, availability, convocations). Dates are ISO days,
// instants ISO strings. Never a raw `users` row.
import type { RequiredStaffDocument } from '../schemas/staff'
import type { FileDto } from './api'
import type { MySignatureItem } from './documents'
import type { AnswerFiles, FormAnswers, FormContent, FormView } from './forms'
import type {
  ConvocationStatus,
  ItalianRegion,
  PersonalDocumentCategory,
  SessionStatus,
  StaffRole,
  StaffStatus,
  StaffTagColor,
  StaffTeam,
  UserStatus,
} from '../utils/constants'
import type { IsoDay } from '../utils/dates'

/** The outcome emails of a review, sent with the decision (or from «Comunica l’esito» when they never left). */
export type StaffOutcomeTemplate = 'staff.approved' | 'staff.rejected'

/** The health answers of a sheet, under the consent: in GET /api/staff/sheet, for the person. */
export interface StaffHealthDto {
  answers: FormAnswers
  consentAt: string | null
}

/** GET /api/admin/staff/:userId/health: the same for the administration (audited), with the questions. */
export interface StaffHealthDetail extends StaffHealthDto {
  form: Pick<FormContent, 'sections' | 'retired'>
  /** The questions not asked: their conditions say no. */
  hidden: string[]
}

/** The personal sheet as stored (/staff/scheda): null where it is not filled in. */
export interface StaffSheet {
  birthDate: IsoDay | null
  birthPlace: string | null
  fiscalCode: string | null
  address: string | null
  city: string | null
  postalCode: string | null
  province: string | null
  region: ItalianRegion | null
}

/**
 * The contract that follows an accepted convocation: `none` when the session has no contract,
 * `missing` when it has one but the person has no open request, `pending` to sign, `signed`.
 */
export type ContractState = 'none' | 'missing' | 'pending' | 'signed'

/** A session someone gave (or can give) availability for: the whole session, never part of it. */
export interface AvailabilitySession {
  id: string
  title: string
  startDate: IsoDay
  endDate: IsoDay
}

/** A personal document of a staff account (titles, certificates, ID). */
export interface StaffDocumentDto {
  id: string
  title: string
  category: PersonalDocumentCategory
  file: FileDto
  createdAt: string
}

// ─── Administration ────────────────────────────────────────────────────────────────────────────────

/** A role of the staff or of the v-team (docs/spec.md 3.4), with how many people and convocations have it. */
export interface StaffRoleDto {
  id: StaffRole
  name: string
  team: StaffTeam
  people: number
  convocations: number
}

/** A tag of the «Valutazione», with how many people have it. */
export interface StaffTagDto {
  id: string
  name: string
  color: StaffTagColor
  people: number
}

/** GET /api/admin/staff/labels: the roles of both teams and the tags the administration created, in their order. */
export interface StaffLabels {
  roles: StaffRoleDto[]
  tags: StaffTagDto[]
}

/** GET /api/admin/staff: one row per staff account. */
export interface StaffListItem {
  userId: string
  firstName: string
  lastName: string
  email: string
  phone: string | null
  accountStatus: UserStatus
  status: StaffStatus
  team: StaffTeam
  roles: StaffRole[]
  /** Ids of the tags of the «Valutazione». */
  tags: string[]
  city: string | null
  birthDate: IsoDay | null
  appliedAt: string | null
  /** Sessions not started yet the person said they can come to. */
  availableSessions: number
  /** Whether they can come to the session asked for (GET /api/admin/staff?sessionId=), else null. */
  available: boolean | null
}

/** A convocation seen from the page of the person. */
export interface StaffConvocationSummary {
  id: string
  sessionId: string
  sessionTitle: string
  sessionStatus: SessionStatus
  startDate: IsoDay
  endDate: IsoDay
  roleName: string | null
  status: ConvocationStatus
  sentAt: string | null
  respondedAt: string | null
  declineReason: string | null
  contract: ContractState
  /** Accepted and, if the session has a contract, signed. */
  confirmed: boolean
}

/** The outcome email of the review: the one the status calls for, when it last left, and its proposed text. */
export interface StaffOutcome {
  template: StaffOutcomeTemplate | null
  /** For «Comunica l’esito»: empty once the outcome left. */
  subject: string
  defaultMessage: string
  sentAt: string | null
  /** The last outcome email is still waiting in the daily queue. */
  queued: boolean
}

/** GET /api/admin/staff/:userId */
export interface StaffDetail {
  /** The whole page: general area, or V-team for a person of the v-team (without the health part). */
  view: 'full'
  userId: string
  firstName: string
  lastName: string
  email: string
  phone: string | null
  accountStatus: UserStatus
  createdAt: string
  status: StaffStatus
  team: StaffTeam
  sheet: StaffSheetDetail
  /** When the person consented to health data: the reserved section opens only then. */
  healthConsentAt: string | null
  roles: StaffRole[]
  /** Ids of the tags of the «Valutazione»: never shown to the person. */
  tags: string[]
  cv: FileDto | null
  appliedAt: string | null
  reviewedAt: string | null
  reviewedByName: string | null
  /** Internal notes of the review: never shown to the person. */
  reviewNotes: string | null
  /** Sessions the person said they can come to, by date. */
  availability: AvailabilitySession[]
  /** When the person confirmed the availability, and asked to reopen it: «Riapri la disponibilità». */
  availabilityConfirmedAt: string | null
  availabilityResetRequestedAt: string | null
  convocations: StaffConvocationSummary[]
  documents: StaffDocumentDto[]
  /** The required documents (CV, ID in PDF) not there yet, once in the staff area. */
  documentsMissing: RequiredStaffDocument[]
  /** The trainings of «Formazione» the person is interested in. */
  training: Pick<TrainingOption, 'id' | 'title'>[]
  outcome: StaffOutcome
}

/**
 * A person of staff or v-team as the training area reads them in the lists (docs/spec.md 3.18, §8): contacts, team,
 * state. Never roles, tags, city, age, application or availability.
 */
export type StaffTrainingItem = Pick<
  StaffListItem,
  'userId' | 'firstName' | 'lastName' | 'email' | 'phone' | 'accountStatus' | 'status' | 'team'
>

/**
 * The page of a person as the training area reads it: contacts, the sheet without the health section and without the
 * contract formula, the identity document and the certificates, the trainings that interest them. Never the review,
 * the application, the availability, the convocations or the signatures.
 */
export interface StaffTrainingDetail extends Pick<
  StaffDetail,
  | 'userId'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'accountStatus'
  | 'status'
  | 'team'
  | 'documents'
  | 'training'
> {
  view: 'training'
  sheet: Omit<StaffSheetDetail, 'move'>
}

/** The session as the Staff tab needs it. */
export interface SessionStaffSession {
  id: string
  title: string
  startDate: IsoDay
  endDate: IsoDay
  status: SessionStatus
  staffNeeded: number
  /** Convocations can be added, sent and cancelled (the session is not concluded or cancelled). */
  editable: boolean
  contract: { id: string; title: string } | null
}

/** A convocation in the Staff tab of a session. */
export interface SessionConvocation {
  id: string
  userId: string
  firstName: string
  lastName: string
  email: string
  phone: string | null
  team: StaffTeam
  /** Roles of the person's application. */
  staffRoles: StaffRole[]
  /** Role in this session. */
  role: StaffRole | null
  status: ConvocationStatus
  message: string | null
  sentAt: string | null
  respondedAt: string | null
  declineReason: string | null
  /** The person said they can come to this session (they may have withdrawn it after being added). */
  available: boolean
  contract: ContractState
  confirmed: boolean
  /**
   * The next email reaches the person: a draft can be sent (profile still approved, account not
   * disabled); a sent or accepted one, if cancelled, is told so (account not disabled).
   */
  sendable: boolean
}

/** An approved staff or v-team member, available for the session, who can be added to it. */
export interface AvailableStaff {
  userId: string
  firstName: string
  lastName: string
  team: StaffTeam
  roles: StaffRole[]
  tags: string[]
  city: string | null
  birthDate: IsoDay | null
  /** A previous convocation to this session that was declined or cancelled. */
  previousStatus: Extract<ConvocationStatus, 'declined' | 'cancelled'> | null
}

/** GET /api/admin/convocations?sessionId= */
export interface SessionStaffData {
  session: SessionStaffSession
  convocations: SessionConvocation[]
  available: AvailableStaff[]
}

// ─── Staff side ────────────────────────────────────────────────────────────────────────────────────

/** GET /api/staff/sheet: the personal sheet, with the account's details and the form of the team. */
export interface StaffSheetDto extends StaffSheetSaved {
  account: { firstName: string; lastName: string; email: string; phone: string | null }
  team: StaffTeam
  form: FormView
}

/** PUT /api/staff/sheet: the sheet as saved, and the signature of its PDF, perhaps a new one. */
export interface StaffSheetSaved {
  sheet: StaffSheet
  /** The answers to the form but for the health ones. */
  answers: FormAnswers
  /** The files of the answers to file questions. */
  files: AnswerFiles
  health: StaffHealthDto
  /** What is still to fill in, by label: none and the PDF is made. */
  missing: string[]
  signature: StaffSheetSignature | null
  /** Sent back with a save: it is refused when the sheet changed since. */
  version: string
}

/** The sheet on the admin page of a person: what they filled in, with the form of their team. */
export interface StaffSheetDetail {
  sheet: StaffSheet
  answers: FormAnswers
  form: Pick<FormContent, 'sections' | 'retired' | 'texts' | 'fields'>
  /** The questions not asked: their conditions say no. */
  hidden: string[]
  missing: string[]
  /** What the sheet of the other team would miss, and whether moving there gives a new PDF to sign (1 email). */
  move: { missing: string[]; sendsSheet: boolean }
}

/** The PDF of the sheet in force and its signature request (`id`); null when there is none. */
export type StaffSheetSignature = Pick<MySignatureItem, 'id' | 'status' | 'signedAt'>

/** A convocation of the signed-in staff member (drafts are never shown). */
export interface MyConvocation {
  id: string
  session: {
    id: string
    title: string
    description: string | null
    location: string
    startDate: IsoDay
    endDate: IsoDay
    status: SessionStatus
  }
  roleName: string | null
  status: ConvocationStatus
  message: string | null
  sentAt: string | null
  respondedAt: string | null
  declineReason: string | null
  contract: ContractState
  /** The request to open on /firma/:id while the contract waits for the signature. */
  contractRequestId: string | null
  contractTitle: string | null
  confirmed: boolean
  /** Accept and decline are possible now. */
  answerable: boolean
}

/** GET /api/staff/convocations */
export interface MyConvocations {
  /** Approved staff can answer; an inactive person sees the ones waiting, without the buttons. */
  approved: boolean
  items: MyConvocation[]
}

/** GET /api/staff/home */
export interface StaffHome {
  status: StaffStatus
  toAnswer: MyConvocation[]
  /** Accepted convocations of sessions that have not ended. */
  upcoming: MyConvocation[]
  /**
   * Sessions not started yet: how many the person said they can come to, out of how many, and how many are
   * still to confirm.
   */
  availability: { available: number; total: number; toConfirm: number }
  /** What the personal sheet still misses, by label (the home asks for it once approved). */
  sheetMissing: string[]
  team: StaffTeam
  /** The required documents not uploaded yet (CV, ID): the home asks for them once in the staff area. */
  documentsMissing: RequiredStaffDocument[]
}

/** GET /api/staff/documents: the CV (on the profile) and the documents the person uploaded. */
export interface MyStaffDocuments {
  cv: FileDto | null
  documents: StaffDocumentDto[]
  /** The required documents not there yet: an ID counts only in PDF. */
  documentsMissing: RequiredStaffDocument[]
}

/** A session of /staff/disponibilita with the person's answer. */
export interface MyAvailabilitySession extends AvailabilitySession {
  available: boolean
  /** The person has a convocation to it (sent or accepted): the availability stays, it no longer matters. */
  convoked: boolean
  /** Confirmed: the answer changes only after the administration reopens the availability. */
  locked: boolean
}

/** GET /api/staff/availability */
export interface MyAvailability {
  /** Answers can be given and changed (approved staff only). */
  canEdit: boolean
  /** The last «Conferma le preferenze», and the reset asked since, if any. */
  confirmedAt: string | null
  resetRequestedAt: string | null
  /** The sessions not started yet, by date. */
  sessions: MyAvailabilitySession[]
}

/** POST /api/staff/convocations/:id/accept */
export interface AcceptResult {
  /** The contract to sign now, if the session has one. */
  signatureRequestId: string | null
}

// ─── Formazione ────────────────────────────────────────────────────────────────────────────────────

/** A training proposed in «Formazione». */
export interface TrainingOption {
  id: string
  title: string
  description: string | null
  /** «Data indicativa», when the administration gave one. */
  date: IsoDay | null
}

/** GET /api/admin/training: a training proposed, with who is interested. */
export interface TrainingOptionDto extends TrainingOption {
  people: { userId: string; name: string; team: StaffTeam }[]
}

/** GET /api/staff/training: a training proposed, and whether the signed-in person is interested. */
export interface MyTrainingOption extends TrainingOption {
  interested: boolean
}
