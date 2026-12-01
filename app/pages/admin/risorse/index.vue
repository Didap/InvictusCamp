<script setup lang="ts">
import type { EmptyProps, TableColumn } from '@nuxt/ui'
import type { DocumentListItem } from '#shared/types/documents'
import { enumLabel, enumMeta, type DocumentAudience } from '#shared/utils/constants'
import { formatDay } from '#shared/utils/format'
import { ASK_META, askOf, whoSees, type ResourceAsk } from '#shared/utils/resources'

// The resources of the administration, PDFs and links: what each one asks, who sees it, how many people signed or
// read it out of those assigned and how many opened it. "Aggiungi una risorsa" is the primary action. The releases
// and the staff sheets the gestionale prepares are here too, as a format of their own.
const { data, error, refresh } = await useApiFetch<DocumentListItem[]>('/api/admin/documents', {
  key: 'admin-documents',
})
const { options } = useEnums()
const route = useRoute()
const router = useRouter()

const tab = computed({
  get: () => (route.query.vista === 'archiviati' ? 'archived' : 'active'),
  set: (value: string) =>
    router.replace({ query: { ...route.query, vista: value === 'archived' ? 'archiviati' : undefined } }),
})
const search = ref('')
const category = ref('all')
const format = ref('all')
const ask = ref<ResourceAsk | 'all'>('all')
const audience = ref<DocumentAudience | 'all'>('all')

const all = computed(() => data.value ?? [])
const active = computed(() => all.value.filter(d => !d.archivedAt))
const archived = computed(() => all.value.filter(d => d.archivedAt))
const filters = [category, format, ask, audience]
const filtering = computed(() => !!search.value.trim() || filters.some(filter => filter.value !== 'all'))
/** A release or a sheet is a PDF too, but nobody looks for it among the others. */
const formatOf = (d: DocumentListItem) => (d.generated ? 'generated' : d.format)
const rows = computed(() => {
  const q = search.value.trim().toLowerCase()
  return (tab.value === 'archived' ? archived.value : active.value).filter(
    d =>
      (!q || d.title.toLowerCase().includes(q) || d.session?.title.toLowerCase().includes(q)) &&
      (category.value === 'all' || d.category === category.value) &&
      (format.value === 'all' || formatOf(d) === format.value) &&
      (ask.value === 'all' || askOf(d) === ask.value) &&
      (audience.value === 'all' || d.audiences.includes(audience.value)),
  )
})

const tabItems = computed(() => [
  { label: `In uso (${active.value.length})`, value: 'active', icon: 'i-lucide-library' },
  { label: `Archiviate (${archived.value.length})`, value: 'archived', icon: 'i-lucide-archive' },
])
const categoryItems = computed(() => [{ label: 'Tutte le categorie', value: 'all' }, ...options('documentCategory')])
const formatItems = computed(() => [
  { label: 'PDF e link', value: 'all' },
  ...options('documentFormat').map(({ label, value }) => ({ label, value })),
  { label: 'Liberatorie e schede', value: 'generated' },
])
const askItems = [
  { label: 'Qualsiasi richiesta', value: 'all' },
  ...Object.entries(ASK_META).map(([value, { label }]) => ({ label, value })),
]

// Point 7: who a resource is for, assigned to them or in their «Risorse». One for nobody yet shows only with "Tutti".
const audienceItems = computed(() => [{ label: 'Per chiunque', value: 'all' }, ...options('documentAudience')])

function clearFilters() {
  search.value = ''
  for (const filter of filters) filter.value = 'all'
}

/** Why the tab is empty: its filters, or nothing in it. */
const nothing = computed((): EmptyProps => {
  if (filtering.value) {
    return {
      icon: 'i-lucide-search-x',
      title: 'Nessuna risorsa corrisponde ai filtri',
      description: 'Prova a cercare con altre parole o azzera i filtri.',
      actions: [{ label: 'Azzera i filtri', color: 'neutral', variant: 'outline', onClick: clearFilters }],
    }
  }
  if (tab.value === 'archived') {
    return {
      icon: 'i-lucide-archive',
      title: 'Nessuna risorsa archiviata',
      description: 'Archivia le risorse che non usi più: escono dalle scelte ma restano qui, con le loro firme.',
    }
  }
  return {
    icon: 'i-lucide-library',
    title: 'Nessuna risorsa in uso',
    description: 'Sono tutte archiviate: aggiungine una, o riapri un’archiviata e ripristinala.',
    actions: [
      {
        label: 'Aggiungi una risorsa',
        icon: 'i-lucide-plus',
        color: 'neutral',
        variant: 'outline',
        onClick: () => (uploadOpen.value = true),
      },
    ],
  }
})

