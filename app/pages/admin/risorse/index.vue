<script setup lang="ts">
import type { ButtonProps, EmptyProps, TableColumn } from '@nuxt/ui'
import type { DocumentListItem } from '#shared/types/documents'
import {
  DOCUMENT_AUDIENCES,
  DOCUMENT_CATEGORIES,
  DOCUMENT_FORMATS,
  enumLabel,
  enumMeta,
  type DocumentAudience,
} from '#shared/utils/constants'
import { ASK_META, askOf, forWhom, type ResourceAsk } from '#shared/utils/resources'
import { TEAM_SLUG } from '#shared/utils/routes'

// The PDFs and links the camp adds (docs/spec.md 3.6). Each row says what it is, who it is for and one measure of
// where it is; the rest is on its page. A tab for each group it is for; what it asks, format and category behind
// «Filtri». Tab, search and filters live in the address, so going back from a resource finds the same list. The
// releases and the sheets the gestionale prepares have their own page (personali.vue), the archived resources a view
// of their own. "Aggiungi una risorsa" is the primary action.
const { data, error, refresh } = await useApiFetch<DocumentListItem[]>('/api/admin/documents', {
  key: 'admin-documents',
})
const { options } = useEnums()
const route = useRoute()
const router = useRouter()

const ALL = 'all'
function queryValue(key: string): string | undefined {
  const value = route.query[key]
  return typeof value === 'string' && value ? value : undefined
}
const setQuery = (patch: Record<string, string | undefined>) => router.replace({ query: { ...route.query, ...patch } })

/** A filter kept in the address: one of its values, or all. */
function queryFilter<T extends string>(key: string, values: readonly T[]) {
  return computed({
    get: () => values.find(value => value === queryValue(key)) ?? ALL,
    set: (value: T | typeof ALL) => setQuery({ [key]: value === ALL ? undefined : value }),
  })
}
const ask = queryFilter('chiede', Object.keys(ASK_META) as ResourceAsk[])
const format = queryFilter('formato', DOCUMENT_FORMATS)
const category = queryFilter('categoria', DOCUMENT_CATEGORIES)
const activeFilters = computed(() => [ask, format, category].filter(filter => filter.value !== ALL).length)

/** The tab: who the resources are for («?per=famiglie»). */
const AUDIENCE_SLUG: Record<DocumentAudience, string> = { family: 'famiglie', ...TEAM_SLUG }
const audience = computed({
  get: () => DOCUMENT_AUDIENCES.find(value => AUDIENCE_SLUG[value] === queryValue('per')) ?? ALL,
  set: (value: DocumentAudience | typeof ALL) => setQuery({ per: value === ALL ? undefined : AUDIENCE_SLUG[value] }),
})
const archivedView = computed(() => queryValue('vista') === 'archiviati')

const search = ref(queryValue('q') ?? '')
watchDebounced(search, value => setQuery({ q: value.trim() || undefined }), { debounce: 300 })
// The archive and the resources in use: each view starts from the search in its own address.
watch(archivedView, () => (search.value = queryValue('q') ?? ''))
/** The archive has only the search. */
const filtering = computed(() => Boolean(search.value.trim()) || (!archivedView.value && activeFilters.value > 0))
function clearFilters() {
  search.value = ''
  setQuery({ q: undefined, chiede: undefined, formato: undefined, categoria: undefined })
}
const filtersOpen = ref(activeFilters.value > 0)
const filtersId = useId()

const all = computed(() => data.value ?? [])
/** Added by hand: the releases and the sheets are on their own page. */
const added = computed(() => all.value.filter(d => !d.generated))
const inUse = computed(() => added.value.filter(d => !d.archivedAt))
const archived = computed(() => added.value.filter(d => d.archivedAt))
const personal = computed(() => all.value.filter(d => d.generated))
/** The signatures still missing on the releases and sheets in force. */
const personalToSign = computed(() =>
  personal.value.reduce((sum, d) => sum + (d.archivedAt ? 0 : d.progress.assigned - d.progress.signed), 0),
)

