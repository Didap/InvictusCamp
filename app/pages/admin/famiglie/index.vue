<script setup lang="ts">
import type { TableColumn, TableRow } from '@nuxt/ui'
import {
  cardFilterQuestions,
  DISABILITY_COUNT_FILTERS,
  FAMILY_LIST_SORTS,
  FAMILY_STAY_FILTERS,
  GUEST_AGE_FILTERS,
  MEMBERS_FILTER_MAX,
  type FamilyListSort,
} from '#shared/schemas/families'
import type { FamilyListItem, FamilyListResponse } from '#shared/types/families'
import type { FormDto } from '#shared/types/forms'
import type { SortLabel } from '~/composables/useListSort'
import { answerChoices, everyOption, formQuestions } from '#shared/utils/forms'
import { formatAges, formatDateTime, formatDayRange, fullName, plural } from '#shared/utils/format'

// The families of the camp for the administration: search, filters (questionnaire, region and province,
// whether they come for the day, members, young people with a condition: how many, of which type, how old, any answer of
// their card, for example the level of support), sortable columns. The only health detail shown is the ages of the
// members with a condition, never the condition itself (docs/spec.md, 5): the type and the answers are filters only,
// audited by the server. «Esporta» gives the families of the filters as
// Excel or PDF, without even those ages. Filters live in the query string, so the back button returns to the same list.
const PAGE_SIZE = 25
const ALL = 'all'
const FILTER_KEYS = [
  'q',
  'formStatus',
  'region',
  'province',
  'stay',
  'members',
  'disability',
  'condition',
  'question',
  'answer',
  'ageRange',
  'tag',
] as const

const route = useRoute()
const router = useRouter()
const { options } = useEnums()

function queryValue(key: string): string | undefined {
  const value = route.query[key]
  return typeof value === 'string' && value ? value : undefined
}

function setQuery(patch: Record<string, string | undefined>, keepPage = false) {
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries({ ...route.query, ...patch })) {
    if (typeof value === 'string' && value && !(key === 'page' && !keepPage)) next[key] = value
  }
  router.replace({ query: next })
}

const search = ref(queryValue('q') ?? '')
watchDebounced(search, value => setQuery({ q: value.trim() || undefined }), { debounce: 300 })

const sort = computed<FamilyListSort>(() => {
  const value = queryValue('sort')
  return (FAMILY_LIST_SORTS as readonly string[]).includes(value ?? '') ? (value as FamilyListSort) : 'name'
})
const order = computed<'asc' | 'desc'>(() => (queryValue('order') === 'desc' ? 'desc' : 'asc'))
const page = computed(() => Math.max(1, Number(queryValue('page') ?? 1) || 1))

const filterQuery = computed(() => ({
  ...Object.fromEntries(FILTER_KEYS.map(key => [key, queryValue(key)])),
  sort: sort.value,
  order: order.value,
}))
const { data, status, refresh } = await useApiFetch<FamilyListResponse>('/api/admin/families', {
  query: computed(() => ({ ...filterQuery.value, page: page.value, pageSize: PAGE_SIZE })),
})
const items = computed(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)

const filtersActive = computed(() => FILTER_KEYS.some(key => Boolean(queryValue(key))))
function resetFilters() {
  search.value = ''
  setQuery(Object.fromEntries(FILTER_KEYS.map(key => [key, undefined])))
}

function filterModel(key: string) {
  return computed({
    get: () => queryValue(key) ?? ALL,
    set: (value: string) => setQuery({ [key]: value === ALL ? undefined : value }),
  })
}
const formStatusFilter = filterModel('formStatus')
const provinceFilter = filterModel('province')
// A new region drops the province: one of another region would match nothing.
const regionFilter = computed({
  get: () => queryValue('region') ?? ALL,
  set: (value: string) => setQuery({ region: value === ALL ? undefined : value, province: undefined }),
})
const disabilityFilter = filterModel('disability')
const conditionFilter = filterModel('condition')
const stayFilter = filterModel('stay')
const ageFilter = filterModel('ageRange')
const membersFilter = filterModel('members')
/**
 * The tags chosen, all holding together (without «Venuta» and without «Inserita»: the new families). A tag and
 * its «Senza» exclude each other: the last one chosen stays.
 */
