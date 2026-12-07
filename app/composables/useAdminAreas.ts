import { hasArea, isGeneral } from '#shared/utils/admin-areas'
import type { AdminArea, StaffTeam } from '#shared/utils/constants'

/**
 * The areas of the signed-in admin (docs/spec.md 3.18), read with the session at every fetch: what a page shows and
 * offers. The server decides again on every call; this only hides what would be refused.
 */
export function useAdminAreas() {
  const { session } = useUserSession()
  const areas = computed<AdminArea[]>(() => session.value?.adminAreas ?? [])
  return {
    areas,
    /** The general area: everything. */
    general: computed(() => isGeneral(areas.value)),
    /** Whether one of `wanted` is among the areas (`general` always is). */
    has: (...wanted: AdminArea[]) => hasArea(areas.value, ...wanted),
    /** Whether they work on a team (its whole lists and pages): the general area both, V-team the v-team. */
    worksOn: (team: StaffTeam) =>
      hasArea(areas.value, 'general', ...(team === 'volunteer' ? (['volunteer'] as const) : [])),
  }
}
