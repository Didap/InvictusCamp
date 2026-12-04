<script setup lang="ts">
import type { LodgingListItem } from '#shared/types/lodgings'
import { plural } from '#shared/utils/format'
import { bedsLabel, groupByLocation, lodgingLine, lodgingName } from '#shared/utils/lodgings'

// Alloggi (docs/spec.md 3.11): the bed layout of the camp, entered once and used by every session,
// where the Alloggi tab places each family in a lodging.
const api = useApi()
const confirm = useConfirm()
const { data, status, refresh } = useApiFetch<LodgingListItem[]>('/api/admin/lodgings')

const editing = ref<LodgingListItem | null>(null)
const screenOpen = ref(false)
function edit(lodging: LodgingListItem | null) {
  editing.value = lodging
  screenOpen.value = true
}

const photosOf = ref<LodgingListItem | null>(null)
const photosOpen = ref(false)
function showPhotos(lodging: LodgingListItem) {
  photosOf.value = lodging
  photosOpen.value = true
}

async function remove(lodging: LodgingListItem) {
  const ok = await confirm({
    title: `Elimini «${lodgingName(lodging)}»?`,
    description: [
      lodging.sessions
        ? `È assegnato a una famiglia in ${plural(lodging.sessions, 'sessione', 'sessioni')}: nelle sessioni aperte la famiglia resta senza alloggio; se una è conclusa, non si può eliminare.`
        : 'Non è assegnato a nessuna famiglia.',
      lodging.photos === 1
        ? 'Con l’alloggio va anche la sua foto.'
        : lodging.photos
          ? `Con l’alloggio vanno anche le sue ${lodging.photos} foto.`
          : '',
      'Non parte nessuna email.',
    ]
      .filter(Boolean)
      .join(' '),
    confirmLabel: 'Elimina l’alloggio',
    danger: true,
  })
  if (!ok) return
  try {
    const url: string = `/api/admin/lodgings/${lodging.id}`
    await api(url, { method: 'DELETE' })
    notifySuccess('Alloggio eliminato')
    await refresh()
  } catch (error) {
    notifyError(error)
  }
}

/** «3 foto», or the invitation to add the first ones. */
const photosLabel = (lodging: LodgingListItem) =>
  lodging.photos ? plural(lodging.photos, 'foto', 'foto') : 'Aggiungi le foto'

const totals = computed(() => {
  const list = data.value ?? []
  const beds = list.reduce((sum, lodging) => sum + lodging.beds, 0)
  return `${plural(list.length, 'alloggio', 'alloggi')} · ${bedsLabel(beds)}`
})

const groups = computed(() => groupByLocation(data.value ?? []))
</script>

<template>
  <IcPage
    title="Alloggi"
    description="Lo schema dei posti letto del camp: lo inserisci una volta, con le foto di ogni alloggio, e in ogni sessione, nella scheda Alloggi, assegni un alloggio a ogni famiglia."
    width="wide"
  >
    <template #actions>
      <UButton icon="i-lucide-plus" label="Nuovo alloggio" @click="edit(null)" />
    </template>

    <div v-if="!data && status === 'pending'" class="space-y-2" aria-busy="true">
      <USkeleton v-for="n in 4" :key="n" class="h-16 w-full" />
    </div>

    <UAlert
      v-else-if="!data"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Non riesco a caricare gli alloggi"
      description="Controlla la connessione e riprova."
      :actions="[{ label: 'Riprova', color: 'error', variant: 'outline', onClick: () => refresh() }]"
    />

    <UEmpty
      v-else-if="!data.length"
      icon="i-lucide-bed-double"
      title="Ancora nessun alloggio"
      description="Aggiungi le camere e gli appartamenti di ogni località con i posti letto, i letti, l’accessibilità e le dotazioni (cucina, bagno senza barriere, microonde)."
      :actions="[{ label: 'Nuovo alloggio', icon: 'i-lucide-plus', onClick: () => edit(null) }]"
    />

    <template v-else>
      <p class="mb-6 text-sm text-muted">{{ totals }}</p>
      <section v-for="group in groups" :key="group.location" class="mb-8 last:mb-0" :aria-label="group.label">
        <h2 class="mb-3 text-lg font-bold text-highlighted">{{ group.label }}</h2>
        <ul class="divide-y divide-default rounded-lg border border-default bg-elevated">
          <li
            v-for="lodging in group.items"
            :key="lodging.id"
            class="flex flex-col gap-3 p-4 sm:flex-row sm:items-start"
          >
            <div class="min-w-0 flex-1">
              <p class="font-semibold text-highlighted">{{ lodging.name }}</p>
              <p class="mt-1 text-sm text-default">{{ lodgingLine(lodging) }}</p>
              <p v-if="lodging.description" class="mt-1 text-sm text-muted">{{ lodging.description }}</p>
            </div>
            <div class="flex shrink-0 flex-wrap gap-2">
              <UButton
                label="Modifica"
                :aria-label="`Modifica «${lodgingName(lodging)}»`"
                icon="i-lucide-pencil"
                color="neutral"
                variant="outline"
                @click="edit(lodging)"
              />
              <UButton
                :label="photosLabel(lodging)"
                :aria-label="`${photosLabel(lodging)} di «${lodgingName(lodging)}»`"
                icon="i-lucide-image"
                color="neutral"
                variant="outline"
                @click="showPhotos(lodging)"
              />
              <UButton
                :aria-label="`Elimina «${lodgingName(lodging)}»`"
                icon="i-lucide-trash-2"
                color="error"
                variant="ghost"
                @click="remove(lodging)"
              />
            </div>
          </li>
        </ul>
      </section>
    </template>

    <LodgingsScreen v-model:open="screenOpen" :lodging="editing" @saved="refresh" />
    <LodgingsPhotosScreen v-model:open="photosOpen" :lodging="photosOf" @changed="refresh()" />
  </IcPage>
</template>