/** «Tutte» has the resources for nobody yet too. */
const isFor = (d: DocumentListItem, group: DocumentAudience | typeof ALL) =>
  group === ALL || d.audiences.includes(group)
const tabItems = computed(() =>
  ([ALL, ...DOCUMENT_AUDIENCES] as const).map(value => ({
    value,
    label: `${value === ALL ? 'Tutte' : enumLabel('documentAudience', value)} (${inUse.value.filter(d => isFor(d, value)).length})`,
  })),
)

const rows = computed(() => {
  const q = search.value.trim().toLocaleLowerCase('it')
  const found = (d: DocumentListItem) =>
    !q || [d.title, d.session?.title ?? ''].some(text => text.toLocaleLowerCase('it').includes(q))
  if (archivedView.value) return archived.value.filter(found)
  return inUse.value.filter(
    d =>
      found(d) &&
      isFor(d, audience.value) &&
      (ask.value === ALL || askOf(d) === ask.value) &&
      (format.value === ALL || d.format === format.value) &&
      (category.value === ALL || d.category === category.value),
  )
})

/** The line under the title: who it is for, what it asks (on a phone, where there is no column) and its session. */
const aboutOf = (d: DocumentListItem, withAsk = false) =>
  [forWhom(d.audiences), withAsk && ASK_META[askOf(d)].label, d.session?.title].filter(Boolean).join(' · ')

const askItems = [
  { label: 'Tutto', value: ALL },
  ...Object.entries(ASK_META).map(([value, { label }]) => ({ label, value })),
]
const formatItems = [
  { label: 'PDF e link', value: ALL },
  { label: 'Solo PDF', value: 'pdf' },
  { label: 'Solo link', value: 'link' },
]
const categoryItems = computed(() => [{ label: 'Tutte le categorie', value: ALL }, ...options('documentCategory')])

const uploadOpen = ref(false)
async function onCreated(id: string) {
  await refresh()
  await navigateTo(`/admin/risorse/${id}`)
}
const ADD: ButtonProps = {
  label: 'Aggiungi una risorsa',
  icon: 'i-lucide-plus',
  color: 'neutral',
  variant: 'outline',
  onClick: () => (uploadOpen.value = true),
}

const EMPTY_TAB: Record<DocumentAudience, string> = {
  family: 'Le famiglie non hanno ancora risorse',
  staff: 'Lo staff non ha ancora risorse',
  volunteer: 'Il v-team non ha ancora risorse',
}
/** Why the list is empty: the search or the filters, the archive, the tab, or all of them archived. */
const nothing = computed((): EmptyProps => {
  if (filtering.value) {
    return {
      icon: 'i-lucide-search-x',
      title: 'Nessuna risorsa corrisponde ai filtri',
      description: 'Prova a cercare con altre parole o azzera i filtri.',
      actions: [{ label: 'Azzera i filtri', color: 'neutral', variant: 'outline', onClick: clearFilters }],
    }
  }
  if (archivedView.value) {
    return {
      icon: 'i-lucide-archive',
      title: 'Nessuna risorsa archiviata',
      description: 'Archivia le risorse che non usi più: escono dalle scelte ma restano qui, con le loro firme.',
    }
  }
  if (audience.value !== ALL) {
    return {
      icon: 'i-lucide-library',
      title: EMPTY_TAB[audience.value],
      description: 'Aggiungine una e scegli chi la vede, oppure apri una risorsa già caricata e assegnala.',
      actions: [ADD],
    }
  }
  return {
    icon: 'i-lucide-library',
    title: 'Nessuna risorsa in uso',
    description: 'Sono tutte archiviate: aggiungine una, o riapri un’archiviata e ripristinala.',
    actions: [ADD],
  }
})

