<script setup lang="ts">
import type { ButtonProps, TableColumn } from '@nuxt/ui'
import type { DeliveryReport } from '#shared/types/communications'
import type { SessionListItem } from '#shared/types/sessions'
import { STAFF_AGE_FILTERS, sheetAnswerChoices, sheetFilterQuestions } from '#shared/schemas/staff'
import type { FormDto } from '#shared/types/forms'
import type { StaffListItem } from '#shared/types/staff'
import { ageOn, todayIso } from '#shared/utils/dates'
import { formatAge, formatDayRange, fullName, plural } from '#shared/utils/format'
import { teamOfSlug, teamPath } from '#shared/utils/routes'

// The staff, or the v-team (/admin/v-team): two separate lists of the same page (spec 3.4). Applications to
// review, approved people, everyone; tab and filters in the query string, so the back button returns to the same
// list. The table shows who people are (roles, city, age) and the «Valutazione»; status, application date and
// availability are on the page of each person.
definePageMeta({ path: '/admin/:team(staff|v-team)' })
const route = useRoute()
const team = computed(() => teamOfSlug(route.params.team))
const { label } = useEnums()
const router = useRouter()
const api = useApi()
const confirm = useConfirm()
const { roleFilterItems, roleList, tagsOf } = useStaffLabels(team)

const queryValue = (key: string) => {
  const value = route.query[key]
  return typeof value === 'string' && value ? value : undefined
}
/**
 * Every change of one move in a single replace (two in a row would both start from the same query), with the tab shown:
 * the counts a filter changes do not move it to another.
 */
const setQuery = (patch: Record<string, string | undefined>) =>
  router.replace({ query: { tab: tab.value, ...route.query, ...patch } })
const filterModel = (key: string) =>
  computed({
    get: () => queryValue(key) ?? 'all',
    set: (value: string) => setQuery({ [key]: value === 'all' ? undefined : value }),
  })

// Availability (P1): anyone, at least one session not started yet, none, or a session (who can come to it).
const availability = filterModel('availability')
const SESSION_FREE = ['all', 'any', 'none']
const sessionId = computed(() => (SESSION_FREE.includes(availability.value) ? null : availability.value))
// «Risposta della scheda»: a question of the team's sheet, never of the health data, and what its answer is. The
// server filters: the answers never reach this page.
const question = computed({
  get: () => queryValue('question') ?? 'all',
  // A question starts from its first answer (Sì, its first option, «Ha risposto»): never half a filter.
  set: (value: string) => {
    const first = answersOf.value.get(value)?.[0]
    setQuery({ question: first && value, answer: first?.value })
  },
})
const answer = filterModel('answer')
const bySheet = computed(() => question.value !== 'all' && answer.value !== 'all')
const [{ data, error, refresh }, { data: sessions }, { data: sheetForm }] = await Promise.all([
  useApiFetch<StaffListItem[]>('/api/admin/staff', {
    query: computed(() => ({
      team: team.value,
      sessionId: sessionId.value ?? undefined,
      ...(bySheet.value && { question: question.value, answer: answer.value }),
    })),
  }),
  useApiFetch<SessionListItem[]>('/api/admin/sessions', { query: { status: 'draft,inviting,confirmed' } }),
  useApiFetch<FormDto>(() => `/api/admin/forms/${team.value}`),
])
const staff = computed(() => data.value ?? [])
const availabilityItems = computed(() => [
  { label: 'Tutte le persone', value: 'all' },
  { label: 'Almeno una sessione', value: 'any' },
  { label: 'Nessuna sessione', value: 'none' },
  ...(sessions.value ?? []).map(session => ({
    label: `${session.title} (${formatDayRange(session.startDate, session.endDate)})`,
    value: session.id,
  })),
])
// Applications to review have no availability yet: the filter applies to the other tabs.
const byAvailability = computed(() => availability.value !== 'all' && tab.value !== 'review')

