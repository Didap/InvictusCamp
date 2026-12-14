import type { FamilyTagDto } from '#shared/types/families'

/**
 * The tags of the families (admin pages): one request shared by every component that asks, refreshed by the
 * editor after a change.
 */
export function useFamilyTags() {
  // `defer`: a component mounted while the request is on its way waits for it instead of sending another.
  const { data, refresh } = useApiFetch<FamilyTagDto[]>('/api/admin/families/tags', {
    key: 'family-tags',
    dedupe: 'defer',
  })
  const tags = computed(() => data.value ?? [])
  const tagsOf = (ids: readonly string[]): FamilyTagDto[] =>
    ids.flatMap(id => tags.value.find(tag => tag.id === id) ?? [])
  return { tags, tagsOf, refresh }
}