const uploadOpen = ref(false)
async function onCreated(id: string) {
  await refresh()
  await navigateTo(`/admin/risorse/${id}`)
}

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
const sorting = ref([{ id: 'createdAt', desc: true }])
const columns: TableColumn<DocumentListItem>[] = [
  { accessorKey: 'title', header: sortableHeader('Risorsa') },
  { id: 'ask', header: 'Cosa chiede' },
  { id: 'audiences', header: 'Chi la vede' },
  { id: 'progress', header: 'Avanzamento' },
  { id: 'views', header: 'Visualizzazioni' },
  { accessorKey: 'createdAt', header: sortableHeader('Aggiunta il') },
]
</script>

<template>
  <IcPage
    title="Risorse"
    description="PDF e link per staff, v-team e famiglie: scegli chi li vede o a chi assegnarli, e guarda chi li ha aperti."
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

    <UEmpty
      v-else-if="!all.length"
      icon="i-lucide-library"
      title="Nessuna risorsa"
      description="Aggiungi il regolamento, un contratto o il link a un video: poi scegli se lo vedono lo staff, il v-team, tutti e due o le famiglie, oppure assegnalo a chi deve firmarlo o leggerlo."
      :actions="[
        {
          label: 'Aggiungi una risorsa',
          icon: 'i-lucide-plus',
          color: 'neutral',
          variant: 'outline',
          onClick: () => (uploadOpen = true),
        },
      ]"
    />

    <template v-else>
      <UTabs v-model="tab" :items="tabItems" :content="false" variant="link" class="mb-5" />

      <div class="mb-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Cerca per titolo o sessione"
          aria-label="Cerca una risorsa"
          class="w-full sm:w-72"
        />
        <USelect v-model="format" :items="formatItems" aria-label="Formato" class="w-full sm:w-48" />
        <USelect v-model="ask" :items="askItems" aria-label="Cosa chiede la risorsa" class="w-full sm:w-48" />
        <USelect v-model="audience" :items="audienceItems" aria-label="Chi la vede" class="w-full sm:w-40" />
        <USelect v-model="category" :items="categoryItems" aria-label="Categoria" class="w-full sm:w-52" />
        <UButton
          v-if="filtering"
          color="neutral"
          variant="link"
          icon="i-lucide-x"
          label="Azzera i filtri"
          @click="clearFilters"
        />
      </div>

      <UEmpty v-if="!rows.length" v-bind="nothing" />

      <template v-else>
        <UTable
          v-model:sorting="sorting"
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
                <p class="text-sm text-muted">
                  {{ enumLabel('documentCategory', row.original.category)
                  }}<template v-if="row.original.session"> · {{ row.original.session.title }}</template>
                </p>
              </div>
            </div>
          </template>
          <template #ask-cell="{ row }">
            <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
              <UIcon :name="ASK_META[askOf(row.original)].icon" class="size-4 text-muted" aria-hidden="true" />
              {{ ASK_META[askOf(row.original)].label }}
            </span>
          </template>
          <template #audiences-cell="{ row }">
            <ul v-if="whoSees(row.original).length">
              <li v-for="who in whoSees(row.original)" :key="who" class="whitespace-nowrap">{{ who }}</li>
            </ul>
            <span v-else class="text-muted">Nessuno, per ora</span>
          </template>
          <template #progress-cell="{ row }">
            <span v-if="askOf(row.original) === 'consult'" class="text-sm text-muted">Niente da confermare</span>
            <DocumentsSignatureProgress
              v-else
              :signed="row.original.progress.signed"
              :assigned="row.original.progress.assigned"
              :requires-signature="row.original.requiresSignature"
            />
          </template>
          <template #views-cell="{ row }">
            <DocumentsViewProgress :views="row.original.views" />
          </template>
          <template #createdAt-cell="{ row }">
            <span class="tabular-nums">{{ formatDay(row.original.createdAt.slice(0, 10)) }}</span>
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
                <p class="font-semibold break-words text-primary">{{ doc.title }}</p>
                <p class="text-sm text-muted">
                  {{ enumLabel('documentCategory', doc.category) }} · {{ ASK_META[askOf(doc)].label }}
                  <template v-if="doc.session"> · {{ doc.session.title }}</template>
                  <template v-if="whoSees(doc).length"> · {{ whoSees(doc).join(', ') }}</template>
                </p>
                <DocumentsSignatureProgress
                  v-if="askOf(doc) !== 'consult'"
                  :signed="doc.progress.signed"
                  :assigned="doc.progress.assigned"
                  :requires-signature="doc.requiresSignature"
                />
                <DocumentsViewProgress :views="doc.views" />
              </div>
              <UIcon name="i-lucide-chevron-right" class="mt-1 size-5 shrink-0 text-dimmed" aria-hidden="true" />
            </NuxtLink>
          </li>
        </ul>
      </template>
    </template>

    <DocumentsDocumentFormScreen v-model:open="uploadOpen" @saved="onCreated" />
  </IcPage>
</template>
