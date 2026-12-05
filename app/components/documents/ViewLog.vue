<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { DocumentDetail, ResourcePerson, ResourceViewer, ResourceViews } from '#shared/types/documents'
import { enumLabel } from '#shared/utils/constants'
import { formatDateTime, formatNumber, plural } from '#shared/utils/format'
import { askOf } from '#shared/utils/resources'
import { teamPath } from '#shared/utils/routes'

// The log of a resource (docs/spec.md 3.6): who opened it and when, person by person or one opening after the other,
// and who of the people it is for has not yet. Desktop: a table; phones: a list. The page loads it, since its summary
// shows the openings of a resource to consult too: one request for both. Of a resource to consult it is the list of
// people of the page, so it is open; of one to sign or read, and of a document of the gestionale, the requests are,
// so it opens with «Mostra chi l’ha aperta». The bar is the page's: here the count is words.
const props = defineProps<{ document: DocumentDetail; views: ResourceViews | undefined; error: unknown }>()
defineEmits<{ retry: [] }>()

const collapsible = computed(() => askOf(props.document) !== 'consult')
const expanded = ref(false)
const logId = useId()
/** Of one archived nobody is counted any more, but who opened it before is in the log. */
const seen = computed(() => {
  const views = props.views
  if (views?.audience) return `Vista da ${views.seen} su ${views.audience}.`
  return views?.viewers.length
    ? `Vista da ${plural(views.viewers.length, 'persona', 'persone')}.`
    : 'Per nessuno, per ora.'
})

const tab = ref('people')
const tabs = computed(() => [
  { value: 'people', label: `Chi l’ha vista (${props.views?.viewers.length ?? 0})`, icon: 'i-lucide-users' },
  { value: 'missing', label: `Chi manca (${props.views?.missing.length ?? 0})`, icon: 'i-lucide-user-x' },
  { value: 'log', label: `Aperture (${formatNumber(props.views?.logged ?? 0)})`, icon: 'i-lucide-history' },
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
const viewers = computed(() => (props.views?.viewers ?? []).filter(viewer => matches(viewer.person)))
const missing = computed(() => (props.views?.missing ?? []).filter(matches))
const people = computed(
  () => new Map((props.views?.viewers ?? []).map(viewer => [viewer.person.userId, viewer.person])),
)
const log = computed(() =>
  (props.views?.log ?? []).flatMap(({ userId, at }) => {
    const person = people.value.get(userId)
    return person && matches(person) ? [{ person, at }] : []
  }),
)
/** A short list needs no search; one already written stays, to be cleared. */
const searchable = computed(
  () => Boolean(search.value) || (props.views?.viewers.length ?? 0) + (props.views?.missing.length ?? 0) > 8,
)
/** Openings beyond the last ones are not listed, nor searched. */
const older = computed(() => (props.views ? props.views.logged - props.views.log.length : 0))

const group = (person: ResourcePerson) =>
  person.family
    ? person.family.name
    : person.team
      ? enumLabel('staffTeam', person.team)
      : enumLabel('userRole', person.role)
const pathOf = (person: ResourcePerson) =>
  person.family ? `/admin/famiglie/${person.family.id}` : person.team ? teamPath(person.team, person.userId) : undefined
const answered = (viewer: ResourceViewer) =>
  `${props.document.requiresSignature ? 'Firmata' : 'Confermata'} il ${formatDateTime(viewer.signedAt)}`
/** Their group, and why who opened it is not counted among the people it is for. */
const standing = (viewer: ResourceViewer) =>
  [group(viewer.person), !viewer.sees ? 'Non è più tra chi la vede' : !viewer.expected ? 'Non attivo' : '']
    .filter(Boolean)
    .join(' · ')

const empty = computed(() =>
  props.document.generated || props.document.archivedAt
    ? {
        title: 'Nessuno l’ha aperta',
        description: props.document.generated
          ? 'Quando chi deve firmare apre il documento, qui trovi chi è stato e quando.'
          : 'La risorsa è archiviata: se la ripristini, qui trovi chi la apre, e quando.',
      }
    : {
        title: 'Per ora non la vede nessuno',
        description: 'Scegli chi la vede o assegnala: qui trovi poi chi l’ha aperta, e quando.',
      },
)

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
    <div v-if="!views && !error" class="space-y-2" aria-busy="true" aria-label="Caricamento del registro">
      <USkeleton v-for="i in 3" :key="i" class="h-12 w-full" />
    </div>
    <UAlert
      v-else-if="error || !views"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Non riesco a caricare le visualizzazioni"
      :description="apiErrorMessage(error)"
      :actions="[{ label: 'Riprova', color: 'error', variant: 'outline', onClick: () => $emit('retry') }]"
    />

    <UEmpty
      v-else-if="!views.audience && !views.viewers.length"
      icon="i-lucide-history"
      :title="empty.title"
      :description="empty.description"
    />

    <template v-else>
      <!-- Of one to consult the count is the measure at the top of the page already. -->
      <div v-if="collapsible" class="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <p class="tabular-nums">{{ seen }}</p>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-history"
          :label="expanded ? 'Nascondi il registro' : 'Mostra chi l’ha aperta'"
          :aria-expanded="expanded"
          :aria-controls="logId"
          class="pointer-coarse:min-h-11"
          @click="expanded = !expanded"
        />
      </div>
      <div :id="logId">
        <template v-if="expanded || !collapsible">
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
                  <p class="text-sm text-muted">{{ standing(row.original) }}</p>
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
                  <p class="text-sm text-muted">{{ standing(viewer) }}</p>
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
              {{
                search
                  ? 'Nessuno corrisponde alla ricerca.'
                  : views.audience
                    ? 'L’hanno vista tutti.'
                    : 'Ora non è rivolta a nessuno: non manca nessuno.'
              }}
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
            <ol v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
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
            <p v-if="older > 0" class="mt-3 text-sm text-muted">
              {{ search ? 'La ricerca guarda le ultime' : 'Le ultime' }} {{ views.log.length }} aperture di
              {{ formatNumber(views.logged) }}. In «Chi l’ha vista» ci sono tutte le persone.
            </p>
          </template>
        </template>
      </div>
    </template>
  </IcSection>
</template>
