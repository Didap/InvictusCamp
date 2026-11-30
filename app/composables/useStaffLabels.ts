import type { StaffLabels, StaffTagDto } from '#shared/types/staff'
import type { StaffTeam } from '#shared/utils/constants'

/** «Nessun ruolo» in the menu of a role: the v-team can do without. */
const NO_ROLE = 'none'

/**
 * The roles of a team and the tags of the «Valutazione» (admin pages, spec 3.4): one request shared by every
 * component that asks, refreshed by the editor after a change. The choices are the team's; names are found in
 * both lists, as a closed session keeps the roles it had.
 */
export function useStaffLabels(team: MaybeRefOrGetter<StaffTeam>) {
  // `defer`: a component mounted while the request is on its way waits for it instead of sending another.
  const { data, refresh } = useApiFetch<StaffLabels>('/api/admin/staff/labels', {
    key: 'staff-labels',
    dedupe: 'defer',
  })
  const allRoles = computed(() => data.value?.roles ?? [])
  const roles = computed(() => allRoles.value.filter(role => role.team === toValue(team)))
  const tags = computed(() => data.value?.tags ?? [])
  const roleItems = computed(() => roles.value.map(role => ({ label: role.name, value: role.id })))
  const roleFilterItems = computed(() => [{ label: 'Tutti i ruoli', value: 'all' }, ...roleItems.value])
  const roleOptional = computed(() => toValue(team) === 'volunteer')
  /** The menu of the role in a session: its items, its value, and the role behind a value. */
  const sessionRoleItems = computed(() =>
    roleOptional.value ? [{ label: 'Nessun ruolo', value: NO_ROLE }, ...roleItems.value] : roleItems.value,
  )
  const sessionRoleValue = (role: string | null | undefined) => role ?? (roleOptional.value ? NO_ROLE : undefined)
  const sessionRoleOf = (value: unknown) => (value === NO_ROLE ? null : (value as string))
  const roleName = (id: string | null) => (id && allRoles.value.find(role => role.id === id)?.name) || null
  /** "Coordinatore, Altro", or `empty` when the person has none. */
  const roleList = (ids: readonly string[], empty: string) => ids.flatMap(id => roleName(id) ?? []).join(', ') || empty
  const tagsOf = (ids: readonly string[]): StaffTagDto[] =>
    ids.flatMap(id => tags.value.find(tag => tag.id === id) ?? [])
  return {
    roles,
    tags,
    roleItems,
    roleFilterItems,
    sessionRoleItems,
    sessionRoleValue,
    sessionRoleOf,
    roleName,
    roleList,
    tagsOf,
    refresh,
  }
}
