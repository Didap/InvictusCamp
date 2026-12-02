<script setup lang="ts">
import { RELEASE_FIELDS, RELEASE_FIELDS_HELP, releaseFieldIssue } from '#shared/content/release'
import { releasePreviewSchema, type ReleaseTextSaveInput } from '#shared/schemas/releases'
import type { ReleaseRenewResult, ReleaseTextDto } from '#shared/types/families'
import type { ReleaseKind } from '#shared/utils/constants'
import { plural } from '#shared/utils/format'
import { cleanRichText } from '#shared/utils/rich-text'

// The editor of the release of one kind (docs/spec.md 3.8): the formatted text with its fields, the PDF of the text
// as it is filled for an example person, and the releases in force written with another text, which can be made
// again and signed. Salva sends the text with the revision it was loaded at: if someone saved in between, the
// server refuses (409).
const props = defineProps<{ kind: ReleaseKind }>()

const api = useApi()
const confirm = useConfirm()
const toast = useToast()

const { data: release, error } = await useApiFetch<ReleaseTextDto>('/api/admin/release-text', {
  query: { kind: props.kind },
  key: `release-text-${props.kind}`,
})

const body = ref(release.value?.body ?? '')
const reset = () => (body.value = release.value?.body ?? '')
// A new saved text replaces the draft only where nothing was typed since the last one: what was written
// while a save was on its way stays.
watch(
  () => release.value?.body,
  (saved, before) => {
    if (saved !== undefined && cleanRichText(body.value) === before) body.value = saved
  },
)
const dirty = computed(() => !!release.value && cleanRichText(body.value) !== release.value.body)
const fieldIssue = computed(() => releaseFieldIssue(body.value, props.kind) ?? undefined)
const outdatedSummary = computed(() => {
  if (!release.value) return ''
  const { inForce, outdated, outdatedSigned } = release.value
  const signed = outdatedSigned ? ` (${plural(outdatedSigned, 'già firmata', 'già firmate')})` : ''
  return `${outdated} di ${plural(inForce, 'liberatoria', 'liberatorie')} in vigore ${outdated === 1 ? 'ha' : 'hanno'} un testo di prima${signed}. Si rifanno con questo testo quando cambiano i dati della persona, oppure subito con il pulsante.`
})

/** The first problem of the text, as the server would say it. */
function textIssue(input: { kind: ReleaseKind; body: string }): string | null {
  const check = releasePreviewSchema.safeParse(input)
  return check.success ? null : check.error.issues[0]!.message
}

const saving = ref(false)
async function onSave() {
  if (!release.value) return
  const input: ReleaseTextSaveInput = { kind: props.kind, revision: release.value.revision, body: body.value }
  const issue = textIssue(input)
  if (issue) {
    toast.add({ title: 'Testo non salvato', description: issue, color: 'error', icon: 'i-lucide-circle-alert' })
    return
  }
  saving.value = true
  try {
    release.value = await api<ReleaseTextDto>('/api/admin/release-text', { method: 'PUT', body: input })
    notifySuccess(
      'Testo salvato',
      'Le nuove liberatorie usano già questo testo.' +
        (release.value.outdated ? ' Sotto trovi quelle con il testo di prima.' : ''),
    )
  } catch (error) {
    notifyError(error, 'Testo non salvato')
  } finally {
    saving.value = false
  }
}

// The preview: the PDF of the text in the editor, saved or not, filled with an example person.
const previewUrl = ref('')
const previewing = ref(false)
const revokePreview = () => previewUrl.value && URL.revokeObjectURL(previewUrl.value)
onBeforeUnmount(revokePreview)
async function preview() {
  const issue = textIssue({ kind: props.kind, body: body.value })
  if (issue) {
    toast.add({ title: 'Anteprima non pronta', description: issue, color: 'error', icon: 'i-lucide-circle-alert' })
    return
  }
  previewing.value = true
  try {
    const pdf = await api<Blob>('/api/admin/release-text/preview', {
      method: 'POST',
      body: { kind: props.kind, body: body.value },
      responseType: 'blob',
    })
    revokePreview()
    previewUrl.value = URL.createObjectURL(pdf)
  } catch (error) {
    // Asked as a file, the answer of a refusal comes as one too: its message is in it.
    const refused = error as { data?: unknown }
    if (refused.data instanceof Blob)
      refused.data = await refused.data
        .text()
        .then(text => JSON.parse(text))
        .catch(() => null)
    notifyError(error, 'Anteprima non pronta')
  } finally {
    previewing.value = false
  }
}

