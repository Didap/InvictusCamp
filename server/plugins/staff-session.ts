import { eq } from 'drizzle-orm'

// The session the client reads (GET /api/_auth/session) carries, for staff, where the application
// stands: the menu and the route middleware keep a person not approved yet on their home (spec 3.4). And the
// team, for the address it writes to (useContact). For an admin, the areas they work in (docs/spec.md 3.18). Read
// at every fetch, never sealed in the cookie, so an approval, a move to the other team or new areas show at the next one.
export default defineNitroPlugin(() => {
  sessionHooks.hook('fetch', async session => {
    if (session.user?.role === 'admin') {
      const [user] = await useDb()
        .select({ adminAreas: tables.users.adminAreas })
        .from(tables.users)
        .where(eq(tables.users.id, session.user.id))
        .limit(1)
      session.adminAreas = user?.adminAreas ?? []
      return
    }
    if (session.user?.role !== 'staff') return
    const [profile] = await useDb()
      .select({ status: tables.staffProfiles.status, team: tables.staffProfiles.team })
      .from(tables.staffProfiles)
      .where(eq(tables.staffProfiles.userId, session.user.id))
      .limit(1)
    session.staffStatus = profile?.status
    session.staffTeam = profile?.team
  })
})
