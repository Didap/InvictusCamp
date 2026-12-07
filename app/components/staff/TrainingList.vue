<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { SEARCH_MAX } from '#shared/schemas/common'
import type { StaffTrainingItem } from '#shared/types/staff'
import type { StaffTeam } from '#shared/utils/constants'
import { fullName } from '#shared/utils/format'
import { teamPath } from '#shared/utils/routes'
import { trainingListRows } from '#shared/utils/staff-list'

// The list of a team as the training area reads it (docs/spec.md 3.18, §8): the approved and inactive people, with
// contacts, team and state. Search by name, email and phone; «Esporta» gives the same, as Excel or PDF. Never
// applications, roles, tags, ages or availability: the server sends none of them.
const props = defineProps<{ team: StaffTeam }>()

const route = useRoute()
const router = useRouter()
const { label } = useEnums()
const { data, error, status } = await useApiFetch<StaffTrainingItem[]>('/api/admin/staff', {
  query: computed(() => ({ team: props.team })),
})

const TABS = [
  { value: 'approved', label: 'Attivi' },
  { value: 'all', label: 'Tutti' },
] as const
const tab = computed({
  get: () => (route.query.tab === 'all' ? 'all' : 'approved'),
  set: (value: string) => router.replace({ query: { ...route.query, tab: value === 'approved' ? undefined : value } }),
})
const search = computed({
  get: () => (typeof route.query.q === 'string' ? route.query.q : ''),
  set: (value: string) => router.replace({ query: { ...route.query, q: value || undefined } }),
})
const rows = computed(() => trainingListRows(data.value ?? [], { tab: tab.value, q: search.value }))

const exportItems = computed(() =>
  (['csv', 'pdf'] as const).map(format => ({
    label: format === 'csv' ? 'Excel (CSV)' : 'PDF',
    icon: format === 'csv' ? 'i-lucide-sheet' : 'i-lucide-file-text',
    to: `/api/admin/staff/export?${new URLSearchParams({ team: props.team, tab: tab.value, q: search.value, format })}`,
    external: true,
    download: true,
  })),
)

const columns: TableColumn<StaffTrainingItem>[] = [
  { id: 'name', header: 'Nome' },
  { accessorKey: 'email', header: 'Email' },
  { id: 'phone', header: 'Telefono' },
  { id: 'status', header: 'Stato' },
]
</script>

<template>
  <IcPage :title="label('staffTeam', team)" width="wide">
    <template #actions>
      <UDropdownMenu :items="exportItems" :content="{ align: 'end' }">
        <UButton icon="i-lucide-download" label="Esporta" color="neutral" variant="outline" />
      </UDropdownMenu>
    </template>

    <p class="mb-6 max-w-prose text-muted">
      Le persone approvate, attive o inattive, con i loro contatti. Apri una persona per la scheda, il documento
      d’identità e gli attestati.
    </p>

    <div class="mb-4 flex flex-wrap items-center gap-3">
      <UTabs v-model="tab" :items="[...TABS]" :content="false" size="sm" />
      <UInput
        v-model="search"
        icon="i-lucide-search"
        placeholder="Cerca per nome, email o telefono"
        :maxlength="SEARCH_MAX"
        aria-label="Cerca"
        class="w-full sm:w-80"
      />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      :title="apiErrorMessage(error, 'Non riesco a caricare l’elenco')"
    />
    <UTable
      v-else
      :data="rows"
      :columns="columns"
      :loading="status === 'pending'"
      class="rounded-lg border border-default"
    >
      <template #name-cell="{ row }">
        <ULink :to="teamPath(team, row.original.userId)" class="font-medium text-highlighted hover:underline">
          {{ fullName(row.original) }}
        </ULink>
      </template>
      <template #phone-cell="{ row }">
        <div v-if="row.original.phone" class="flex items-center gap-1">
          <span>{{ row.original.phone }}</span>
          <UButton
            v-if="whatsappLink(row.original.phone)"
            v-bind="whatsappLink(row.original.phone)"
            size="xs"
            color="neutral"
            variant="ghost"
          />
        </div>
      </template>
      <template #status-cell="{ row }">
        <IcStatusBadge kind="staffStatus" :value="row.original.status" />
      </template>
      <template #empty>
        <p class="py-6 text-center text-muted">Nessuna persona con questi filtri.</p>
      </template>
    </UTable>
  </IcPage>
</template>
