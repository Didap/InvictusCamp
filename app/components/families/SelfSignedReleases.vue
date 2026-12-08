<script setup lang="ts">
import type { RemindResult } from '#shared/types/documents'
import type { SelfSignedReleaseDto } from '#shared/types/families'
import { formatDateTime } from '#shared/utils/format'

// The releases of the adults of the family who sign their own without an account (docs/spec.md 3.8): the holder sees
// how each stands and can send the link again, never signs them. A section of the family's Documenti, only when there
// is one.
const api = useApi()
const confirm = useConfirm()
const { data, refresh } = useApiFetch<SelfSignedReleaseDto[]>('/api/family/releases', { lazy: true })
const releases = computed(() => data.value ?? [])
const sending = ref<string | null>(null)

function stateText(release: SelfSignedReleaseDto): string {
  if (release.status === 'signed') return `Firmata da ${release.name} il ${formatDateTime(release.signedAt)}`
  if (release.linkWaiting) {
    return `Da firmare da ${release.name}: l’email con il link a ${release.email} è in coda e parte stanotte`
  }
  if (release.linkFailed) return `Da firmare da ${release.name}: l’email con il link a ${release.email} non è partita`
  return `Da firmare da ${release.name}: link inviato a ${release.email} il ${formatDateTime(release.linkSentAt)}`
}

async function resend(release: SelfSignedReleaseDto) {
  const ok = await confirm({
    title: 'Mandare di nuovo il link?',
    description: `Partirà 1 email a ${release.email} con il link per firmare «${release.title}»: lo stesso dell’email di prima.`,
    confirmLabel: 'Manda il link',
  })
  if (!ok) return
  sending.value = release.id
  const url: string = `/api/family/releases/${release.id}/resend`
  try {
    const { later } = await api<RemindResult>(url, { method: 'POST' })
    if (later) {
      notifySuccess('Link in coda', `Oggi abbiamo finito le email che possiamo mandare: parte alle ${later}.`)
    } else {
      notifySuccess('Link inviato', `Email inviata a ${release.email}.`)
    }
  } catch (error) {
    notifyError(error, 'Link non inviato')
  } finally {
    sending.value = null
    await refresh()
  }
}
</script>

<template>
  <IcSection
    v-if="releases.length"
    title="Chi firma da sé"
    description="Gli adulti della famiglia senza account firmano la loro liberatoria con il link che arriva all’email della loro scheda. Qui vedi a che punto sono."
  >
    <ul class="divide-y divide-default rounded-lg border border-default bg-elevated" aria-label="Chi firma da sé">
      <li
        v-for="release in releases"
        :key="release.id"
        class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
      >
        <div class="min-w-0">
          <p class="font-semibold break-words text-highlighted">{{ release.title }}</p>
          <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted">
            <DocumentsSignatureStatusBadge :status="release.status" requires-signature />
            <span class="break-words" :class="{ 'font-semibold text-warning': release.linkFailed }">{{
              stateText(release)
            }}</span>
          </div>
        </div>
        <UButton
          v-if="release.status === 'pending'"
          icon="i-lucide-send"
          :color="release.linkFailed ? 'primary' : 'neutral'"
          :variant="release.linkFailed ? 'solid' : 'outline'"
          label="Manda di nuovo il link"
          :loading="sending === release.id"
          class="justify-center sm:shrink-0"
          @click="resend(release)"
        />
      </li>
    </ul>
  </IcSection>
</template>
