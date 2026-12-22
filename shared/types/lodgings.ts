import type {
  ConvocationStatus,
  LodgingFeature,
  LodgingLocation,
  ParticipationStatus,
  StaffTeam,
} from '../utils/constants'
import type { FamilyStay } from '../utils/stay'

/** A lodging of the camp (docs/spec.md 3.11). */
export interface Lodging {
  id: string
  name: string
  location: LodgingLocation
  beds: number
  singleBeds: number
  doubleBeds: number
  sofaBeds: number
  accessible: boolean
  features: LodgingFeature[]
  description: string | null
}

/** GET /api/admin/lodgings: with the sessions that place a family or the staff in it. */
export interface LodgingListItem extends Lodging {
  sessions: number
  /** How many photos it has. */
  photos: number
}

/** A photo of a lodging, in its order: the image opens from GET /api/files/:fileId. */
export interface LodgingPhoto {
  id: string
  fileId: string
  /** Also the text of the image for who cannot see it; without one, «Foto 2 di …». */
  caption: string | null
}

/** The lodging a family has in a session, once the layout is shown to the families: how it is made, its photos. */
export interface FamilyLodging extends Lodging {
  photos: LodgingPhoto[]
}

/** A family holding a place in the session, with what the Alloggi tab needs to place it. */
export interface SessionLodgingFamily {
  /** The participation (session_families row). */
  id: string
  familyId: string
  familyName: string
  status: ParticipationStatus
  /** The cards in Componenti. */
  people: number
  /** The answer "Esigenze per l'alloggio" of the family data. */
  needs: LodgingFeature[]
  /** What else it asked for there, in words: for a person to check, no lodging says it has it. */
  otherNeeds: string[]
  /** Whether it comes for the day, and how far it lives (campStay). */
  stay: FamilyStay | null
  km: number | null
  lodgingId: string | null
}

/** A family as the V-team area reads it in the tab (docs/spec.md 3.18, §8): who sleeps where, by name. */
export type SessionLodgingFamilyName = Pick<SessionLodgingFamily, 'id' | 'familyName' | 'lodgingId'>

/** A person of the session staff or v-team (an open convocation), with the lodging they sleep in. */
export interface SessionLodgingStaff {
  /** The convocation (session_staff row). */
  id: string
  name: string
  team: StaffTeam
  status: ConvocationStatus
  lodgingId: string | null
}

/** GET /api/admin/sessions/:id/lodgings */
export interface SessionLodgingsDto {
  /** Assignments change while the session is not completed nor cancelled. */
  editable: boolean
  /** Since when the families see their lodging (ISO instant); null while the layout is being made. */
  sharedAt: string | null
  lodgings: Lodging[]
  families: SessionLodgingFamily[]
  staff: SessionLodgingStaff[]
}

/** The tab for the V-team area: the families by name only (no people, needs, referent or phone). */
export interface SessionLodgingsNamesDto extends Omit<SessionLodgingsDto, 'families'> {
  families: SessionLodgingFamilyName[]
}
