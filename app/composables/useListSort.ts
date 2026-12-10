import { UButton } from '#components'

export type SortOrder = 'asc' | 'desc'

/** A sortable column: the header, and each direction in words for the menu. */
export interface SortLabel {
  label: string
  asc: string
  desc: string
}

/**
 * The order of a list sorted on the server, from one map of labels: the headers of its table (a second click
 * reverses) and, where the table becomes a list without headers, the same orders as the items and model of an
 * «Ordina per» menu ("Persona, dalla A alla Z"). Choosing the order already shown changes nothing. Call it in setup.
 */
export function useListSort<K extends string>(
  labels: Record<K, SortLabel>,
  state: { sort: Readonly<Ref<K>>; order: Readonly<Ref<SortOrder>>; set: (sort: K, order: SortOrder) => void },
) {
  function sortHeader(key: K) {
    const { label } = labels[key]
    return () => {
      const active = state.sort.value === key
      const next = active && state.order.value === 'asc' ? 'desc' : 'asc'
      return h(UButton, {
        color: 'neutral',
        variant: 'ghost',
        label,
        trailingIcon: active
          ? state.order.value === 'asc'
            ? 'i-lucide-arrow-up'
            : 'i-lucide-arrow-down'
          : 'i-lucide-arrow-up-down',
        class: '-mx-2.5 font-semibold',
        'aria-label': `${label}: ordina in ordine ${next === 'asc' ? 'crescente' : 'decrescente'}`,
        onClick: () => state.set(key, next),
      })
    }
  }

  const sortItems = (Object.keys(labels) as K[]).flatMap(key =>
    (['asc', 'desc'] as const).map(direction => ({
      label: `${labels[key].label}, ${labels[key][direction]}`,
      value: `${key}:${direction}`,
    })),
  )
  const sortChoice = computed({
    get: () => `${state.sort.value}:${state.order.value}`,
    set: (value: string) => {
      if (value === sortChoice.value) return
      const [key, direction] = value.split(':') as [K, SortOrder]
      state.set(key, direction)
    },
  })

  return { sortHeader, sortItems, sortChoice }
}