const tagIdOf = (value: string) => value.replace(/^!/, '')
const tagFilter = computed({
  get: () => queryValue('tag')?.split(',') ?? [],
  set: (values: string[]) => {
    const kept = [...new Map(values.map(value => [tagIdOf(value), value])).values()]
    setQuery({ tag: kept.join(',') || undefined })
  },
})

const formStatusItems = [
  { value: ALL, label: 'Tutti' },
  ...options('familyFormStatus').map(option => ({ value: option.value, label: option.label })),
]
/** The choices of a filter, «Tutte» (or `all`) first. */
const allOf = (items: readonly { value: string; label: string }[], all = 'Tutte') => [
  { value: ALL, label: all },
  ...items,
]
const asItems = (values: string[] = []) => values.map(value => ({ value, label: value }))
const provinceItems = computed(() => allOf(asItems(data.value?.provinces)))
const regionItems = computed(() => allOf(asItems(data.value?.regions)))
const disabilityItems = allOf(DISABILITY_COUNT_FILTERS, 'Tutti/e')
/** The types of condition, as the card of the young people with one has them now (and once had). */
const { data: guestForm } = useApiFetch<FormDto>('/api/admin/forms/youngWithCondition', { lazy: true })
const conditionItems = computed(() => {
  const question = formQuestions(guestForm.value?.content.sections ?? []).find(item => item.id === 'conditions')
  return allOf(everyOption(question).map(({ id, label }) => ({ value: id, label })))
})
/** «Risposta della scheda»: a question of the card of the young people with a condition, then one of its answers. */
const cardQuestions = computed(() => cardFilterQuestions(guestForm.value?.content.sections ?? []))
const questionItems = computed(() =>
  allOf(cardQuestions.value.map(({ id, label, short }) => ({ value: id, label: short ?? label }))),
)
const answersOf = computed(() => new Map(cardQuestions.value.map(item => [item.id, answerChoices(item)])))
const answerItems = computed(() => answersOf.value.get(questionFilter.value) ?? [])
const questionFilter = computed({
  get: () => queryValue('question') ?? ALL,
  // A question starts from its first answer: the two always travel together.
  set: (value: string) => {
    const [first] = answersOf.value.get(value) ?? []
    setQuery({ question: first && value, answer: first?.value })
  },
})
const answerFilter = computed({
  get: () => queryValue('answer') ?? '',
  set: (value: string) => setQuery({ answer: value }),
})
// A link to a question taken out of the form since, or to an answer it no longer has: the list without that filter.
watchEffect(() => {
  if (!guestForm.value || (!queryValue('question') && !queryValue('answer'))) return
  if (!answerItems.value.some(item => item.value === answerFilter.value)) {
    setQuery({ question: undefined, answer: undefined })
  }
})
const stayItems = allOf(FAMILY_STAY_FILTERS)
const ageItems = allOf(GUEST_AGE_FILTERS, 'Tutti/e')
const membersItems = allOf(
  Array.from({ length: MEMBERS_FILTER_MAX }, (_, i) => ({
    value: String(i + 1),
    label: i + 1 === MEMBERS_FILTER_MAX ? `${i + 1} o più` : String(i + 1),
  })),
  'Tutti',
)
/** The tags of the administration: the families that have one, or that do not (e.g. never came). */
const { tags, tagsOf } = useFamilyTags()
/** A tag deleted elsewhere can still be in the link: it shows, so it can be taken off. */
const tagFilterItems = computed(() => {
  const items = tags.value.flatMap(tag => [
    { value: tag.id, label: tag.name },
    { value: `!${tag.id}`, label: `Senza «${tag.name}»` },
  ])
  const gone = tagFilter.value.filter(value => !items.some(item => item.value === value))
  return [
    ...items,
    ...gone.map(value => ({ value, label: value.startsWith('!') ? 'Senza un tag eliminato' : 'Tag eliminato' })),
  ]
})
const tagsOpen = ref(false)
/** A deleted tag leaves the families that had it; the list stops filtering by it. */
function onTagDeleted(id: string) {
  const chosen = tagFilter.value
  const kept = chosen.filter(value => tagIdOf(value) !== id)
  if (kept.length < chosen.length) tagFilter.value = kept
  else refresh()
}