const TABS = ['review', 'approved', 'all'] as const
type Tab = (typeof TABS)[number]
const counts = computed(() => ({
  review: staff.value.filter(person => person.status === 'applied').length,
  approved: staff.value.filter(person => person.status === 'approved').length,
  all: staff.value.length,
}))
const tab = computed<Tab>({
  get: () => {
    const value = route.query.tab as Tab
    if (TABS.includes(value)) return value
    return counts.value.review ? 'review' : 'approved'
  },
  set: value => {
    router.replace({ query: { ...route.query, tab: value } })
  },
})
const tabItems = computed(() => [
  { label: 'Da valutare', value: 'review', badge: counts.value.review || undefined },
  { label: `${label('staffTeam', team.value)} approvato`, value: 'approved', badge: counts.value.approved },
  { label: 'Tutti', value: 'all', badge: counts.value.all },
])

const q = ref(queryValue('q') ?? '')
watchDebounced(
  q,
  value => {
    if (value.trim() !== (queryValue('q') ?? '')) setQuery({ q: value.trim() || undefined })
  },
  { debounce: 300 },
)
// The same page opened without a search (the menu) clears the box too.
watch(
  () => queryValue('q'),
  value => {
    if (!value) q.value = ''
  },
)
const role = filterModel('role')
const age = filterModel('age')
const ageItems = [
  { label: 'Tutte le età', value: 'all' },
  ...STAFF_AGE_FILTERS.map(filter => ({ label: filter.label, value: filter.value })),
]

const sheetQuestions = computed(() => sheetFilterQuestions(sheetForm.value?.content.sections ?? []))
const questionItems = computed(() => [
  { label: 'Tutte le risposte', value: 'all' },
  ...sheetQuestions.value.map(item => ({ label: item.short ?? item.label, value: item.id })),
])
/** The answers to choose of each question. */
const answersOf = computed(() => new Map(sheetQuestions.value.map(item => [item.id, sheetAnswerChoices(item)])))
const answerItems = computed(() => answersOf.value.get(question.value) ?? [])
// What an old link names and the menus no longer have (a session closed since, a question taken out of the form, an
// answer it no longer has): the list without those filters, in one replace.
watchEffect(() => {
  const stale: Record<string, undefined> = {}
  if (sessions.value && sessionId.value && !sessions.value.some(session => session.id === sessionId.value)) {
    stale.availability = undefined
  }
  if (sheetForm.value && question.value !== 'all' && !answerItems.value.some(item => item.value === answer.value)) {
    Object.assign(stale, { question: undefined, answer: undefined })
  }
  if (Object.keys(stale).length) setQuery(stale)
})
/** The menus as wide as their longest choice, within the screen. */
const SELECT_UI = { content: 'min-w-fit max-w-[90vw]' }

const filtered = computed(
  () => Boolean(q.value.trim()) || role.value !== 'all' || age.value !== 'all' || byAvailability.value || bySheet.value,
)
/** A list that does not load: again, or without the filters (an old link can name what is no longer there). */
const errorActions = computed<ButtonProps[]>(() => [
  { label: 'Riprova', color: 'error', variant: 'outline', onClick: () => refresh() },
  ...(filtered.value
    ? [{ label: 'Azzera i filtri', color: 'neutral', variant: 'ghost', onClick: resetFilters } as const]
    : []),
])
function resetFilters() {
  q.value = ''
  setQuery({
    q: undefined,
    role: undefined,
    age: undefined,
    availability: undefined,
    question: undefined,
    answer: undefined,
  })
}

const today = todayIso()
const ageOf = (person: StaffListItem) => (person.birthDate ? ageOn(person.birthDate, today) : null)
function inAgeRange(person: StaffListItem): boolean {
  const range = STAFF_AGE_FILTERS.find(filter => filter.value === age.value)
  const years = ageOf(person)
  return !range || (years !== null && years >= range.min && years <= range.max)
}
function hasAvailability(person: StaffListItem): boolean {
  if (!byAvailability.value) return true
  if (availability.value === 'any') return person.availableSessions > 0
  if (availability.value === 'none') return person.availableSessions === 0
  return Boolean(person.available)
}

