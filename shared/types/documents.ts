// DTOs of the resources area (A4): documents and links of the administration, who opened them, signature requests,
// the signing page.
import type {
  DocumentArea,
  DocumentAudience,
  DocumentCategory,
  DocumentFormat,
  ResourceVisibility,
  SessionStatus,
  SignatureStatus,
  StaffResourceMode,
  StaffTeam,
  UserRole,
} from '../utils/constants'
import type { FileDto } from './api'

/** A session as the documents area shows it (choices in the assign screen, links). */
export interface DocumentSessionRef {
  id: string
  title: string
  startDate: string
  endDate: string
  status: SessionStatus
}

/** Requests not cancelled, and how many of them are signed (or read, for a document to read). */
export interface SignatureProgress {
  assigned: number
  signed: number
}

/** Who a document the gestionale prepares is for: a family (its release) or one person of staff or v-team (its sheet). */
export type DocumentOwner = 'family' | 'staff'

/** GET /api/admin/documents (and ?sessionId=, where the progress counts the requests of that session). */
export interface DocumentListItem {
  id: string
  title: string
  category: DocumentCategory
  format: DocumentFormat
  /** False for a document to read (a link always): the person confirms the reading, without a code. */
  requiresSignature: boolean
  session: { id: string; title: string } | null
  progress: SignatureProgress
  /** Who it is for, in the order of DOCUMENT_AUDIENCES: the live requests and the teams that see it. */
  audiences: DocumentAudience[]
  /** A family's release or a staff sheet, prepared by the gestionale: never changed by hand. */
  generated: boolean
  /**
   * Whose it is, when the gestionale prepared it: a family's release or the sheet of a staff or v-team member. From
   * the document itself: an archived one has its requests cancelled, so nobody in `audiences`.
   */
  owner: DocumentOwner | null
  /** The teams that see it in «Risorse», and how: to accept or to consult. Null: only who it is assigned to. */
  visibility: ResourceVisibility | null
  staffResource: StaffResourceMode | null
  views: ViewSummary
  createdAt: string
  archivedAt: string | null
  /** The area of the administration it belongs to (docs/spec.md 3.18, R4). */
  area: DocumentArea
  /**
   * The area of who asks owns it: they change, assign and archive it. Otherwise only their people are in it: they read
   * it, with the progress and the openings of their people, and remind them.
   */
  owned: boolean
}

/** Of the people a resource is for (active accounts), how many opened it, signed it or confirmed the reading. */
export interface ViewSummary {
  seen: number
  audience: number
}

/** Someone in the log of a resource. */
export interface ResourcePerson {
  /** Their account, their card (signing their release without one) or, the card removed, the request. */
  id: string
  name: string
  email: string
  role: Extract<UserRole, 'family' | 'staff'>
  team: StaffTeam | null
  family: { id: string; name: string } | null
}

export interface ResourceViewer {
  person: ResourcePerson
  /** Null when no opening is on record: they signed it or confirmed the reading all the same (`signedAt`). */
  firstAt: string | null
  lastAt: string | null
  times: number
  signedAt: string | null
  /** Among the people it is for now: counted in «Vista da N su M». */
  expected: boolean
  /** Can still open it; false for who moved to the other team, or whose account is disabled. */
  sees: boolean
}

/** GET /api/admin/documents/:id/views: the log of a resource. */
export interface ResourceViews extends ViewSummary {
  /** The last who opened it first. */
  viewers: ResourceViewer[]
  /** Those it is for who have not opened it yet. */
  missing: ResourcePerson[]
  /** The openings one by one, newest first (the last ones), and how many they are in all. */
  log: { userId: string; at: string }[]
  logged: number
}

/** Someone a document can be assigned to: active family and staff accounts. */
export interface AssignablePerson {
  id: string
  name: string
  email: string
  role: Extract<UserRole, 'family' | 'staff'>
  /** "Famiglia Rossi" for a family account. */
  familyName: string | null
}

/** GET /api/admin/documents/options: the choices of the upload and assign screens. */
export interface DocumentOptions {
  sessions: DocumentSessionRef[]
  people: AssignablePerson[]
  documents: {
    id: string
    title: string
    format: DocumentFormat
    requiresSignature: boolean
    sessionId: string | null
    visibility: ResourceVisibility | null
  }[]
}

/** The person of a request, as the administration sees it. */
export interface SignaturePerson {
  /** Their account, their card or (the card removed) the request. */
  id: string
  name: string
  email: string
  role: UserRole
  team: StaffTeam | null
  familyName: string | null
  /** An adult of the family who signs their own release by the link of their email (name and email of the card). */
  withoutAccount: boolean
  /** Their card was removed after the request: the name is the one typed in the signature, no email. */
  cardRemoved: boolean
}

