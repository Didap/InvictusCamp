<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { DocumentListItem, DocumentOwner } from '#shared/types/documents'
import { enumLabel, type SignatureStatus } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { formatDay, plural } from '#shared/utils/format'

// The documents the gestionale prepares for one person (docs/spec.md 3.6): a family's release when it completes its
// data, the personal sheet of staff and v-team when the person completes theirs. A tab each; who still has to sign
// comes first, so no filter is needed. Nothing to add by hand, so no primary action. Those replaced or archived are a
// view of their own (?vista=archiviati).
const { data, error, refresh } = await useApiFetch<DocumentListItem[]>('/api/admin/documents', {
  key: 'admin-documents',
})
const route = useRoute()
const router = useRouter()

const kind = computed({
  get: (): DocumentOwner => (route.query.tipo === 'schede' ? 'staff' : 'family'),
  set: (value: DocumentOwner) =>
    router.replace({ query: { ...route.query, tipo: value === 'staff' ? 'schede' : undefined } }),
})
const archivedView = computed(() => route.query.vista === 'archiviati')
// In the address, as in «Risorse»: going back from a document finds the same list.
const search = ref(typeof route.query.q === 'string' ? route.query.q : '')
watchDebounced(search, value => router.replace({ query: { ...route.query, q: value.trim() || undefined } }), {
  debounce: 300,
})

const personal = computed(() => (data.value ?? []).filter(d => d.owner))
const inView = computed(() => personal.value.filter(d => Boolean(d.archivedAt) === archivedView.value))
const ofKind = (owner: DocumentOwner) => inView.value.filter(d => d.owner === owner)
const tabItems = computed(() => [
  { value: 'family', label: `Liberatorie (${ofKind('family').length})` },
  { value: 'staff', label: `Schede personali (${ofKind('staff').length})` },
])
const shown = computed(() => ofKind(kind.value))
const archivedCount = computed(() => personal.value.filter(d => d.archivedAt && d.owner === kind.value).length)

/** Its one request: still to sign, signed, never asked; one archived with nothing left was cancelled with it. */
type Standing = SignatureStatus | 'unasked'
function standingOf({ progress, archivedAt }: DocumentListItem): Standing {
  if (!progress.assigned) return archivedAt ? 'cancelled' : 'unasked'
  return progress.signed < progress.assigned ? 'pending' : 'signed'
}
const ORDER: Record<Standing, number> = { pending: 0, unasked: 1, signed: 2, cancelled: 3 }
/** Who has to sign first, then by title, that is by name. */
const rows = computed(() => {
  const q = search.value.trim().toLocaleLowerCase('it')
  return shown.value
    .filter(doc => !q || doc.title.toLocaleLowerCase('it').includes(q))
    .map(doc => ({ doc, standing: standingOf(doc) }))
    .sort((a, b) => ORDER[a.standing] - ORDER[b.standing] || a.doc.title.localeCompare(b.doc.title, 'it'))
})
type Row = (typeof rows.value)[number]

/** «22 da firmare, 18 firmate.» */
const tally = computed(() => {
  const toSign = shown.value.reduce((sum, d) => sum + d.progress.assigned - d.progress.signed, 0)
  const signed = shown.value.reduce((sum, d) => sum + d.progress.signed, 0)
  const parts = [toSign ? `${toSign} da firmare` : '', signed ? plural(signed, 'firmata', 'firmate') : '']
  return parts.some(Boolean) ? `${parts.filter(Boolean).join(', ')}.` : ''
})

/** The team of a sheet in force, from who it is asked to: of an archived one the request may be cancelled. */
const teamOf = (d: DocumentListItem) => {
  const team = d.owner === 'staff' && !d.archivedAt && d.audiences.find(audience => audience !== 'family')
  return team ? enumLabel('documentAudience', team) : ''
}
const preparedOn = (d: DocumentListItem) => formatDay(todayIso(new Date(d.createdAt)))

const empty = computed(() => {
  const releases = kind.value === 'family'
  if (archivedView.value) {
    return {
      title: releases ? 'Nessuna liberatoria archiviata' : 'Nessuna scheda personale archiviata',
      description: 'Qui arrivano quelle sostituite da una versione nuova, o archiviate a mano.',
    }
  }
  return releases
    ? {
        title: 'Nessuna liberatoria, per ora',
        description: 'Il gestionale la prepara quando una famiglia completa i suoi dati.',
      }
    : {
        title: 'Nessuna scheda personale, per ora',
        description: 'Il gestionale la prepara quando una persona di staff o v-team completa la sua scheda.',
      }
})