/** The menu as wide as its longest choice, not as the field: every choice reads whole. */
const SELECT_UI = { content: 'min-w-fit max-w-[90vw]' }

// ─── Table ───
// The headers, and below xl, where the list has no headers, the «Ordina per» menu.
const SORTS: Record<FamilyListSort, SortLabel> = {
  name: { label: 'Famiglia', asc: 'dalla A alla Z', desc: 'dalla Z alla A' },
  city: { label: 'Città', asc: 'dalla A alla Z', desc: 'dalla Z alla A' },
  members: { label: 'Componenti', asc: 'dal minore', desc: 'dal maggiore' },
  submittedAt: { label: 'Candidatura', asc: 'dalla prima', desc: "dall'ultima" },
}
const { sortHeader, sortItems, sortChoice } = useListSort(SORTS, {
  sort,
  order,
  set: (key, direction) => setQuery({ sort: key, order: direction }),
})

const columns: TableColumn<FamilyListItem>[] = [
  { accessorKey: 'name', header: sortHeader('name') },
  { id: 'referent', header: 'Referente famiglia' },
  { accessorKey: 'city', header: sortHeader('city') },
  { accessorKey: 'memberCount', header: sortHeader('members') },
  { id: 'fragileAges', header: 'Ragazzi con fragilità' },
  { accessorKey: 'formStatus', header: sortHeader('submittedAt') },
  { id: 'lastSession', header: 'Ultima sessione' },
  { id: 'whatsapp', header: () => h('span', { class: 'sr-only' }, 'WhatsApp') },
]

function place(family: FamilyListItem): string {
  return [family.city, family.province ? `(${family.province})` : null].filter(Boolean).join(' ')
}

function openRow(event: Event, row: TableRow<FamilyListItem>) {
  if ((event.target as HTMLElement | null)?.closest('a, button')) return
  navigateTo(`/admin/famiglie/${row.original.id}`)
}

/** Famiglie invites the families itself; the general area from Utenti (docs/spec.md 3.18). */
const { general } = useAdminAreas()
const inviteOpen = ref(false)
const inviteAction = computed(() =>
  general.value ? { to: '/admin/utenti' } : { onClick: () => (inviteOpen.value = true) },
)
</script>