const renewing = ref(false)
async function renew() {
  if (!release.value) return
  const { outdated, outdatedSigned, revision } = release.value
  const signed = outdatedSigned ? `, anche ${plural(outdatedSigned, 'quella già firmata', 'quelle già firmate')}` : ''
  const ok = await confirm({
    title: 'Chiedere di nuovo la firma?',
    description: `${plural(outdated, 'liberatoria viene rifatta', 'liberatorie vengono rifatte')} con questo testo e chi firma riceve un’email per ciascuna: partono ${outdated} email. Le liberatorie di prima vengono archiviate${signed}.`,
    confirmLabel: 'Chiedi la firma',
    cancelLabel: 'Annulla',
  })
  if (!ok) return
  renewing.value = true
  try {
    const result = await api<ReleaseRenewResult>('/api/admin/release-text/renew', {
      method: 'POST',
      body: { kind: props.kind, revision },
    })
    release.value = result.release
    notifySuccess(
      'Firma richiesta',
      `${plural(result.renewed, 'liberatoria rifatta', 'liberatorie rifatte')} con questo testo.`,
    )
  } catch (error) {
    notifyError(error, 'Firma non richiesta')
  } finally {
    renewing.value = false
  }
}

useLeaveGuard(dirty, 'al testo della liberatoria')
</script>

<template>
  <UAlert
    v-if="error"
    color="error"
    variant="subtle"
    icon="i-lucide-circle-alert"
    title="Liberatoria non caricata"
    :description="apiErrorMessage(error)"
  />
  <div v-else-if="release">
    <IcSaveBar
      :dirty="dirty"
      :saving="saving"
      :updated-at="release.updatedAt"
      :updated-by-name="release.updatedByName"
      never-saved="Il testo della Fondazione, mai modificato"
      discard-description="Il testo torna com’era all’ultimo salvataggio."
      @save="onSave"
      @discard="reset"
    />

    <IcSection
      title="Testo"
      description="Chi firma lo trova in Documenti quando la famiglia ha confermato i suoi dati e le schede sono complete. Non riporta dati sulla salute."
    >
      <UFormField label="Testo della liberatoria" name="body" :help="RELEASE_FIELDS_HELP" :error="fieldIssue" required>
        <LazyIcRichEditor v-model="body" label="Testo della liberatoria" :fields="RELEASE_FIELDS" />
      </UFormField>
    </IcSection>

    <IcSection
      title="Anteprima"
      description="Il PDF con il testo qui sopra, anche non salvato, compilato con una persona di esempio."
    >
      <UButton
        icon="i-lucide-file-text"
        color="neutral"
        variant="outline"
        :loading="previewing"
        :label="previewUrl ? 'Aggiorna l’anteprima' : 'Prepara l’anteprima'"
        @click="preview"
      />
      <IcPdfViewer v-if="previewUrl" :src="previewUrl" title="Anteprima della liberatoria" class="mt-4" />
    </IcSection>

    <IcSection title="Liberatorie in vigore">
      <p v-if="!release.inForce" class="text-sm text-muted">
        Nessuna liberatoria di questo tipo: il gestionale la prepara quando la famiglia completa dati e schede.
      </p>
      <p v-else-if="!release.outdated" class="text-sm">
        {{ plural(release.inForce, 'liberatoria in vigore', 'liberatorie in vigore') }}, tutte con questo testo.
      </p>
      <template v-else>
        <p class="text-sm">{{ outdatedSummary }}</p>
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <UButton
            icon="i-lucide-pen-line"
            color="neutral"
            variant="outline"
            :loading="renewing"
            :disabled="dirty"
            @click="renew"
          >
            Chiedi la firma sul nuovo testo
          </UButton>
          <span v-if="dirty" class="text-sm text-muted">Prima salva il testo.</span>
        </div>
      </template>
    </IcSection>
  </div>
</template>
