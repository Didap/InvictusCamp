import { adminHome, adminPageAllowed } from '#shared/utils/admin-areas'
import { inStaffArea } from '#shared/utils/constants'
import { GUEST_ONLY_PATHS, ROLE_HOME, areaRole, isPublicPath, isSignatureLink } from '#shared/utils/routes'

// Who may open what. The server checks again on every API call; this only keeps people on their pages.
// Staff not approved yet see only their home (spec 3.4); an admin, the pages of their areas (docs/spec.md 3.18).
export default defineNuxtRouteMiddleware(to => {
  const { loggedIn, user, session } = useUserSession()
  const adminAreas = session.value?.adminAreas
  // The areas come with the session's fetch: until then the server alone decides.
  const home = !user.value
    ? '/accedi'
    : user.value.role === 'admin' && adminAreas
      ? adminHome(adminAreas)
      : ROLE_HOME[user.value.role]

  if (to.path === '/') return navigateTo(loggedIn.value ? home : '/accedi', { replace: true })

  // Who signs their release without an account opens it by the link of their email, signed in or not.
  if (isSignatureLink(to.path, to.query)) return

  if (isPublicPath(to.path)) {
    if (loggedIn.value && (GUEST_ONLY_PATHS as readonly string[]).includes(to.path)) {
      return navigateTo(home, { replace: true })
    }
    return
  }

  if (!loggedIn.value || !user.value) {
    return navigateTo({ path: '/accedi', query: { redirect: to.fullPath } })
  }

  const role = areaRole(to.path)
  if (role && role !== user.value.role) return navigateTo(home, { replace: true })

  if (role === 'staff' && to.path !== home && !inStaffArea(session.value?.staffStatus)) {
    return navigateTo(home, { replace: true })
  }
  if (role === 'admin' && adminAreas && to.path !== home && !adminPageAllowed(adminAreas, to.path)) {
    return navigateTo(home, { replace: true })
  }
})
