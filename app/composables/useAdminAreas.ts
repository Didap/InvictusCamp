import { adminPageAllowed, hasArea, isGeneral, teamsOfAreas } from '#shared/utils/admin-areas'
import type { AdminArea, StaffTeam } from '#shared/utils/constants'

/**
 * The areas of the signed-in admin (docs/spec.md 3.18), read with the session at every fetch: what a page shows and
 * offers. The server decides again on every call; this only hides what would be refused. Until the session says them,
 * as the menu and the route middleware do, nothing is hidden.
 */
export function useAdminAreas() {
  const { session } = useUserSession()
  const areas = computed<AdminArea[]>(() => session.value?.adminAreas ?? ['general'])
  return {
    areas,
    /** The general area: everything. */
    general: computed(() => isGeneral(areas.value)),
    /** Whether one of `wanted` is among the areas (`general` always is). */
    has: (...wanted: AdminArea[]) => hasArea(areas.value, ...wanted),
    /** Whether they work on a team (its whole lists and pages): the general area both, V-team the v-team. */
    worksOn: (team: StaffTeam) => teamsOfAreas(areas.value).includes(team),
    /** Whether a link leads to a page of their areas (the same map as the menu and the middleware). */
    canOpen: (path: string) => adminPageAllowed(areas.value, path),
  }
}