const UButton = resolveComponent('UButton')
function sortableHeader(label: string) {
  return ({
    column,
  }: {
    column: { getIsSorted: () => false | 'asc' | 'desc'; toggleSorting: (desc?: boolean) => void }
  }) => {
    const sorted = column.getIsSorted()
    return h(UButton, {
      color: 'neutral',
      variant: 'ghost',
      label,
      icon: sorted
        ? sorted === 'asc'
          ? 'i-lucide-arrow-up-narrow-wide'
          : 'i-lucide-arrow-down-wide-narrow'
        : 'i-lucide-arrow-up-down',
      class: '-mx-2.5 font-semibold text-muted',
      'aria-label': `Ordina per ${label.toLowerCase()}`,
      onClick: () => column.toggleSorting(sorted === 'asc'),
    })
  }
}
// The newest first; «Risorsa» sorts by title. The date is only the key of that first order, not a column.
const sorting = ref([{ id: 'createdAt', desc: true }])
const hidden = ref({ createdAt: false })
const columns: TableColumn<DocumentListItem>[] = [
  { accessorKey: 'title', header: sortableHeader('Risorsa') },
  { id: 'ask', header: 'Cosa chiede', meta: { class: { th: 'w-40', td: 'w-40 whitespace-nowrap' } } },
  { id: 'progress', header: 'Avanzamento', meta: { class: { th: 'w-56', td: 'w-56' } } },
  { accessorKey: 'createdAt' },
]
</script>