const columns: TableColumn<Row>[] = [
  { id: 'title', header: 'Documento' },
  { id: 'status', header: 'Stato', meta: { class: { th: 'w-48', td: 'w-48' } } },
  { id: 'createdAt', header: 'Preparato il', meta: { class: { th: 'w-36', td: 'w-36 whitespace-nowrap' } } },
]
</script>

<template>
  <IcPage
    title="Liberatorie e schede personali"
    description="Il gestionale le prepara da sé: la liberatoria quando una famiglia completa i suoi dati, la scheda personale quando una persona di staff o v-team completa la sua. Le trovi anche nella pagina della famiglia o della persona."
    back="/admin/risorse"
    width="wide"
  >
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Non riesco a caricare liberatorie e schede"
      :description="apiErrorMessage(error)"
      :actions="[{ label: 'Riprova', color: 'error', variant: 'outline', onClick: () => refresh() }]"
    />

    <template v-else>
      <div v-if="archivedView" class="mb-5">
        <ULink
          :to="{ query: { ...route.query, vista: undefined } }"
          class="inline-flex min-h-11 items-center gap-1.5 font-semibold text-primary hover:underline sm:min-h-0"
        >
          <UIcon name="i-lucide-arrow-left" class="size-4 shrink-0" aria-hidden="true" />
          Torna a quelle in vigore
        </ULink>
        <p class="mt-1 max-w-prose text-sm text-muted">
          Non più in vigore: sostituite da una versione nuova quando i dati sono cambiati, o archiviate a mano. Restano
          qui con le loro firme.
        </p>
      </div>

      <UTabs v-model="kind" :items="tabItems" :content="false" variant="link" class="mb-5" />

      <UEmpty v-if="!shown.length" icon="i-lucide-file-user" :title="empty.title" :description="empty.description" />

      <template v-else>
        <div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p v-if="!archivedView && tally" class="text-sm text-muted tabular-nums">{{ tally }}</p>
          <UInput
            v-model="search"
            icon="i-lucide-search"
            placeholder="Cerca per nome"
            aria-label="Cerca per nome"
            class="w-full sm:ml-auto sm:w-72"
          />
        </div>

        <p v-if="!rows.length" class="text-muted">Nessuno corrisponde alla ricerca.</p>
        <template v-else>
          <UTable
            :data="rows"
            :columns="columns"
            class="hidden rounded-lg border border-default bg-elevated md:block"
            :ui="{ th: 'text-sm font-semibold text-muted', td: 'align-top text-default whitespace-normal' }"
          >
            <template #title-cell="{ row }">
              <ULink :to="`/admin/risorse/${row.original.doc.id}`" class="font-semibold text-primary hover:underline">
                {{ row.original.doc.title }}
              </ULink>
              <p v-if="teamOf(row.original.doc)" class="text-sm text-muted">{{ teamOf(row.original.doc) }}</p>
            </template>
            <template #status-cell="{ row }">
              <UBadge
                v-if="row.original.standing === 'unasked'"
                color="neutral"
                variant="subtle"
                size="lg"
                label="Non ancora chiesta"
              />
              <DocumentsSignatureStatusBadge v-else :status="row.original.standing" requires-signature resource />
            </template>
            <template #createdAt-cell="{ row }">
              <span class="tabular-nums">{{ preparedOn(row.original.doc) }}</span>
            </template>
          </UTable>

          <ul class="divide-y divide-default rounded-lg border border-default bg-elevated md:hidden">
            <li v-for="{ doc, standing } in rows" :key="doc.id">
              <NuxtLink
                :to="`/admin/risorse/${doc.id}`"
                class="flex items-start gap-3 p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <div class="min-w-0 flex-1 space-y-2">
                  <p class="font-semibold break-words text-primary">{{ doc.title }}</p>
                  <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <UBadge
                      v-if="standing === 'unasked'"
                      color="neutral"
                      variant="subtle"
                      size="lg"
                      label="Non ancora chiesta"
                    />
                    <DocumentsSignatureStatusBadge v-else :status="standing" requires-signature resource />
                    <span class="text-sm text-muted">
                      <template v-if="teamOf(doc)">{{ teamOf(doc) }} · </template>Preparato il {{ preparedOn(doc) }}
                    </span>
                  </div>
                </div>
                <UIcon name="i-lucide-chevron-right" class="mt-1 size-5 shrink-0 text-dimmed" aria-hidden="true" />
              </NuxtLink>
            </li>
          </ul>
        </template>
      </template>

      <UButton
        v-if="!archivedView && archivedCount"
        :to="{ query: { ...route.query, vista: 'archiviati' } }"
        color="neutral"
        variant="link"
        icon="i-lucide-archive"
        :label="`Archiviate (${archivedCount})`"
        class="mt-4 px-0 pointer-coarse:min-h-11"
      />
    </template>
  </IcPage>
</template>
