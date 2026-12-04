<script setup lang="ts">
import { z } from 'zod'
import { personalDocumentSchema } from '#shared/schemas/families'
import type { FamilyMemberDto } from '#shared/types/families'
import { MAX_UPLOAD_BYTES } from '#shared/utils/constants'
import { fullName, isEmptyCard } from '#shared/utils/format'

// Upload of a member's identity document, the only document the camp asks a family for (Nicola, 04/12/2026):
// which one, whose, the file (PDF, JPG or PNG up to 15 MB). The server checks type, size and the member again.
const props = defineProps<{
  members: FamilyMemberDto[]
  /** The person already chosen, as the «Carica il documento d'identità» of a member. */
  member?: string
}>()
const emit = defineEmits<{ uploaded: [] }>()

/** The documents accepted: the title says which, the category is always the identity document. */
const KINDS = ['Carta d’identità', 'Patente'] as const
const schema = personalDocumentSchema.omit({ category: true, familyMemberId: true }).extend({
  kind: z.enum(KINDS),
  member: z.string().min(1, 'Scegli la persona'),
  file: z
    .instanceof(File, { error: 'Scegli il file da caricare' })
    .refine(file => file.size <= MAX_UPLOAD_BYTES, { error: 'Il file supera 15 MB' }),
})

const blank = () => ({ kind: KINDS[0], title: '', member: props.member ?? '', file: null })
const state = reactive<{
  kind: (typeof KINDS)[number]
  title: string
  member: string
  file: File | null
}>(blank())

// A card still to fill in has no name to put on a document.
const memberItems = computed(() =>
  props.members.filter(member => !isEmptyCard(member)).map(member => ({ value: member.id, label: fullName(member) })),
)

// A title written for you from the document and the person, until you write your own.
let suggested = ''
watch(
  () => [state.kind, state.member] as const,
  ([kind, memberId]) => {
    if (state.title && state.title !== suggested) return
    const member = props.members.find(m => m.id === memberId)
    suggested = `${kind}${member ? ` di ${member.firstName}` : ''}`
    state.title = suggested
  },
  { immediate: true },
)
useScreen()?.fills(() => state)

const api = useApi()
const uploading = ref(false)

async function upload() {
  if (!state.file) return
  const form = new FormData()
  form.append('file', state.file)
  form.append('category', 'id_document')
  form.append('title', state.title)
  form.append('familyMemberId', state.member)
  uploading.value = true
  try {
    await api('/api/family/documents', { method: 'POST', body: form })
    notifySuccess('Documento caricato', state.title)
    suggested = ''
    Object.assign(state, blank())
    emit('uploaded')
  } catch (error) {
    notifyError(error, 'Caricamento non riuscito')
  } finally {
    uploading.value = false
  }
}
</script>

<template>
  <UForm :schema="schema" :state="state" class="space-y-5" @submit="upload">
    <div class="grid gap-5 sm:grid-cols-2">
      <UFormField label="Documento" name="kind" required>
        <USelect v-model="state.kind" :items="[...KINDS]" class="w-full" />
      </UFormField>
      <UFormField label="Di chi è" name="member" required>
        <USelect
          v-model="state.member"
          :items="memberItems"
          value-key="value"
          placeholder="Scegli la persona"
          class="w-full"
        />
      </UFormField>
    </div>
    <UFormField
      label="Titolo"
      name="title"
      required
      help="Per riconoscerlo nell’elenco, per esempio «Carta d’identità di Anna»."
    >
      <UInput v-model="state.title" class="w-full" />
    </UFormField>
    <UFormField label="File" name="file" required>
      <IcFilePicker v-model="state.file" :disabled="uploading" />
    </UFormField>
    <div class="flex justify-end">
      <UButton
        type="submit"
        icon="i-lucide-upload"
        label="Carica il documento"
        class="pointer-coarse:min-h-11"
        :loading="uploading"
      />
    </div>
  </UForm>
</template>
