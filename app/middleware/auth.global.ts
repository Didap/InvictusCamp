import { inStaffArea } from '#shared/utils/constants'
import { GUEST_ONLY_PATHS, ROLE_HOME, areaRole, isPublicPath, isSignatureLink } from '#shared/utils/routes'

// Who may open what. The server checks again on every API call; this only keeps people on their pages.
// Staff not approved yet see only their home (spec 3.4).
export default defineNuxtRouteMiddleware(to => {
  const { loggedIn, user } = useUserSession()
  const home = user.value ? ROLE_HOME[user.value.role] : '/accedi'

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

  if (role === 'staff' && to.path !== home && !inStaffArea(useUserSession().session.value?.staffStatus)) {
    return navigateTo(home, { replace: true })
  }
})