<template>
  <IcPage
    title="Risorse"
    description="PDF e link per famiglie, staff e v-team. Aprine una per vedere chi l’ha firmata, letta o aperta."
    width="wide"
  >
    <template #actions>
      <UButton icon="i-lucide-plus" label="Aggiungi una risorsa" @click="uploadOpen = true" />
    </template>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Non riesco a caricare le risorse"
      :description="apiErrorMessage(error)"
      :actions="[{ label: 'Riprova', color: 'error', variant: 'outline', onClick: () => refresh() }]"
    />

    <template v-else>
      <div v-if="archivedView" class="mb-5">
        <ULink
          to="/admin/risorse"
          class="inline-flex min-h-11 items-center gap-1.5 font-semibold text-primary hover:underline sm:min-h-0"
        >
          <UIcon name="i-lucide-arrow-left" class="size-4 shrink-0" aria-hidden="true" />
          Torna alle risorse in uso
        </ULink>
        <p class="mt-1 max-w-prose text-sm text-muted">
          Non sono più nelle «Risorse» di nessuno e non si assegnano. Restano qui con le loro firme: aprine una per
          ripristinarla.
        </p>
      </div>
      <div
        v-else-if="added.length || personal.length"
        class="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
      >
        <UTabs v-if="added.length" v-model="audience" :items="tabItems" :content="false" variant="link" />
        <ULink
          v-if="personal.length"
          to="/admin/risorse/personali"
          class="flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline md:min-h-0"
        >
          <UIcon name="i-lucide-file-user" class="size-5 shrink-0" aria-hidden="true" />
          Liberatorie e schede personali
          <UBadge
            v-if="personalToSign"
            color="warning"
            variant="subtle"
            size="sm"
            :label="`${personalToSign} da firmare`"
          />
        </ULink>
      </div>

      <UEmpty
        v-if="!added.length"
        icon="i-lucide-library"
        title="Nessuna risorsa, per ora"
        description="Aggiungi il regolamento, un contratto o il link a un video e scegli chi lo vede. Per chiederne la firma o la lettura usa «Assegna» nella sua pagina."
        :actions="[ADD]"
      />

      <template v-else>
        <div class="mb-5 flex flex-wrap items-center gap-2">
          <UInput
            v-model="search"
            icon="i-lucide-search"
            placeholder="Cerca per titolo o sessione"
            aria-label="Cerca una risorsa"
            class="min-w-48 flex-1 sm:w-80 sm:flex-none"
          />
          <UButton
            v-if="!archivedView"
            color="neutral"
            variant="outline"
            icon="i-lucide-sliders-horizontal"
            :label="activeFilters ? `Filtri (${activeFilters})` : 'Filtri'"
            :aria-expanded="filtersOpen"
            :aria-controls="filtersId"
            @click="filtersOpen = !filtersOpen"
          />
          <UButton
            v-if="filtering"
            color="neutral"
            variant="link"
            icon="i-lucide-x"
            label="Azzera i filtri"
            @click="clearFilters"
          />
        </div>
        <!-- In the page, not a popup (DESIGN.md 7). -->
        <div
          v-if="!archivedView"
          v-show="filtersOpen"
          :id="filtersId"
          class="mb-5 grid gap-4 rounded-lg bg-muted p-4 sm:grid-cols-3"
        >
          <UFormField label="Cosa chiede">
            <USelect v-model="ask" :items="askItems" class="w-full" />
          </UFormField>
          <UFormField label="Formato">
            <USelect v-model="format" :items="formatItems" class="w-full" />
          </UFormField>
          <UFormField label="Categoria">
            <USelect v-model="category" :items="categoryItems" class="w-full" />
          </UFormField>
        </div>

        <UEmpty v-if="!rows.length" v-bind="nothing" />

        <template v-else>
          <UTable
            v-model:sorting="sorting"
            v-model:column-visibility="hidden"
            :data="rows"
            :columns="columns"
            class="hidden rounded-lg border border-default bg-elevated md:block"
            :ui="{ th: 'text-sm font-semibold text-muted', td: 'align-top text-default whitespace-normal' }"
          >
            <template #title-cell="{ row }">
              <div class="flex items-start gap-2.5">
                <UIcon
                  :name="enumMeta('documentFormat', row.original.format).icon"
                  :aria-label="enumLabel('documentFormat', row.original.format)"
                  class="mt-0.5 size-4 shrink-0 text-muted"
                />
                <div class="min-w-0">
                  <ULink :to="`/admin/risorse/${row.original.id}`" class="font-semibold text-primary hover:underline">
                    {{ row.original.title }}
                  </ULink>
                  <p v-if="aboutOf(row.original)" class="text-sm text-muted">{{ aboutOf(row.original) }}</p>
                </div>
              </div>
            </template>
            <template #ask-cell="{ row }">
              <span class="inline-flex items-center gap-1.5">
                <UIcon :name="ASK_META[askOf(row.original)].icon" class="size-4 text-muted" aria-hidden="true" />
                {{ ASK_META[askOf(row.original)].label }}
              </span>
            </template>
            <template #progress-cell="{ row }">
              <DocumentsResourceProgress :resource="row.original" />
            </template>
          </UTable>

          <ul class="divide-y divide-default rounded-lg border border-default bg-elevated md:hidden">
            <li v-for="doc in rows" :key="doc.id">
              <NuxtLink
                :to="`/admin/risorse/${doc.id}`"
                class="flex items-start gap-3 p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <UIcon
                  :name="enumMeta('documentFormat', doc.format).icon"
                  :aria-label="enumLabel('documentFormat', doc.format)"
                  class="mt-1 size-4 shrink-0 text-muted"
                />
                <div class="min-w-0 flex-1 space-y-2">
                  <div>
                    <p class="font-semibold break-words text-primary">{{ doc.title }}</p>
                    <p class="text-sm text-muted">{{ aboutOf(doc, true) }}</p>
                  </div>
                  <DocumentsResourceProgress :resource="doc" />
                </div>
                <UIcon name="i-lucide-chevron-right" class="mt-1 size-5 shrink-0 text-dimmed" aria-hidden="true" />
              </NuxtLink>
            </li>
          </ul>
        </template>

        <UButton
          v-if="!archivedView && archived.length"
          :to="{ query: { vista: 'archiviati' } }"
          color="neutral"
          variant="link"
          icon="i-lucide-archive"
          :label="`Risorse archiviate (${archived.length})`"
          class="mt-4 px-0 pointer-coarse:min-h-11"
        />
      </template>
    </template>

    <DocumentsDocumentFormScreen v-model:open="uploadOpen" @saved="onCreated" />
  </IcPage>
</template>
