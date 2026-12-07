<script setup lang="ts">
import type { FormError } from '@nuxt/ui'
import { documentFieldsSchema, type DocumentFieldsInput } from '#shared/schemas/documents'
import { zWebAddress } from '#shared/schemas/common'
import type { DocumentDetail, DocumentOptions } from '#shared/types/documents'
import { VISIBILITY_AREA, documentAreasOf } from '#shared/utils/admin-areas'
import {
  MAX_UPLOAD_BYTES,
  type DocumentArea,
  type DocumentFormat,
  type ResourceVisibility,
} from '#shared/utils/constants'
import { fileTooBig, formatDayRange } from '#shared/utils/format'
import { VISIBILITY_TEXT } from '#shared/utils/resources'
import { focusFirstError } from '~/utils/errors'

// Adds a resource, a PDF or a link, with who sees it; or edits the details of `document`, whose format stays and
// whose visibility changes on its page («Cambia», DocumentsVisibilityScreen: it may ask people). v-model:open; emits `saved`
// with the id. `sessionId` preselects the session (the Risorse tab of a session).
const props = defineProps<{ document?: DocumentDetail; sessionId?: string }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [id: string] }>()

const api = useApi()
const { options: enumOptions } = useEnums()
const { data: options } = useApiFetch<DocumentOptions>('/api/admin/documents/options', {
  key: 'document-options',
  lazy: true,
})

/** Who the areas show a resource to, and of which area one only for who it is assigned to is (docs/spec.md 3.18). */
const { areas, has, general } = useAdminAreas()
const areaChoices = computed(() => documentAreasOf(areas.value))
const area = ref<DocumentArea>()
const NO_SESSION = 'none'
/** The value of «Solo a chi la assegno», which the API takes as no visibility. */
const NOBODY = 'nobody'
const state = reactive<DocumentFieldsInput & { url: string }>({
  title: '',
  category: 'regulation',
  description: '',
  requiresSignature: true,
  sessionId: null,
  url: '',
})
const format = ref<DocumentFormat>('pdf')
const isLink = computed(() => format.value === 'link')
const sessionChoice = ref(NO_SESSION)
/** Chosen each time: a contract must not reach every volunteer by a default nobody looked at. */
const visibility = ref<ResourceVisibility | typeof NOBODY>()
const kind = computed({
  get: () => (state.requiresSignature ? 'sign' : 'read'),
  set: (value: string) => {
    state.requiresSignature = value === 'sign'
  },
})
const file = ref<File | null>(null)
const saving = ref(false)

watch(
  open,
  value => {
    if (!value) return
    const d = props.document
    Object.assign(state, {
      title: d?.title ?? '',
      category: d?.category ?? 'regulation',
      description: d?.description ?? '',
      requiresSignature: d?.requiresSignature ?? true,
      url: d?.url ?? '',
    })
    format.value = d?.format ?? 'pdf'
    visibility.value = undefined
    area.value = general.value ? 'general' : undefined
    sessionChoice.value = d ? (d.session?.id ?? NO_SESSION) : (props.sessionId ?? NO_SESSION)
    file.value = null
  },
  { immediate: true },
)

/** The category each format usually has, until another one is chosen. */
const USUAL_CATEGORY = { pdf: 'regulation', link: 'other' } as const
watch(format, (value, before) => {
  if (!props.document && state.category === USUAL_CATEGORY[before]) state.category = USUAL_CATEGORY[value]
})

