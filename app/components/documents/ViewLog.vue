<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { ResourcePerson, ResourceViewer, ResourceViews } from '#shared/types/documents'
import { enumLabel } from '#shared/utils/constants'
import { formatDateTime, formatNumber, plural } from '#shared/utils/format'
import { teamPath } from '#shared/utils/routes'

// The log of a resource (docs/spec.md 3.6): who opened it and when, person by person or one opening after the other,
// and who of the people it is for has not yet. Desktop: a table; phones: a list. `requiresSignature` says how who
// answered without an opening on record did it.
const props = defineProps<{ documentId: string; requiresSignature: boolean }>()

const { data, status, error, refresh } = useApiFetch<ResourceViews>(
  () => `/api/admin/documents/${props.documentId}/views`,
  { key: `document-views-${props.documentId}`, lazy: true },
)

const tab = ref('people')
const tabs = computed(() => [
  { value: 'people', label: `Chi l’ha vista (${data.value?.viewers.length ?? 0})`, icon: 'i-lucide-users' },
  { value: 'missing', label: `Chi manca (${data.value?.missing.length ?? 0})`, icon: 'i-lucide-user-x' },
  { value: 'log', label: `Aperture (${formatNumber(data.value?.logged ?? 0)})`, icon: 'i-lucide-history' },
])

// On a phone the tabs wrap: the sliding indicator cannot follow, so the active one draws its own line (as the tabs
// of a session do).
const TABS_UI = {
  list: 'flex-wrap',
  indicator: 'hidden',
  trigger:
    "data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:-bottom-px data-[state=active]:after:h-0.5 data-[state=active]:after:rounded-full data-[state=active]:after:bg-primary data-[state=active]:after:content-['']",
}

const search = ref('')
const matches = (person: ResourcePerson) => {
  const q = search.value.trim().toLocaleLowerCase('it')
  return !q || `${person.name} ${person.email} ${person.family?.name ?? ''}`.toLocaleLowerCase('it').includes(q)
}
const viewers = computed(() => (data.value?.viewers ?? []).filter(viewer => matches(viewer.person)))
const missing = computed(() => (data.value?.missing ?? []).filter(matches))
const people = computed(() => new Map((data.value?.viewers ?? []).map(viewer => [viewer.person.userId, viewer.person])))
const log = computed(() =>
  (data.value?.log ?? []).flatMap(({ userId, at }) => {
    const person = people.value.get(userId)
    return person && matches(person) ? [{ person, at }] : []
  }),
)
const searchable = computed(() => (data.value?.viewers.length ?? 0) + (data.value?.missing.length ?? 0) > 8)

const group = (person: ResourcePerson) =>
  person.family
    ? person.family.name
    : person.team
      ? enumLabel('staffTeam', person.team)
      : enumLabel('userRole', person.role)
const pathOf = (person: ResourcePerson) =>
  person.family ? `/admin/famiglie/${person.family.id}` : person.team ? teamPath(person.team, person.userId) : undefined
const answered = (viewer: ResourceViewer) =>
  `${props.requiresSignature ? 'Firmata' : 'Confermata'} il ${formatDateTime(viewer.signedAt)}`
const outside = 'Non è più tra chi la vede'

const columns: TableColumn<ResourceViewer>[] = [
  { id: 'person', header: 'Persona' },
  { id: 'firstAt', header: 'Prima volta' },
  { id: 'lastAt', header: 'Ultima volta' },
  { id: 'times', header: 'Volte' },
]
</script>