const plain = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
const rows = computed(() => {
  const term = plain(q.value.trim())
  const list = staff.value.filter(person => {
    if (tab.value === 'review' && person.status !== 'applied') return false
    if (tab.value === 'approved' && person.status !== 'approved') return false
    if (role.value !== 'all' && !person.roles.includes(role.value)) return false
    if (!inAgeRange(person) || !hasAvailability(person)) return false
    return !term || plain(`${person.firstName} ${person.lastName} ${person.email} ${person.city ?? ''}`).includes(term)
  })
  // Applications wait in the order they arrived.
  if (tab.value === 'review') return [...list].sort((a, b) => (a.appliedAt ?? '').localeCompare(b.appliedAt ?? ''))
  return list
})

const rolesOf = (person: StaffListItem) => roleList(person.roles, 'Non indicati')
const labelsOpen = ref(false)

// Bulk approval (Da valutare): each person approved receives the outcome email, a disabled account nothing.
const selection = ref<Record<string, boolean>>({})
const selectedRows = computed(() => rows.value.filter(row => selection.value[row.userId]))
const selectedIds = computed(() => selectedRows.value.map(row => row.userId))
watch(tab, () => {
  selection.value = {}
})
function toggle(id: string, value: boolean) {
  selection.value = { ...selection.value, [id]: value }
}
const allSelected = computed<boolean | 'indeterminate'>(() =>
  !selectedIds.value.length ? false : selectedIds.value.length === rows.value.length ? true : 'indeterminate',
)
function toggleAll(value: boolean) {
  selection.value = value ? Object.fromEntries(rows.value.map(row => [row.userId, true])) : {}
}
const approving = ref(false)
async function approveSelected() {
  const count = selectedIds.value.length
  const emails = selectedRows.value.filter(row => row.accountStatus !== 'disabled').length
  const who =
    count === 1
      ? 'La persona potrà indicare la disponibilità ed essere convocata'
      : 'Le persone potranno indicare la disponibilità ed essere convocate'
  const told =
    emails === count
      ? `${count === 1 ? 'Riceve' : 'Ognuna riceve'} l’email con l’esito`
      : 'L’email con l’esito arriva solo a chi ha l’account attivo'
  const leave = emails === 0 ? 'nessuna email parte' : emails === 1 ? 'parte 1 email' : `partono ${emails} email`
  const ok = await confirm({
    title: count === 1 ? 'Approvi la candidatura selezionata?' : `Approvi ${count} candidature?`,
    description: `${who}. ${told}: ${leave}.`,
    confirmLabel: emails ? `Approva e invia ${emails} email` : count === 1 ? 'Approva' : `Approva ${count} candidature`,
  })
  if (!ok) return
  approving.value = true
  try {
    const result = await api<{ approved: number; skipped: number } & DeliveryReport>('/api/admin/staff/approve', {
      method: 'POST',
      body: { userIds: selectedIds.value },
    })
    notifySuccess(
      result.approved === 1 ? 'Candidatura approvata' : `${result.approved} candidature approvate`,
      deliveryOutcome(result),
    )
    selection.value = {}
    await refresh()
  } catch (error) {
    notifyError(error)
  } finally {
    approving.value = false
  }
}

