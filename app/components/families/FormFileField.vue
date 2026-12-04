<script setup lang="ts">
import type { FileDto } from '#shared/types/api'
import type { FormQuestion } from '#shared/types/forms'
import { MAX_UPLOAD_BYTES } from '#shared/utils/constants'
import { formatBytes } from '#shared/utils/format'
import type { FormFiles } from '~/utils/form-answers'

// The answer to a file question (v-model: the id of the document, '' for none). The file chosen is uploaded at once to
// `files.endpoint` and becomes one of the person's documents; the answer is kept when the form is saved. Then the file
// shows, to open, change or take out. Without an endpoint (the preview of the editor) nothing leaves: the file only
// shows as chosen.
const props = defineProps<{ question: FormQuestion; files?: FormFiles }>()
const answer = defineModel<string>({ default: '' })

const chosen = ref<File | null>(null)
const uploading = ref(false)
/** «Cambia file»: the drop zone again, the file of before still the answer until another one comes. */
const changing = ref(false)
/** The file chosen in the preview of the editor, which nobody uploads. */
const tried = ref<Pick<FileDto, 'originalName' | 'sizeBytes'> | null>(null)
const file = computed(() => (answer.value ? props.files?.known[answer.value] : undefined))
const api = useApi()
// Inside the UFormField of the question: the drop zone is its input (label, help, error), and the form checks the
// answer again once a file is uploaded, changed or taken out, not when it is only chosen.
const { id, ariaAttrs, emitFormChange } = useFormField()
watch(answer, () => emitFormChange())

watch(chosen, async picked => {
  if (!picked) return
  if (picked.size > MAX_UPLOAD_BYTES) {
    notifyError({ data: { message: 'Il file supera 15 MB' } }, 'File non caricato')
    chosen.value = null
    return
  }
  const endpoint = props.files?.endpoint
  if (!endpoint) {
    tried.value = { originalName: picked.name, sizeBytes: picked.size }
    answer.value = crypto.randomUUID()
    done()
    return
  }
  const form = new FormData()
  form.append('file', picked)
  form.append('question', props.question.id)
  for (const [key, value] of Object.entries(props.files?.fields?.() ?? {})) {
    if (value !== null && value !== undefined) form.append(key, value)
  }
  uploading.value = true
  try {
    const uploaded = await api<{ id: string; file: FileDto }>(endpoint, { method: 'POST', body: form })
    props.files!.known[uploaded.id] = uploaded.file
    answer.value = uploaded.id
    done()
    notifySuccess('File caricato', 'Salva per tenerlo come risposta.')
  } catch (error) {
    notifyError(error, 'File non caricato')
    chosen.value = null
  } finally {
    uploading.value = false
  }
})

function done() {
  chosen.value = null
  changing.value = false
}
</script>

<template>
  <div class="space-y-3">
    <!-- On a phone the name has a line of its own, the buttons go under it. -->
    <div
      v-if="answer && !changing"
      class="flex flex-col gap-2 rounded-lg border border-default bg-elevated p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
    >
      <IcFileLink v-if="file" :file="file" class="min-w-0 sm:flex-1" />
      <p v-else-if="tried" class="min-w-0 text-sm sm:flex-1">
        <span class="font-semibold break-words text-highlighted">{{ tried.originalName }}</span>
        <span class="text-muted"> · {{ formatBytes(tried.sizeBytes) }} · nell’anteprima non si carica</span>
      </p>
      <p v-else class="min-w-0 text-sm text-muted sm:flex-1">Il file non c’è più: caricane un altro.</p>
      <div class="flex shrink-0 flex-wrap gap-2">
        <UButton
          label="Cambia file"
          icon="i-lucide-upload"
          color="neutral"
          variant="outline"
          size="sm"
          class="pointer-coarse:min-h-11"
          @click="changing = true"
        />
        <UButton
          label="Togli"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          size="sm"
          class="pointer-coarse:min-h-11"
          @click="answer = ''"
        />
      </div>
    </div>
    <template v-else>
      <IcFilePicker
        :id="id"
        v-model="chosen"
        v-bind="ariaAttrs"
        :accept="files?.accept"
        :description="files?.description"
        :disabled="uploading"
      />
      <p v-if="uploading" class="text-sm text-muted" aria-live="polite">Caricamento del file…</p>
      <UButton
        v-else-if="changing"
        label="Tieni il file di prima"
        color="neutral"
        variant="link"
        size="sm"
        class="px-0 pointer-coarse:min-h-11"
        @click="changing = false"
      />
    </template>
  </div>
</template>
