<script setup lang="ts">
import { MAX_UPLOAD_BYTES } from '#shared/utils/constants'
import { formatBytes } from '#shared/utils/format'

// The drop zone of one file, as v-model (a File or null); sending it is the caller's (IcFileUpload, or a
// form with more fields). On touch screens nothing can be dragged: the label only says to choose it. A file chosen
// takes the place of the zone: its name, its size and whether it is ready, with a preview when it is an image.
const props = withDefaults(
  defineProps<{ accept?: string; description?: string; disabled?: boolean; maxBytes?: number }>(),
  {
    accept: 'application/pdf,image/jpeg,image/png',
    description: 'PDF, JPG o PNG, fino a 15 MB',
    maxBytes: MAX_UPLOAD_BYTES,
  },
)
const file = defineModel<File | null>({ default: null })
const touch = useMediaQuery('(pointer: coarse)')

const zone = useTemplateRef('zone')
const removeButton = useTemplateRef('removeButton')
const preview = ref<string | null>(null)
watch(
  file,
  (chosen, _, onCleanup) => {
    preview.value = null
    if (!chosen?.type.startsWith('image/')) return
    const url = URL.createObjectURL(chosen)
    preview.value = url
    onCleanup(() => URL.revokeObjectURL(url))
  },
  { immediate: true },
)
const tooBig = computed(() => Boolean(file.value && file.value.size > props.maxBytes))
const status = computed(() => (tooBig.value ? `Supera i ${formatBytes(props.maxBytes)}` : 'File pronto'))

// The zone gives way to the file: whoever chose it from the zone goes on from the file, not from nowhere.
watch(file, async (chosen, before) => {
  if (!chosen || before || !zone.value?.dropzoneRef?.contains(document.activeElement)) return
  await nextTick()
  removeButton.value?.$el.focus()
})

async function remove(removeFile: () => void) {
  removeFile()
  await nextTick()
  zone.value?.dropzoneRef?.focus()
}
</script>

<template>
  <div>
    <UFileUpload
      ref="zone"
      v-model="file"
      :accept="accept"
      :label="touch ? 'Scegli il file dal dispositivo' : 'Trascina qui il file o sceglilo dal dispositivo'"
      :description="description"
      :disabled="disabled"
      icon="i-lucide-upload"
      class="w-full"
      :ui="{ base: file ? 'hidden' : 'min-h-36' }"
    >
      <template #files="{ removeFile }">
        <div v-if="file" class="flex items-center gap-3 rounded-lg border border-default bg-elevated p-3">
          <img v-if="preview" :src="preview" alt="" class="size-14 shrink-0 rounded-md object-cover" />
          <span v-else class="grid size-14 shrink-0 place-items-center rounded-md bg-muted" aria-hidden="true">
            <UIcon
              :name="file.type === 'application/pdf' ? 'i-lucide-file-text' : 'i-lucide-file'"
              class="size-7 text-muted"
            />
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate font-semibold text-highlighted">{{ file.name }}</p>
            <p class="flex flex-wrap items-center gap-x-2 text-sm">
              <span class="text-muted tabular-nums">{{ formatBytes(file.size) }}</span>
              <span class="flex items-center gap-1 font-semibold" :class="tooBig ? 'text-error' : 'text-success'">
                <UIcon
                  :name="tooBig ? 'i-lucide-circle-alert' : 'i-lucide-circle-check'"
                  class="size-4 shrink-0"
                  aria-hidden="true"
                />
                {{ status }}
              </span>
            </p>
          </div>
          <UButton
            ref="removeButton"
            icon="i-lucide-x"
            label="Togli"
            color="neutral"
            variant="ghost"
            :disabled="disabled"
            :aria-label="`Togli ${file.name}`"
            class="shrink-0 pointer-coarse:min-h-11"
            @click="remove(removeFile)"
          />
        </div>
      </template>
    </UFileUpload>
    <p class="sr-only" aria-live="polite">{{ file ? `${file.name}: ${status}` : '' }}</p>
  </div>
</template>