const UButton = resolveComponent('UButton')
function sortable(title: string) {
  return ({
    column,
  }: {
    column: { getIsSorted: () => false | 'asc' | 'desc'; toggleSorting: (desc?: boolean) => void }
  }) => {
    const sorted = column.getIsSorted()
    return h(UButton, {
      color: 'neutral',
      variant: 'ghost',
      label: title,
      icon:
        sorted === 'asc'
          ? 'i-lucide-arrow-up-narrow-wide'
          : sorted === 'desc'
            ? 'i-lucide-arrow-down-wide-narrow'
            : 'i-lucide-arrow-up-down',
      class: '-mx-2.5 font-semibold',
      'aria-label': `Ordina per ${title.toLowerCase()}`,
      onClick: () => column.toggleSorting(sorted === 'asc'),
    })
  }
}
const columns = computed<TableColumn<StaffListItem>[]>(() => [
  ...(tab.value === 'review' && rows.value.length ? [{ id: 'select' }] : []),
  { id: 'name', accessorFn: row => `${row.lastName} ${row.firstName}`, header: sortable('Nome') },
  { id: 'roles', header: 'Ruoli' },
  { accessorKey: 'city', header: sortable('Città') },
  { id: 'age', accessorFn: row => ageOf(row) ?? -1, header: sortable('Età') },
  { id: 'tags', header: 'Valutazione' },
  { id: 'whatsapp', header: () => h('span', { class: 'sr-only' }, 'WhatsApp') },
])
</script>

