<script setup lang="ts">
import type { MyResource } from '#shared/types/documents'
import { formatDateTime } from '#shared/utils/format'
import { answerLabel } from '#shared/utils/resources'

// «Risorse» (spec 3.6) of the signed-in person: what the administration puts there for their team, staff or v-team, or
// for the families. The documents and links to read and accept (confirmed or signed on /firma, as each says; the
// request is made when they open it if they have none yet) and those to consult, always at hand. Opening one is
// recorded: the page says so. Used in their page «Risorse».
const props = defineProps<{ endpoint: '/api/staff/resources' | '/api/family/resources' }>()

const api = useApi()
const { label } = useEnums()
const { data, error, refresh } = await useApiFetch<MyResource[]>(props.endpoint)
const resources = computed(() => data.value ?? [])
/** Each one to accept with what the person sees: when they accepted it, or the button to open it. */
const toAccept = computed(() =>
  resources.value
    .filter(r => r.mode === 'accept')
    .map(r => ({
      ...r,
      done:
        r.request?.status === 'signed'
          ? `${r.requiresSignature ? 'Firmato' : 'Letto e accettato'} il ${formatDateTime(r.request.signedAt)}`
          : null,
      action: answerLabel(r),
    })),
)
const toConsult = computed(() => resources.value.filter(r => r.mode === 'consult'))

const opening = ref<string | null>(null)
async function open(r: MyResource) {
  // Asked already (the usual case): straight to the signing page; otherwise the request is made first.
  if (r.request) return navigateTo(`/firma/${r.request.id}`)
  opening.value = r.id
  try {
    const url: string = `${props.endpoint}/${r.id}`
    const { requestId } = await api<{ requestId: string }>(url, { method: 'POST' })
    await navigateTo(`/firma/${requestId}`)
  } catch (error) {
    notifyError(error)
    // It may be no longer theirs.
    await refresh()
  } finally {
    opening.value = null
  }
}
</script>

<template>
  <UAlert
    v-if="error"
    color="error"
    variant="subtle"
    icon="i-lucide-circle-alert"
    title="Non riesco a caricare le risorse"
    :description="apiErrorMessage(error)"
    :actions="[{ label: 'Riprova', color: 'error', variant: 'outline', onClick: () => refresh() }]"
  />
  <div v-else-if="data">
    <UEmpty
      v-if="!resources.length"
      icon="i-lucide-library"
      title="Ancora nessuna risorsa"
      description="Qui trovi i documenti e i link che ti chiediamo di leggere e accettare, come il regolamento, e quelli da consultare."
      variant="naked"
    />
    <p v-else class="mb-8 flex max-w-prose items-start gap-2 text-sm text-muted">
      <UIcon name="i-lucide-info" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      Quando apri una risorsa lo registriamo: chi organizza il camp vede chi l’ha aperta e quando.
    </p>

    <IcSection
      v-if="toAccept.length"
      title="Da leggere e accettare"
      description="Documenti e link da leggere con attenzione: confermi la lettura, o firmi, quando hai finito."
    >
      <ul class="divide-y divide-default rounded-lg border border-default bg-elevated">
        <li
          v-for="r in toAccept"
          :key="r.id"
          class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3"
        >
          <div class="min-w-0 space-y-1 break-words">
            <p class="font-semibold text-highlighted">{{ r.title }}</p>
            <p class="text-sm text-muted">{{ label('documentCategory', r.category) }}</p>
            <DocumentsResourceSource :id="r.id" :source="r" />
            <p v-if="r.description" class="max-w-prose text-sm whitespace-pre-line">{{ r.description }}</p>
            <p v-if="r.done" class="text-sm text-muted">{{ r.done }}</p>
          </div>
          <UButton
            v-if="!r.done"
            :label="r.action"
            icon="i-lucide-pen-line"
            color="neutral"
            variant="outline"
            :loading="opening === r.id"
            class="pointer-coarse:min-h-11"
            @click="open(r)"
          />
        </li>
      </ul>
    </IcSection>

    <IcSection v-if="toConsult.length" title="Da consultare" description="Documenti e link sempre a disposizione.">
      <ul class="divide-y divide-default rounded-lg border border-default bg-elevated">
        <li v-for="r in toConsult" :key="r.id" class="space-y-1 px-4 py-3 break-words">
          <p class="font-semibold text-highlighted">{{ r.title }}</p>
          <p class="text-sm text-muted">{{ label('documentCategory', r.category) }}</p>
          <DocumentsResourceSource :id="r.id" :source="r" />
          <p v-if="r.description" class="max-w-prose text-sm whitespace-pre-line">{{ r.description }}</p>
        </li>
      </ul>
    </IcSection>
  </div>
</template>
