<script setup lang="ts">
import type { LodgingPhoto } from '#shared/types/lodgings'

// A photo of a lodging over the whole window (DESIGN.md: a detail opens as a screen, never as a popup), with the
// buttons or the arrow keys to the ones before and after it. `name` is the lodging's, for the title and for the
// text of a photo without a caption.
const open = defineModel<boolean>('open', { default: false })
const index = defineModel<number>('index', { default: 0 })
const props = defineProps<{ photos: LodgingPhoto[]; name: string }>()

const photo = computed(() => props.photos[index.value])
function go(step: number) {
  const next = index.value + step
  if (next >= 0 && next < props.photos.length) index.value = next
}
useEventListener('keydown', (event: KeyboardEvent) => {
  if (!open.value || event.altKey || event.ctrlKey || event.metaKey) return
  if (event.key === 'ArrowLeft') go(-1)
  else if (event.key === 'ArrowRight') go(1)
})
</script>

<template>
  <IcScreen v-model:open="open" :title="name">
    <template #body>
      <figure v-if="photo">
        <img
          :src="`/api/files/${photo.fileId}`"
          :alt="photoAlt(photo, index, name)"
          class="mx-auto max-h-[65vh] w-auto max-w-full rounded-lg object-contain"
        />
        <figcaption class="mt-3 text-center">
          <!-- Already the text of the image: read once. -->
          <span v-if="photo.caption" class="block text-highlighted" aria-hidden="true">{{ photo.caption }}</span>
          <span class="text-sm text-muted" aria-live="polite">Foto {{ index + 1 }} di {{ photos.length }}</span>
        </figcaption>
      </figure>
      <div v-if="photos.length > 1" class="mt-6 flex flex-wrap justify-center gap-3">
        <UButton
          icon="i-lucide-arrow-left"
          label="Foto precedente"
          color="neutral"
          variant="outline"
          class="pointer-coarse:min-h-11"
          :disabled="index === 0"
          @click="go(-1)"
        />
        <UButton
          trailing-icon="i-lucide-arrow-right"
          label="Foto successiva"
          color="neutral"
          variant="outline"
          class="pointer-coarse:min-h-11"
          :disabled="index === photos.length - 1"
          @click="go(1)"
        />
      </div>
    </template>
  </IcScreen>
</template>
