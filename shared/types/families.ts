// DTOs of the families area (A3). Health details (MemberHealth) travel only in the family's own
// endpoints and in the reserved endpoint of the administration, never in lists.
import type { FileDto, Paginated } from './api'
import type { DisabilityInfo, FormAnswers, UsefulInfo } from './domain'
import type { AnswerFiles, FormContent, FormView, MemberFormKey } from './forms'
import type { FamilyComposition } from '../schemas/families'
import type {
  FamilyFormStatus,
  GuestAgeStatus,
  ItalianRegion,
  MemberGender,
  MemberKind,
  MemberRelationship,
  ParticipationKind,
  ParticipationStatus,
  PersonalDocumentCategory,
  ReleaseKind,
  SessionStatus,
  StaffTagColor,
  UserStatus,
} from '../utils/constants'

/** A session the family takes part in, as the family home and the admin list show it. */
export interface FamilySessionRef {
  id: string
  title: string
  startDate: string
  endDate: string
  location: string
  sessionStatus: SessionStatus
  kind: ParticipationKind
  status: ParticipationStatus
}

/** A row of GET /api/admin/families. Never carries health details. */
export interface FamilyListItem {
  id: string
  name: string
  city: string | null
  province: string | null
  region: ItalianRegion | null
  memberCount: number
  /**
   * Ages of the members with a condition (null: no birth date), unsorted (formatAges orders them). Health
   * data: set only with the family's consent (withdrawing it clears the condition), shown to the
   * administration only.
   */
  fragileAges: (number | null)[]
  formStatus: FamilyFormStatus
  formSubmittedAt: string | null
  referent: { userId: string; firstName: string; lastName: string; email: string; status: UserStatus }
  /** The family's phone, the account's if the family has none. */
  phone: string | null
  /** The latest session the family is in (selected, invited or confirmed). */
  lastSession: FamilySessionRef | null
  /** Ids of `family_tags`, never shown to the family. */
  tags: string[]
}

/** A tag of the families, with how many have it. */
export interface FamilyTagDto {
  id: string
  name: string
  color: StaffTagColor
  families: number
}

/** GET /api/admin/families */
export interface FamilyListResponse extends Paginated<FamilyListItem> {
  /** Every province with at least one family, for the filter. */
  provinces: string[]
  /** Every region with at least one family, for the filter. */
  regions: ItalianRegion[]
}

/**
 * A member without health details. Name and relationship are null on a card the family has not filled
 * in yet (created when it confirmed its data): `memberName` (shared/utils/format.ts) names it anyway.
 */
export interface FamilyMemberDto {
  id: string
  firstName: string | null
  lastName: string | null
  birthDate: string | null
  gender: MemberGender | null
  relationship: MemberRelationship | null
  kind: MemberKind
  isReferent: boolean
  /** The card of the account holder (cardSigner). */
  isHolder: boolean
  birthPlace: string | null
  fiscalCode: string | null
  /** Of who signs their own release without an account. */
  email: string | null
  phone: string | null
  underGuardianship: boolean
  /** When the family saved the card; null while it is the form's (isEmptyCard). */
  filledAt: string | null
}

/** Health details of a member: special category data (GDPR art. 9), only after the consent. */
export interface MemberHealth {
  hasDisability: boolean
  disability: DisabilityInfo | null
  /** Allergies, diet and notes: for every member. */
  info: UsefulInfo | null
  /** The answers to the other questions of the cards, by question id. */
  answers: FormAnswers
}

/** A member as the family itself sees it: health is null while the consent is not given. */
export interface OwnFamilyMember extends FamilyMemberDto {
  health: MemberHealth | null
}

/** A member in the family's list: whether the card is still to complete, and whether its ID is uploaded. */
export interface FamilyMemberCard extends OwnFamilyMember {
  toComplete: boolean
  /** Required questions to answer: the gender on a card that has none, and those of the form of the card after it changed. */
  questionsToAnswer: number
  hasIdDocument: boolean
}

/** GET /api/family/members */
export interface FamilyMembersResponse {
  /** Until the family data is confirmed the cards do not exist yet: only the account holder's. */
  formStatus: FamilyFormStatus
  healthDataConsentAt: string | null
  /** Certificates, diagnoses and files of the cards uploaded: withdrawing the consent deletes them. */
  healthDocuments: number
  /** The files of the answers of the cards (with the consent). */
  files: AnswerFiles
  members: FamilyMemberCard[]
  /** The questions of the cards, as the administration set them for each group. */
  forms: Record<MemberFormKey, FormView>
}

/** PUT /api/family/members/consent */
export interface HealthConsentResult {
  healthDataConsentAt: string | null
  /** Members whose health details were deleted because the consent was withdrawn. */
  cleared: number
  /** Certificates and diagnoses deleted with them. */
  documentsRemoved: number
}

/** A document uploaded by the family (certificates, diagnoses, ID, health card). */
export interface PersonalDocumentDto {
  id: string
  category: PersonalDocumentCategory
  title: string
  member: { id: string; firstName: string; lastName: string } | null
  file: FileDto
  createdAt: string
}