watch(file, value => {
  if (value && !state.title.trim()) {
    state.title = value.name
      .replace(/\.pdf$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim()
      .slice(0, 200)
  }
})

const formatItems = computed(() =>
  enumOptions('documentFormat').map(({ value, label, description }) => ({ value, label, description })),
)
const visibilityItems = computed(() => [
  ...enumOptions('resourceVisibility')
    .filter(({ value }) => has(VISIBILITY_AREA[value as ResourceVisibility]))
    .map(({ value, label, description }) => ({ value, label, description })),
  {
    value: NOBODY,
    label: 'Solo a chi la assegno',
    description: 'Non sta nelle «Risorse» di nessuno: la riceve chi scegli con «Assegna», per esempio una famiglia.',
  },
])
const categoryItems = computed(() => enumOptions('documentCategory'))
const sessionItems = computed(() => [
  { label: 'Nessuna sessione', value: NO_SESSION },
  ...(options.value?.sessions ?? []).map(s => ({
    label: `${s.title} (${formatDayRange(s.startDate, s.endDate)})`,
    value: s.id,
  })),
])
const kindItems = [
  {
    value: 'sign',
    label: 'Da firmare',
    description: 'Chi la riceve la firma con un codice che arriva via email.',
  },
  { value: 'read', label: 'Da leggere', description: 'Chi la riceve conferma soltanto di averla letta.' },
]
const locked = computed(() => !!props.document?.locked)

/** What the fields shared with the server do not know: the file or the address, and who sees it. */
function validate(): FormError[] {
  const errors: FormError[] = []
  if (isLink.value) {
    const address = zWebAddress.safeParse(state.url)
    if (!address.success) errors.push({ name: 'url', message: address.error.issues[0]!.message })
  } else if (!props.document && !file.value) {
    errors.push({ name: 'file', message: 'Scegli il file PDF da caricare' })
  } else if (file.value && file.value.size > MAX_UPLOAD_BYTES) {
    errors.push({ name: 'file', message: fileTooBig(MAX_UPLOAD_BYTES) })
  }
  if (!props.document && !visibility.value) errors.push({ name: 'visibility', message: 'Scegli chi la vede' })
  if (askArea.value && !area.value) errors.push({ name: 'area', message: 'Scegli di quale area è' })
  return errors
}

/** Only for who it is assigned to, the area is asked when more than one may own it. */
const askArea = computed(() => !props.document && visibility.value === NOBODY && areaChoices.value.length > 1)
const areaItems = computed(() =>
  enumOptions('adminArea')
    .filter(({ value }) => (areaChoices.value as string[]).includes(value))
    .map(({ value, label }) => ({ value, label })),
)

/** What comes next, once it is added. */
function next(): string {
  const verb = isLink.value || !state.requiresSignature ? 'leggerla' : 'firmarla'
  if (visibility.value === NOBODY) return `Ora puoi assegnarla alle persone che devono ${verb}.`
  return `${VISIBILITY_TEXT[visibility.value as ResourceVisibility].added}, da consultare.`
}

async function submit() {
  const fields = {
    title: state.title,
    category: state.category,
    description: state.description,
    requiresSignature: isLink.value ? false : state.requiresSignature,
    sessionId: sessionChoice.value === NO_SESSION ? null : sessionChoice.value,
  }
  saving.value = true
  try {
    if (props.document) {
      // A plain string: the typed $fetch cannot tell this template path from /options (GET only).
      const url: string = `/api/admin/documents/${props.document.id}`
      await api(url, { method: 'PATCH', body: { ...fields, ...(isLink.value ? { url: state.url } : {}) } })
      notifySuccess('Risorsa aggiornata')
      emit('saved', props.document.id)
    } else {
      const seenBy = visibility.value === NOBODY ? null : (visibility.value ?? null)
      const { id } = isLink.value
        ? await api<{ id: string }>('/api/admin/documents/link', {
            method: 'POST',
            body: { ...fields, url: state.url, visibility: seenBy, area: askArea.value ? area.value : null },
          })
        : await api<{ id: string }>('/api/admin/documents', { method: 'POST', body: upload(fields, seenBy) })
      if (isLink.value) notifySuccess('Risorsa aggiunta', next())
      else notifyUploaded(next())
      emit('saved', id)
    }
    open.value = false
  } catch (error) {
    notifyError(error, props.document ? 'Modifica non riuscita' : 'Risorsa non aggiunta')
  } finally {
    saving.value = false
  }
}

function upload(fields: DocumentFieldsInput, seenBy: ResourceVisibility | null): FormData {
  const body = new FormData()
  body.append('file', file.value!)
  body.append('title', fields.title)
  body.append('category', fields.category)
  body.append('description', fields.description ?? '')
  body.append('requiresSignature', String(fields.requiresSignature))
  body.append('sessionId', fields.sessionId ?? '')
  body.append('visibility', seenBy ?? '')
  if (askArea.value && area.value) body.append('area', area.value)
  return body
}
</script>

<template>
  <IcScreen
    v-model:open="open"
    :values="[state, format, sessionChoice, visibility, file]"
    :title="document ? 'Modifica la risorsa' : 'Aggiungi una risorsa'"
    :description="
      document
        ? `Cambia titolo, categoria, descrizione, sessione${isLink ? ' o indirizzo' : ''}.`
        : 'Un PDF o un link per staff, v-team e famiglie.'
    "
  >
    <template #body>
      <UForm
        :schema="documentFieldsSchema"
        :state="state"
        :validate="validate"
        class="space-y-5"
        @submit="submit"
        @error="focusFirstError"
      >
        <template v-if="!document">
          <UFormField label="Formato" name="format" required>
            <URadioGroup
              v-model="format"
              :items="formatItems"
              variant="card"
              class="w-full"
              :ui="{ fieldset: 'grid gap-2 sm:grid-cols-2' }"
            />
          </UFormField>
          <UFormField v-if="!isLink" label="File PDF" name="file" required>
            <IcFilePicker v-model="file" accept="application/pdf" description="Solo PDF, fino a 15 MB" />
          </UFormField>
        </template>
        <UFormField
          v-if="isLink"
          label="Indirizzo"
          name="url"
          :help="
            locked
              ? 'Qualcuno ha già confermato di averlo letto: non si può più cambiare.'
              : 'Una pagina, un video o una cartella online. Si apre in una nuova scheda.'
          "
          required
        >
          <UInput
            v-model="state.url"
            inputmode="url"
            icon="i-lucide-link"
            placeholder="https://"
            autocomplete="off"
            :disabled="locked"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Titolo" name="title" required>
          <UInput v-model="state.title" class="w-full" />
        </UFormField>
        <div class="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <UFormField label="Categoria" name="category" required>
            <USelect v-model="state.category" :items="categoryItems" class="w-full" />
          </UFormField>
          <UFormField label="Sessione" name="sessionId" hint="Facoltativa">
            <USelect v-model="sessionChoice" :items="sessionItems" class="w-full" />
          </UFormField>
        </div>
        <UFormField
          label="Descrizione"
          name="description"
          hint="Facoltativa"
          :help="`La legge chi riceve la risorsa, sopra il ${isLink ? 'link' : 'PDF'}.`"
        >
          <UTextarea v-model="state.description" :rows="3" autoresize class="w-full" />
        </UFormField>
        <UFormField v-if="!document" label="Chi la vede" name="visibility" required>
          <URadioGroup v-model="visibility" :items="visibilityItems" variant="card" class="w-full" />
        </UFormField>
        <UFormField
          v-if="askArea"
          label="Di quale area è"
          name="area"
          help="L’area che la gestisce: la cambia, la assegna, la archivia."
          required
        >
          <URadioGroup v-model="area" :items="areaItems" orientation="horizontal" class="w-full" />
        </UFormField>
        <UFormField
          v-if="!isLink"
          label="Cosa deve fare chi la riceve con «Assegna»"
          name="requiresSignature"
          :help="locked ? 'Qualcuno l’ha già firmata o letta: non si può più cambiare.' : undefined"
          required
        >
          <URadioGroup v-model="kind" :items="kindItems" variant="card" :disabled="locked" class="w-full" />
        </UFormField>
        <div class="flex flex-wrap justify-end gap-2 pt-2">
          <IcScreenCancel />
          <UButton
            type="submit"
            :loading="saving"
            :icon="document ? 'i-lucide-check' : 'i-lucide-plus'"
            :label="document ? 'Salva' : 'Aggiungi la risorsa'"
          />
        </div>
      </UForm>
    </template>
  </IcScreen>
</template>