<template>
  <IcSection
    title="Visualizzazioni"
    description="Chi ha aperto la risorsa e quando. Le aperture a pochi minuti di distanza contano una volta, quelle dell’amministrazione non contano."
  >
    <div v-if="status === 'pending' && !data" class="space-y-2" aria-busy="true" aria-label="Caricamento del registro">
      <USkeleton v-for="i in 3" :key="i" class="h-12 w-full" />
    </div>
    <UAlert
      v-else-if="error || !data"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Non riesco a caricare le visualizzazioni"
      :description="apiErrorMessage(error)"
      :actions="[{ label: 'Riprova', color: 'error', variant: 'outline', onClick: () => refresh() }]"
    />

    <UEmpty
      v-else-if="!data.audience && !data.viewers.length"
      icon="i-lucide-history"
      title="Per ora non la vede nessuno"
      description="Scegli chi la vede o assegnala: qui trovi poi chi l’ha aperta, e quando."
    />

    <template v-else>
      <DocumentsViewProgress :views="data" class="mb-6 max-w-sm" />
      <UTabs v-model="tab" :items="tabs" :content="false" variant="link" class="mb-5" :ui="TABS_UI" />
      <UInput
        v-if="searchable"
        v-model="search"
        icon="i-lucide-search"
        placeholder="Cerca per nome, famiglia o email"
        aria-label="Cerca una persona"
        class="mb-4 w-full sm:w-72"
      />

      <!-- Person by person -->
      <template v-if="tab === 'people'">
        <p v-if="!viewers.length" class="text-muted">
          {{ search ? 'Nessuno corrisponde alla ricerca.' : 'Ancora nessuno l’ha aperta.' }}
        </p>
        <template v-else>
          <UTable
            :data="viewers"
            :columns="columns"
            caption="Chi ha visto la risorsa"
            class="hidden rounded-lg border border-default bg-elevated md:block"
            :ui="{ th: 'text-sm font-semibold text-muted', td: 'align-top text-default whitespace-normal' }"
          >
            <template #person-cell="{ row }">
              <ULink
                v-if="pathOf(row.original.person)"
                :to="pathOf(row.original.person)"
                class="font-semibold text-primary hover:underline"
              >
                {{ row.original.person.name }}
              </ULink>
              <p v-else class="font-semibold text-highlighted">{{ row.original.person.name }}</p>
              <p class="text-sm text-muted">
                {{ group(row.original.person) }}
                <template v-if="!row.original.expected"> · {{ outside }}</template>
              </p>
            </template>
            <template #firstAt-cell="{ row }">
              <template v-if="row.original.firstAt">{{ formatDateTime(row.original.firstAt) }}</template>
              <span v-else class="text-muted">Apertura non registrata</span>
            </template>
            <template #lastAt-cell="{ row }">
              <template v-if="row.original.lastAt">{{ formatDateTime(row.original.lastAt) }}</template>
              <p v-if="row.original.signedAt" class="text-sm text-muted">{{ answered(row.original) }}</p>
            </template>
            <template #times-cell="{ row }">
              <span class="tabular-nums">{{ row.original.times }}</span>
            </template>
          </UTable>

          <ul class="divide-y divide-default rounded-lg border border-default bg-elevated md:hidden">
            <li v-for="viewer in viewers" :key="viewer.person.userId" class="space-y-1 p-4">
              <ULink
                v-if="pathOf(viewer.person)"
                :to="pathOf(viewer.person)"
                class="block font-semibold break-words text-primary"
              >
                {{ viewer.person.name }}
              </ULink>
              <p v-else class="font-semibold break-words text-highlighted">{{ viewer.person.name }}</p>
              <p class="text-sm text-muted">
                {{ group(viewer.person) }}<template v-if="!viewer.expected"> · {{ outside }}</template>
              </p>
              <p v-if="viewer.lastAt" class="text-sm">
                {{ plural(viewer.times, 'volta', 'volte') }}, l’ultima il {{ formatDateTime(viewer.lastAt) }}
              </p>
              <p v-else class="text-sm text-muted">Apertura non registrata</p>
              <p v-if="viewer.signedAt" class="text-sm text-muted">{{ answered(viewer) }}</p>
            </li>
          </ul>
        </template>
      </template>

      <!-- Who has not yet -->
      <template v-else-if="tab === 'missing'">
        <p v-if="!missing.length" class="text-muted">
          {{ search ? 'Nessuno corrisponde alla ricerca.' : 'L’hanno vista tutti.' }}
        </p>
        <ul v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
          <li
            v-for="person in missing"
            :key="person.userId"
            class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3"
          >
            <ULink
              v-if="pathOf(person)"
              :to="pathOf(person)"
              class="font-semibold break-words text-primary hover:underline"
            >
              {{ person.name }}
            </ULink>
            <span v-else class="font-semibold break-words text-highlighted">{{ person.name }}</span>
            <span class="text-sm text-muted">{{ group(person) }} · {{ person.email }}</span>
          </li>
        </ul>
      </template>

      <!-- One opening after the other -->
      <template v-else>
        <p v-if="!log.length" class="text-muted">
          {{ search ? 'Nessuna apertura corrisponde alla ricerca.' : 'Nessuna apertura registrata.' }}
        </p>
        <template v-else>
          <ol class="divide-y divide-default rounded-lg border border-default bg-elevated">
            <li
              v-for="(entry, index) in log"
              :key="index"
              class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3"
            >
              <span class="font-semibold break-words text-highlighted">{{ entry.person.name }}</span>
              <span class="text-sm text-muted">
                {{ group(entry.person) }} · <span class="tabular-nums">{{ formatDateTime(entry.at) }}</span>
              </span>
            </li>
          </ol>
          <p v-if="data.logged > data.log.length" class="mt-3 text-sm text-muted">
            Le ultime {{ data.log.length }} di {{ formatNumber(data.logged) }}.
          </p>
        </template>
      </template>
    </template>
  </IcSection>
</template>