/** GET /api/family/profile: the family data, with the answers to its questions. */
export interface FamilyProfileDto {
  id: string
  name: string
  address: string | null
  city: string | null
  postalCode: string | null
  province: string | null
  region: ItalianRegion | null
  phone: string | null
  formAnswers: FormAnswers
  formStatus: FamilyFormStatus
  formSubmittedAt: string | null
  /** The cards the family has, by kind. */
  cards: FamilyComposition
  /** The cards filled in: the composition never goes below them (an empty card goes with the «-»). */
  filledCards: FamilyComposition
  /** The young people with a condition among the cards, in order: the form shows their names. */
  guests: { id: string; firstName: string; filled: boolean }[]
  healthDataConsentAt: string | null
}

/** PUT /api/family/profile */
export interface FamilyDataResult {
  profile: FamilyProfileDto
  /** Cards created by this save, one per person declared beyond those already there. */
  cardsCreated: number
  /** Empty cards removed by this save, beyond the people declared. */
  cardsRemoved: number
}

/** GET /api/family/home: the greeting, what is left to do, the next session. */
export interface FamilyHomeDto {
  firstName: string
  familyName: string
  formStatus: FamilyFormStatus
  /** Required questions to answer after the form changed (shared/schemas/families.ts, questionsToAnswer). */
  questionsToAnswer: number
  memberCount: number
  /** Cards created from the family data and not filled in yet. */
  cardsToComplete: number
  /** Cards filled in with required questions to answer, after the form of the card changed. */
  cardsToUpdate: number
  healthConsent: boolean
  /** Documents waiting for the family's signature. */
  pendingSignatures: number
  /** The next session with a confirmed place. */
  nextSession: FamilySessionRef | null
  /** A completed session whose questionnaire the family has not answered yet (docs/spec.md 3.13). */
  openFeedback: { sessionId: string; title: string } | null
  /** `out`: no young person with a condition is 5 to 21 years old today (GUEST_AGE). */
  guestAge: GuestAgeStatus
}

/** GET /api/admin/families/:id: the record, without health details (those are in /health). */
export interface AdminFamilyDetail {
  id: string
  name: string
  address: string | null
  city: string | null
  postalCode: string | null
  province: string | null
  region: ItalianRegion | null
  phone: string | null
  formAnswers: FormAnswers
  formStatus: FamilyFormStatus
  formSubmittedAt: string | null
  privacyConsentAt: string | null
  healthDataConsentAt: string | null
  /** Internal notes of the administration; never sent to the family. */
  adminNotes: string | null
  /** Ids of `family_tags`, never sent to the family. */
  tags: string[]
  createdAt: string
  referent: {
    userId: string
    firstName: string
    lastName: string
    email: string
    phone: string | null
    status: UserStatus
    emailVerifiedAt: string | null
    lastLoginAt: string | null
  }
  members: FamilyMemberDto[]
  documents: PersonalDocumentDto[]
  /** Sessions where the family already holds a participation (selected, invited or confirmed). */
  activeSessionIds: string[]
  /** The questionnaire as it is now: the questions of `formAnswers`, and those taken out (`retired`). */
  form: FormContent
  /** The questions the form does not ask this family, for what it answered (their conditions say no). */
  hiddenQuestions: string[]
}

/** GET /api/admin/families/:id/health: the reserved section of the admin record. */
export interface AdminFamilyHealth {
  healthDataConsentAt: string | null
  members: (Pick<FamilyMemberDto, 'id' | 'firstName' | 'lastName' | 'kind'> &
    MemberHealth & { hiddenQuestions: string[] })[]
  /** The questions of the cards of each group as they are now, and those taken out. */
  forms: Record<MemberFormKey, FormContent>
  /** The files of the answers of the cards. */
  files: AnswerFiles
}

/** The text of the family release and the releases in force (GET /api/admin/release-text). */
export interface ReleaseTextDto {
  kind: ReleaseKind
  /** Formatted text with the fields of shared/content/release.ts. */
  body: string
  /** 0 while the text is still the Fondazione's of the code (shared/content/release-texts.ts). */
  revision: number
  updatedAt: string | null
  updatedByName: string | null
  /** Releases in force of this kind; `outdated` of them written with another text, `outdatedSigned` of those signed. */
  inForce: number
  outdated: number
  outdatedSigned: number
}

/**
 * GET /api/family/releases: the release of an adult of the family who signs it alone, by the link the email of their
 * card receives. The holder sees how it stands and can send the link again, never signs it.
 */
export interface SelfSignedReleaseDto {
  /** The signature request. */
  id: string
  /** Who signs it, and where their link goes. */
  name: string
  email: string
  title: string
  status: 'pending' | 'signed'
  /** When the link last left (the first email or a reminder): the request's dates while the log has none. */
  linkSentAt: string
  /**
   * The last email with the link: `waiting` in the queue (the day's emails were over, it leaves when the count
   * restarts), `failed` when it did not leave (to send again).
   */
  link: 'sent' | 'waiting' | 'failed'
  signedAt: string | null
}

export interface ReleaseRenewResult {
  /** Releases made again with the text in force. */
  renewed: number
  release: ReleaseTextDto
}
