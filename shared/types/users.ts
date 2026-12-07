// DTOs of the accounts page (/admin/utenti). Never the users row itself: it holds the password hash.
import type { AdminArea, StaffStatus, StaffTeam, UserRole, UserStatus } from '../utils/constants'

/** A row of GET /api/admin/users. */
export interface UserListItem {
  id: string
  email: string
  firstName: string
  lastName: string
  phone: string | null
  role: UserRole
  status: UserStatus
  /** Self-registered accounts sign in only after confirming the address. */
  emailVerified: boolean
  lastLoginAt: string | null
  createdAt: string
  familyId: string | null
  familyName: string | null
  staffStatus: StaffStatus | null
  /** Staff or v-team: the list the page of the person is under. */
  staffTeam: StaffTeam | null
  /** Invited accounts: until when the last invitation link works (null when none does). */
  inviteExpiresAt: string | null
  /** Admins: the areas they work in (docs/spec.md 3.18); empty for the others. */
  adminAreas: AdminArea[]
}

/** POST /api/admin/users and the other account actions. */
export interface UserActionResult {
  user: UserListItem
  /** Emails that left with the action. */
  emails: number
}

/** What keeps the data of a deleted account: sessions, signatures, documents, or the actions of an administrator. */
export type DeletionKeep = 'sessions' | 'signatures' | 'documents' | 'actions'

/** GET /api/admin/users/:id/deletion: what «Elimina l’account» does, for the confirmation to say it first. */
export interface AccountDeletion {
  /** Nothing to keep: the account goes with its data. Otherwise it is deleted and its data stay five years. */
  erase: boolean
  /** Why the data stay, empty when `erase`. */
  keeps: DeletionKeep[]
  /** The sessions still open it leaves, by title. */
  openSessions: string[]
}