<template>
  <IcPage title="Famiglie" width="wide">
    <template #actions>
      <UButton
        icon="i-lucide-tags"
        color="neutral"
        variant="outline"
        aria-label="Gestisci i tag"
        @click="tagsOpen = true"
      >
        <span class="hidden sm:inline">Tag</span>
      </UButton>
      <UButton
        to="/admin/famiglie/liberatoria"
        icon="i-lucide-file-pen-line"
        color="neutral"
        variant="outline"
        aria-label="Modifica il testo della liberatoria"
      >
        <span class="hidden sm:inline">Liberatoria</span>
      </UButton>
      <IcExportMenu to="/api/admin/families/export" :query="filterQuery" :disabled="!total" />
      <UButton v-if="!general" icon="i-lucide-user-plus" label="Invita una famiglia" @click="inviteOpen = true" />
    </template>

    <div class="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <UFormField label="Cerca" class="sm:col-span-2">
        <UInput
          v-model="search"
          type="search"
          icon="i-lucide-search"
          placeholder="Famiglia, referente famiglia, email, città o componente"
          class="w-full"
        />
      </UFormField>
      <UFormField label="Dati della famiglia">
        <USelect v-model="formStatusFilter" :items="formStatusItems" value-key="value" :ui="SELECT_UI" class="w-full" />
      </UFormField>
      <UFormField label="Componenti">
        <USelect v-model="membersFilter" :items="membersItems" value-key="value" :ui="SELECT_UI" class="w-full" />
      </UFormField>
      <UFormField label="Regione">
        <USelect v-model="regionFilter" :items="regionItems" value-key="value" :ui="SELECT_UI" class="w-full" />
      </UFormField>
      <UFormField label="Provincia">
        <USelect v-model="provinceFilter" :items="provinceItems" value-key="value" :ui="SELECT_UI" class="w-full" />
      </UFormField>
      <UFormField label="Diurne o residenziali">
        <USelect v-model="stayFilter" :items="stayItems" value-key="value" :ui="SELECT_UI" class="w-full" />
      </UFormField>
      <UFormField label="Ragazzi con disabilità">
        <USelect v-model="disabilityFilter" :items="disabilityItems" value-key="value" :ui="SELECT_UI" class="w-full" />
      </UFormField>
      <UFormField label="Tipologia di disabilità">
        <USelect v-model="conditionFilter" :items="conditionItems" value-key="value" :ui="SELECT_UI" class="w-full" />
      </UFormField>
      <UFormField label="Età dei ragazzi con disabilità" class="sm:col-span-2">
        <USelect v-model="ageFilter" :items="ageItems" value-key="value" :ui="SELECT_UI" class="w-full" />
      </UFormField>
      <fieldset class="sm:col-span-2">
        <legend class="text-sm font-medium text-default">Risposta della scheda dei ragazzi con disabilità</legend>
        <div class="mt-1 grid gap-2 sm:grid-cols-2">
          <USelect
            v-model="questionFilter"
            :items="questionItems"
            value-key="value"
            :ui="SELECT_UI"
            aria-label="Domanda della scheda"
            class="w-full"
          />
          <USelect
            v-if="questionFilter !== ALL"
            v-model="answerFilter"
            :items="answerItems"
            value-key="value"
            :ui="SELECT_UI"
            aria-label="Risposta"
            class="w-full"
          />
        </div>
      </fieldset>
      <UFormField label="Tag" class="sm:col-span-2">
        <USelect
          v-model="tagFilter"
          :items="tagFilterItems"
          value-key="value"
          multiple
          placeholder="Tutte"
          :ui="SELECT_UI"
          class="w-full"
        />
      </UFormField>
      <UFormField label="Ordina per" class="xl:hidden">
        <USelect v-model="sortChoice" :items="sortItems" value-key="value" :ui="SELECT_UI" class="w-full" />
      </UFormField>
    </div>

    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-muted" aria-live="polite">
        {{ plural(total, 'famiglia', 'famiglie') }}{{ filtersActive ? ' con questi filtri' : '' }}
      </p>
      <UButton
        v-if="filtersActive"
        label="Azzera i filtri"
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        @click="resetFilters"
      />
    </div>

    <UEmpty
      v-if="status !== 'pending' && !items.length"
      icon="i-lucide-heart-handshake"
      :title="filtersActive ? 'Nessuna famiglia trovata' : 'Ancora nessuna famiglia'"
      :description="
        filtersActive
          ? 'Prova a cambiare la ricerca o i filtri.'
          : `Le famiglie si registrano da sole dalla pagina di registrazione, oppure puoi invitarle ${general ? 'da Utenti' : 'tu'}.`
      "
      :actions="
        filtersActive
          ? [{ label: 'Azzera i filtri', icon: 'i-lucide-x', onClick: resetFilters }]
          : [{ label: 'Invita una famiglia', icon: 'i-lucide-user-plus', ...inviteAction }]
      "
    />

    <template v-else>
      <UTable
        :data="items"
        :columns="columns"
        :loading="status === 'pending'"
        class="hidden rounded-lg border border-default bg-elevated xl:block"
        :ui="{ tr: 'cursor-pointer', td: 'whitespace-normal' }"
        @select="openRow"
      >
        <template #name-cell="{ row }">
          <ULink :to="`/admin/famiglie/${row.original.id}`" class="font-semibold text-primary hover:underline">
            {{ row.original.name }}
          </ULink>
          <StaffTags :tags="tagsOf(row.original.tags)" label="Tag" class="mt-1" />
        </template>
        <template #referent-cell="{ row }">
          {{ fullName(row.original.referent) }}
        </template>
        <template #city-cell="{ row }">
          <p :class="place(row.original) ? '' : 'text-dimmed'">{{ place(row.original) || 'Non indicata' }}</p>
          <p v-if="row.original.region" class="text-sm text-muted">{{ row.original.region }}</p>
        </template>
        <template #fragileAges-cell="{ row }">
          <span :class="row.original.fragileAges.length ? '' : 'text-dimmed'">
            {{ formatAges(row.original.fragileAges) || 'Nessuno' }}
          </span>
        </template>
        <template #memberCount-cell="{ row }">
          <span class="tabular-nums">{{ row.original.memberCount }}</span>
        </template>
        <template #formStatus-cell="{ row }">
          <IcStatusBadge kind="familyFormStatus" :value="row.original.formStatus" />
          <p v-if="row.original.formSubmittedAt" class="mt-1 text-sm text-muted">
            {{ formatDateTime(row.original.formSubmittedAt) }}
          </p>
        </template>
        <template #lastSession-cell="{ row }">
          <template v-if="row.original.lastSession">
            <p class="text-highlighted">{{ row.original.lastSession.title }}</p>
            <p class="text-sm text-muted">
              {{ formatDayRange(row.original.lastSession.startDate, row.original.lastSession.endDate) }}
            </p>
          </template>
          <span v-else class="text-dimmed">Nessuna</span>
        </template>
        <template #whatsapp-cell="{ row }">
          <div class="-my-1.5 flex justify-end">
            <IcWhatsAppButton :phone="row.original.phone" :name="row.original.name" />
          </div>
        </template>
      </UTable>

      <ul class="divide-y divide-default rounded-lg border border-default bg-elevated xl:hidden">
        <li v-for="family in items" :key="family.id" class="flex items-start">
          <NuxtLink
            :to="`/admin/famiglie/${family.id}`"
            class="flex min-w-0 flex-1 items-start gap-3 p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <div class="min-w-0 flex-1 space-y-1">
              <p class="font-semibold text-primary">{{ family.name }}</p>
              <StaffTags :tags="tagsOf(family.tags)" label="Tag" />
              <p class="text-sm text-muted">
                {{ [fullName(family.referent), place(family), family.region].filter(Boolean).join(' · ') }}
              </p>
              <p v-if="family.fragileAges.length" class="text-sm text-muted">
                Ragazzi con fragilità: {{ formatAges(family.fragileAges) }}
              </p>
              <p class="text-sm text-muted">
                {{ plural(family.memberCount, 'componente', 'componenti')
                }}{{ family.lastSession ? ` · ${family.lastSession.title}` : '' }}
              </p>
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <IcStatusBadge kind="familyFormStatus" :value="family.formStatus" />
                <span v-if="family.formSubmittedAt" class="text-sm text-muted">
                  Candidatura del {{ formatDateTime(family.formSubmittedAt) }}
                </span>
              </div>
            </div>
            <UIcon name="i-lucide-chevron-right" class="mt-1 size-5 shrink-0 text-dimmed" aria-hidden="true" />
          </NuxtLink>
          <IcWhatsAppButton :phone="family.phone" :name="family.name" class="mt-2 mr-2" />
        </li>
      </ul>

      <div v-if="total > PAGE_SIZE" class="mt-6 flex justify-center">
        <UPagination
          :page="page"
          :total="total"
          :items-per-page="PAGE_SIZE"
          @update:page="value => setQuery({ page: String(value) }, true)"
        />
      </div>
    </template>
    <FamiliesTagsScreen v-model:open="tagsOpen" @deleted="onTagDeleted" />
    <UsersInviteScreen v-if="!general" v-model:open="inviteOpen" :roles="['family']" @invited="refresh" />
  </IcPage>
</template>
