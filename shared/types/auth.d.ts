// The user kept in the sealed session cookie (nuxt-auth-utils). Keep it small: the server re-reads
// the account on every request (server/utils/auth.ts), so a role or status change takes effect at once.
import type { AdminArea, StaffStatus, StaffTeam, UserRole } from '../utils/constants'

declare module '#auth-utils' {
  interface User {
    id: string
    role: UserRole
    email: string
    firstName: string
    lastName: string
  }

  interface UserSession {
    /** ISO instant of the sign-in; sessions older than the last password change are refused. */
    loggedInAt: string
    /**
     * Staff only: where the application stands, read again at every fetch of the session (never sealed in
     * the cookie, server/plugins/staff-session.ts). Until the approval the area is the home alone.
     */
    staffStatus?: StaffStatus
    /** Staff only: staff or v-team, read with it. */
    staffTeam?: StaffTeam
    /** Admins only: the areas they work in (docs/spec.md 3.18), read at every fetch like the staff status. */
    adminAreas?: AdminArea[]
  }
}

export {}
