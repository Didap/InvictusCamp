<script setup lang="ts">
import { LODGING_PHOTOS_MAX } from '#shared/schemas/lodgings'
import type { Lodging, LodgingPhoto } from '#shared/types/lodgings'
import { MAX_UPLOAD_BYTES } from '#shared/utils/constants'
import { formatBytes, plural } from '#shared/utils/format'
import { lodgingName } from '#shared/utils/lodgings'

// The photos of a lodging (docs/spec.md 3.11): the families placed in it see them, in this order, once the layout
// of their session is shown to them. Every change is saved at once, a caption when its field is left; leaving asks
// first only when photos were chosen and not uploaded.
const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ lodging: Pick<Lodging, 'id' | 'name' | 'location'> | null }>()
/** Photos were added or removed: the page counts them again. */
const emit = defineEmits<{ changed: [] }>()

const api = useApi()
const confirm = useConfirm()
const touch = useMediaQuery('(pointer: coarse)')
const ids = useId()
const name = computed(() => (props.lodging ? lodgingName(props.lodging) : ''))
const base = computed(() => `/api/admin/lodgings/${props.lodging?.id}/photos`)

const photos = ref<LodgingPhoto[]>([])
/** The captions being written, by photo: reset from the server after every change. */
const captions = ref<Record<string, string>>({})
function fill(list: LodgingPhoto[]) {
  photos.value = list
  captions.value = Object.fromEntries(list.map(photo => [photo.id, photo.caption ?? '']))
}
/** Whether the screen still shows the photos at `url`: meanwhile it can close, or open on another lodging. */
const showing = (url: string) => open.value && base.value === url
/** The photos after a change, if the screen still shows their lodging; the page hears of more or fewer photos. */
function show(url: string, list: LodgingPhoto[]) {
  if (!showing(url)) return emit('changed')
  const before = photos.value.length
  fill(list)
  if (list.length !== before) emit('changed')
}

const status = ref<'idle' | 'pending' | 'error'>('idle')
async function load() {
  const url: string = base.value
  status.value = 'pending'
  fill([])
  try {
    const list = await api<LodgingPhoto[]>(url)
    if (!showing(url)) return
    fill(list)
    status.value = 'idle'
  } catch {
    if (showing(url)) status.value = 'error'
  }
}

/** Chosen, not uploaded yet. */
const picked = ref<File[]>([])
watch(open, value => {
  if (!value) return
  picked.value = []
  announcement.value = ''
  load()
})

const busy = ref(false)
/** Read by screen readers after a move. */
const announcement = ref('')
/** Runs a change and shows the photos as they are now; false when it failed (the error is shown). */
async function run(action: () => Promise<LodgingPhoto[]>, failure: string, success?: string): Promise<boolean> {
  const url = base.value
  busy.value = true
  try {
    show(url, await action())
    if (success) notifySuccess(success)
    return true
  } catch (error) {
    notifyError(error, failure)
    return false
  } finally {
    busy.value = false
  }
}

const room = computed(() => LODGING_PHOTOS_MAX - photos.value.length)
const progress = ref('')
/** Uploads the chosen photos one after the other, made smaller first; the ones that fail stay chosen. */
async function upload() {
  const queue = [...picked.value]
  if (queue.length > room.value) {
    notifyInfo(
      'Troppe foto',
      `Ne puoi aggiungere ancora ${room.value}, fino a ${LODGING_PHOTOS_MAX} per alloggio: togli le altre dalla scelta.`,
    )
    return
  }
  const url: string = base.value
  busy.value = true
  const failed: File[] = []
  let added = 0
  try {
    for (const [index, file] of queue.entries()) {
      // Left, or moved to another lodging: the photos still to upload stay where they are.
      if (!showing(url)) break
      progress.value = `Carico la foto ${index + 1} di ${queue.length}…`
      const photo = await shrinkPhoto(file)
      if (photo.size > MAX_UPLOAD_BYTES) {
        notifyError({ data: { message: `Supera ${formatBytes(MAX_UPLOAD_BYTES)}` } }, `«${file.name}» non caricata`)
        failed.push(file)
        continue
      }
      const form = new FormData()
      form.append('file', photo)
      try {
        show(url, await api<LodgingPhoto[]>(url, { method: 'POST', body: form }))
        added++
      } catch (error) {
        notifyError(error, `«${file.name}» non caricata`)
        failed.push(file)
      }
    }
  } finally {
    busy.value = false
    progress.value = ''
    picked.value = failed
  }
  if (added) notifySuccess(added === 1 ? 'Foto caricata' : `${added} foto caricate`)
}

/** Moves a photo one place before or after; the focus stays on the same button of the same photo. */
async function move(index: number, step: -1 | 1) {
  const order = photos.value.map(photo => photo.id)
  const [id] = order.splice(index, 1)
  order.splice(index + step, 0, id!)
  const url: string = base.value
  if (!(await run(() => api<LodgingPhoto[]>(url, { method: 'PUT', body: { order } }), 'Ordine non salvato'))) return
  const place = order.indexOf(id!) + 1
  announcement.value = `Foto spostata: ora è la ${place} di ${order.length}`
  await nextTick()
  const button = document.getElementById(`${ids}-${id}-${step < 0 ? 'before' : 'after'}`) as HTMLButtonElement | null
  const other = document.getElementById(`${ids}-${id}-${step < 0 ? 'after' : 'before'}`)
  ;(button && !button.disabled ? button : other)?.focus()
}

function saveCaption(photo: LodgingPhoto) {
  const caption = (captions.value[photo.id] ?? '').trim()
  if (caption === (photo.caption ?? '')) return
  const url: string = `${base.value}/${photo.id}`
  return run(
    () => api<LodgingPhoto[]>(url, { method: 'PUT', body: { caption } }),
    'Didascalia non salvata',
    'Didascalia salvata',
  )
}