/** One request in the tables of the administration (document page, account page). */
export interface SignatureRequestRow {
  id: string
  status: SignatureStatus
  person: SignaturePerson
  document: {
    id: string
    title: string
    category: DocumentCategory
    requiresSignature: boolean
    /** A family's release or a staff sheet: no request cancelled one by one (archiving withdraws the document). */
    generated: boolean
    /** Its area (docs/spec.md 3.18, R4): only its area cancels a request, the others read and remind. */
    area: DocumentArea
  }
  sessionId: string | null
  requestedAt: string
  dueDate: string | null
  remindedAt: string | null
  signedAt: string | null
  /** The full name typed by the signer. */
  signedName: string | null
  /** A signed copy can be downloaded (generated at the first download when missing). */
  hasSignedCopy: boolean
}

/** GET /api/admin/documents/:id */
export interface DocumentDetail extends Omit<DocumentListItem, 'audiences' | 'views'> {
  description: string | null
  /** The family of a release, whose page it links to. */
  familyId: string | null
  /** Its PDF, or (a link) its address: exactly one of the two. */
  file: (FileDto & { sha256: string }) | null
  url: string | null
  createdBy: string | null
  /** Somebody has already signed or read it: the file, or the address, can no longer change. */
  locked: boolean
  requests: SignatureRequestRow[]
}

/**
 * What a person opens: the PDF, or a link, whose address they get only from GET /api/documents/:id/open, which
 * records the opening. Here only the site it is on.
 */
export interface ResourceSource {
  format: DocumentFormat
  file: FileDto | null
  linkHost: string | null
}

/** GET /api/staff/resources and /api/family/resources: one of the «Risorse» of the signed-in person. */
export interface MyResource extends ResourceSource {
  id: string
  title: string
  description: string | null
  category: DocumentCategory
  mode: StaffResourceMode
  /** To accept by signing (otherwise by confirming the reading). */
  requiresSignature: boolean
  /** For one to accept: the person's request, if they have one (it is made when they open it). */
  request: { id: string; status: SignatureStatus; signedAt: string | null } | null
}

/** Who receives a document (POST /api/admin/documents/:id/assign). */
export type AssignTarget =
  | { type: 'users'; userIds: string[] }
  | { type: 'all_families' }
  /** The approved people of both teams, or of the ones named. */
  | { type: 'all_staff'; teams?: StaffTeam[] }
  | { type: 'session_families'; sessionId: string }
  /** The accepted people of the session, of both teams or of the ones named. */
  | { type: 'session_staff'; sessionId: string; teams?: StaffTeam[] }

export type AssignTargetType = AssignTarget['type']

/** The answer of an assignment, or of its dry run (the numbers of the confirmation). */
export interface AssignResult {
  /** People the target resolves to (active accounts). */
  recipients: number
  /** Of those, how many already have the document (to sign or signed): they receive nothing. */
  alreadyAssigned: number
  /** New or reopened requests, one email each. */
  created: number
  dryRun: boolean
  /** Of those emails, how many stay back because the automatic email is switched off. */
  emailsOff?: number
}

/** PUT /api/admin/documents/:id/staff-resource, also its dry run. */
export interface VisibilityResult {
  /** Who is asked to accept it; null when nobody is. */
  asked: AssignResult | null
  /** Requests still to answer cancelled, of who no longer sees it. */
  cancelled: number
  dryRun: boolean
}

/** POST /api/admin/documents/:id/remind, POST /api/admin/signatures/:id/remind */
export interface RemindResult {
  emails: number
  /** An access link that found the day's emails over waits in the queue: the time it leaves («01:00»). */
  later?: string
}

/** GET /api/signatures: the documents of the signed-in account. */
export interface MySignatureItem {
  id: string
  status: SignatureStatus
  document: { title: string; category: DocumentCategory; format: DocumentFormat; requiresSignature: boolean }
  requestedAt: string
  dueDate: string | null
  signedAt: string | null
}

/** GET /api/signatures/:id: the signing page. */
export interface SignaturePage {
  id: string
  status: SignatureStatus
  document: ResourceSource & {
    id: string
    title: string
    description: string | null
    category: DocumentCategory
    requiresSignature: boolean
  }
  dueDate: string | null
  requestedAt: string
  signedAt: string | null
  signedName: string | null
  /** Where the code is sent. */
  email: string
  /** The full name of the account (signing without one, of the card), as a hint for the typed name. */
  accountName: string
  /** The last code sent, while it can still be used. */
  code: SignatureCodeState | null
  /** A release of a person: signed after ticking the boxes of RELEASE_APPROVALS, not the one of the reading. */
  release: boolean
}

export interface SignatureCodeState {
  expiresAt: string
  /** A new code can be asked from this instant. */
  resendAt: string
  attemptsLeft: number
}