<template>
  <IcPage :title="label('staffTeam', team)" width="wide">
    <template #actions>
      <UButton
        :to="`${teamPath(team)}/modulo`"
        icon="i-lucide-id-card"
        label="Modulo della scheda"
        color="neutral"
        variant="outline"
        :ui="{ label: 'max-sm:sr-only' }"
        class="pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center"
      />
      <UButton
        icon="i-lucide-tags"
        label="Ruoli e valutazione"
        color="neutral"
        variant="outline"
        :ui="{ label: 'max-sm:sr-only' }"
        class="pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center"
        @click="labelsOpen = true"
      />
    </template>
    <StaffLabelsScreen v-model:open="labelsOpen" :team="team" @deleted="refresh" />

    <div class="space-y-5">
      <UTabs v-model="tab" :items="tabItems" :content="false" variant="link" class="w-full overflow-x-auto" />

      <div class="flex flex-wrap items-end gap-3">
        <UFormField label="Cerca" class="w-full sm:w-72">
          <UInput v-model="q" icon="i-lucide-search" placeholder="Nome, email o città" class="w-full" />
        </UFormField>
        <UFormField label="Ruolo" class="w-full sm:w-60">
          <USelect v-model="role" :items="roleFilterItems" class="w-full" />
        </UFormField>
        <UFormField label="Età" class="w-full sm:w-44">
          <USelect v-model="age" :items="ageItems" class="w-full" />
        </UFormField>
        <UFormField v-if="tab !== 'review'" label="Disponibilità" class="w-full sm:w-80">
          <USelect v-model="availability" :items="availabilityItems" class="w-full" />
        </UFormField>
        <fieldset class="w-full sm:w-auto">
          <legend class="text-sm font-medium text-default">Risposta della scheda</legend>
          <div class="mt-1 flex flex-col gap-2 sm:flex-row">
            <USelect
              v-model="question"
              :items="questionItems"
              :ui="SELECT_UI"
              aria-label="Domanda della scheda"
              class="w-full sm:w-64"
            />
            <USelect
              v-if="question !== 'all'"
              v-model="answer"
              :items="answerItems"
              :ui="SELECT_UI"
              aria-label="Risposta"
              class="w-full sm:w-44"
            />
          </div>
        </fieldset>
        <UButton
          class="pointer-coarse:min-h-11"
          v-if="filtered"
          label="Azzera i filtri"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          @click="resetFilters"
        />
        <UButton
          v-if="tab === 'review' && selectedIds.length"
          class="pointer-coarse:min-h-11 sm:ms-auto"
          icon="i-lucide-badge-check"
          :label="selectedIds.length === 1 ? 'Approva la selezionata' : `Approva le ${selectedIds.length} selezionate`"
          :loading="approving"
          @click="approveSelected"
        />
      </div>
      <p v-if="!error" class="text-sm text-muted" aria-live="polite">
        {{ plural(rows.length, 'persona', 'persone') }}{{ filtered ? ' con questi filtri' : '' }}
      </p>

      <UAlert
        v-if="error"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="Non riesco a caricare l’elenco"
        :description="apiErrorMessage(error)"
        :actions="errorActions"
      />
      <UEmpty
        v-else-if="!rows.length && filtered"
        icon="i-lucide-search-x"
        title="Nessuna persona corrisponde alla ricerca"
        description="Cambia le parole cercate o i filtri."
        :actions="[{ label: 'Azzera i filtri', color: 'neutral', variant: 'outline', onClick: resetFilters }]"
      />
      <UEmpty
        v-else-if="!rows.length && tab === 'review'"
        icon="i-lucide-inbox"
        title="Nessuna candidatura da valutare"
        description="Quando qualcuno completa e invia la candidatura dalla sua area, la trovi qui. Quando la decidi, riceve l’email con l’esito."
      />
      <UEmpty
        v-else-if="!rows.length"
        icon="i-lucide-users"
        title="Nessuna persona in questo elenco"
        description="Le persone approvate possono indicare la disponibilità ed essere convocate alle sessioni. Approvale dalla scheda Da valutare."
      />

      <template v-else>
        <UTable :data="rows" :columns="columns" :get-row-id="row => row.userId" class="hidden lg:block">
          <template #select-header>
            <UCheckbox
              :model-value="allSelected"
              aria-label="Seleziona tutte le candidature"
              @update:model-value="value => toggleAll(value === true)"
            />
          </template>
          <template #select-cell="{ row }">
            <UCheckbox
              :model-value="Boolean(selection[row.original.userId])"
              :aria-label="`Seleziona ${fullName(row.original)}`"
              @update:model-value="value => toggle(row.original.userId, value === true)"
            />
          </template>
          <template #name-cell="{ row }">
            <ULink :to="teamPath(team, row.original.userId)" class="font-semibold text-primary hover:underline">
              {{ fullName(row.original) }}
            </ULink>
          </template>
          <template #roles-cell="{ row }">
            <span class="whitespace-normal">{{ rolesOf(row.original) }}</span>
          </template>
          <template #city-cell="{ row }">
            <span :class="row.original.city ? '' : 'text-dimmed'">{{ row.original.city ?? 'Non indicata' }}</span>
          </template>
          <template #age-cell="{ row }">
            <span v-if="row.original.birthDate" class="tabular-nums">{{ ageOf(row.original) }}</span>
            <span v-else class="text-dimmed">Non indicata</span>
          </template>
          <template #tags-cell="{ row }">
            <StaffTags :tags="tagsOf(row.original.tags)" empty="Nessuna" />
          </template>
          <template #whatsapp-cell="{ row }">
            <div class="-my-1.5 flex justify-end">
              <IcWhatsAppButton :phone="row.original.phone" :name="fullName(row.original)" />
            </div>
          </template>
        </UTable>

        <ul class="divide-y divide-default rounded-lg border border-default bg-elevated lg:hidden">
          <li v-for="person in rows" :key="person.userId" class="flex gap-3 p-4">
            <UCheckbox
              v-if="tab === 'review'"
              :model-value="Boolean(selection[person.userId])"
              :aria-label="`Seleziona ${fullName(person)}`"
              class="pt-1"
              @update:model-value="value => toggle(person.userId, value === true)"
            />
            <div class="min-w-0 flex-1 space-y-2">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <ULink :to="teamPath(team, person.userId)" class="font-semibold text-primary hover:underline">
                  {{ fullName(person) }}
                </ULink>
              </div>
              <p class="text-sm">
                {{ rolesOf(person) }}<span v-if="person.city" class="text-muted"> · {{ person.city }}</span
                ><span v-if="person.birthDate" class="text-muted"> · {{ formatAge(ageOf(person)!) }}</span>
              </p>
              <StaffTags :tags="tagsOf(person.tags)" />
            </div>
            <IcWhatsAppButton :phone="person.phone" :name="fullName(person)" class="-mt-2 -mr-2 self-start" />
          </li>
        </ul>
      </template>
    </div>
  </IcPage>
</template>