async function remove(photo: LodgingPhoto, index: number) {
  const ok = await confirm({
    title: `Togli la foto ${index + 1}?`,
    description: 'Le famiglie non la vedono più e il file viene eliminato. Non parte nessuna email.',
    confirmLabel: 'Togli la foto',
    danger: true,
  })
  if (!ok) return
  const url: string = `${base.value}/${photo.id}`
  await run(() => api<LodgingPhoto[]>(url, { method: 'DELETE' }), 'Foto non tolta', 'Foto tolta')
}

const viewerOpen = ref(false)
const viewerIndex = ref(0)
function view(index: number) {
  viewerIndex.value = index
  viewerOpen.value = true
}
</script>

<template>
  <IcScreen
    v-model:open="open"
    :values="picked"
    :title="`Foto di «${name}»`"
    description="Le vede la famiglia a cui assegni l’alloggio, in quest’ordine, quando nella scheda Alloggi della sessione accendi «Mostra l’alloggio alle famiglie». Ogni modifica si salva subito, una didascalia quando esci dal campo."
  >
    <template #body>
      <div v-if="status === 'pending' && !photos.length" class="grid grid-cols-2 gap-4 sm:grid-cols-3" aria-busy="true">
        <USkeleton v-for="n in 3" :key="n" class="aspect-[4/3] w-full" />
      </div>

      <UAlert
        v-else-if="status === 'error'"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        title="Non riesco a caricare le foto"
        description="Controlla la connessione e riprova."
        :actions="[{ label: 'Riprova', color: 'error', variant: 'outline', onClick: () => load() }]"
      />

      <UEmpty
        v-else-if="!photos.length"
        icon="i-lucide-image"
        title="Ancora nessuna foto"
        description="Aggiungi le foto delle stanze, del bagno e dell’ingresso: la famiglia che ci dorme le trova nel gestionale e non deve chiederle."
      />

      <ol v-else class="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3">
        <li v-for="(photo, index) in photos" :key="photo.id" class="min-w-0 space-y-2">
          <button
            type="button"
            class="block w-full overflow-hidden rounded-lg border border-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            @click="view(index)"
          >
            <img
              :src="`/api/files/${photo.fileId}`"
              :alt="photoAlt(photo, index, name)"
              loading="lazy"
              class="aspect-[4/3] w-full object-cover"
            />
          </button>
          <UInput
            v-model="captions[photo.id]"
            :aria-label="`Didascalia della foto ${index + 1}`"
            placeholder="Didascalia, facoltativa"
            :maxlength="140"
            :disabled="busy"
            class="w-full"
            @change="saveCaption(photo)"
          />
          <div class="flex items-center gap-1">
            <UButton
              :id="`${ids}-${photo.id}-before`"
              icon="i-lucide-arrow-left"
              :aria-label="`Sposta prima la foto ${index + 1}`"
              color="neutral"
              variant="ghost"
              class="pointer-coarse:min-h-11"
              :disabled="busy || index === 0"
              @click="move(index, -1)"
            />
            <UButton
              :id="`${ids}-${photo.id}-after`"
              icon="i-lucide-arrow-right"
              :aria-label="`Sposta dopo la foto ${index + 1}`"
              color="neutral"
              variant="ghost"
              class="pointer-coarse:min-h-11"
              :disabled="busy || index === photos.length - 1"
              @click="move(index, 1)"
            />
            <UButton
              icon="i-lucide-trash-2"
              :aria-label="`Togli la foto ${index + 1}`"
              color="error"
              variant="ghost"
              class="ms-auto pointer-coarse:min-h-11"
              :disabled="busy"
              @click="remove(photo, index)"
            />
          </div>
        </li>
      </ol>
      <p class="sr-only" aria-live="polite">{{ announcement }}</p>

      <section :aria-labelledby="`${ids}-add`" class="mt-8 space-y-3 border-t border-default pt-6">
        <h3 :id="`${ids}-add`" class="font-semibold text-highlighted">Aggiungi le foto</h3>
        <p class="max-w-prose text-sm text-muted">
          JPG o PNG, anche più di una alla volta, fino a {{ LODGING_PHOTOS_MAX }} per alloggio. Prima di caricarle le
          rimpiccioliamo, così si aprono in fretta anche dal telefono.
        </p>
        <UFileUpload
          v-model="picked"
          multiple
          accept="image/jpeg,image/png"
          layout="grid"
          icon="i-lucide-image-plus"
          :label="touch ? 'Scegli le foto dal dispositivo' : 'Trascina qui le foto o sceglile dal dispositivo'"
          :description="
            room > 0
              ? `Ne puoi aggiungere ancora ${plural(room, 'foto', 'foto')}`
              : 'Hai già tutte le foto che puoi caricare'
          "
          :disabled="busy || room <= 0"
          class="min-h-36 w-full"
        />
        <div class="flex flex-wrap items-center justify-end gap-3">
          <p class="text-sm text-muted empty:hidden" aria-live="polite">{{ progress }}</p>
          <UButton
            icon="i-lucide-upload"
            :label="picked.length > 1 ? `Carica ${picked.length} foto` : 'Carica la foto'"
            :disabled="!picked.length || busy"
            :loading="busy && !!progress"
            class="pointer-coarse:min-h-11"
            @click="upload"
          />
        </div>
      </section>

      <LodgingsPhotoViewer v-model:open="viewerOpen" v-model:index="viewerIndex" :photos="photos" :name="name" />
    </template>
  </IcScreen>
</template>
