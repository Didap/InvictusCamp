<script setup lang="ts">
// After a registration: "check your email", with a way to ask for the link again. `later`: the day's emails are over,
// so the link waits in the queue and leaves at that time («01:00»), when the count restarts.
const props = defineProps<{ email: string; later?: string }>()
const sending = ref(false)
const leavesAt = ref(props.later)

async function resend() {
  sending.value = true
  try {
    const { later } = await $fetch<{ later?: string }>('/api/auth/resend-verification', {
      method: 'POST',
      body: { email: props.email },
    })
    leavesAt.value = later
    if (later) notifySuccess('Link in coda', `Parte alle ${later}: non serve chiederlo di nuovo.`)
    else
      notifySuccess('Link inviato di nuovo', `Controlla la casella di ${props.email}, anche nella posta indesiderata.`)
  } catch (error) {
    notifyError(error)
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div>
    <UIcon name="i-lucide-mail-check" class="size-10 text-primary" aria-hidden="true" />
    <h1 class="mt-6 text-2xl font-bold text-highlighted">Controlla la tua email</h1>
    <p v-if="leavesAt" class="mt-3 text-muted">
      Oggi abbiamo finito le email che possiamo mandare: il link per
      <strong class="text-highlighted">{{ email }}</strong> parte alle {{ leavesAt }}, quando riparte il conteggio.
      Aprilo per confermare l’indirizzo ed entrare nel gestionale. Il link vale 7 giorni.
    </p>
    <p v-else class="mt-3 text-muted">
      Ti abbiamo inviato un link a <strong class="text-highlighted">{{ email }}</strong
      >. Aprilo per confermare l’indirizzo ed entrare nel gestionale. Il link vale 7 giorni.
    </p>
    <div class="mt-8 flex flex-wrap gap-3">
      <UButton
        color="neutral"
        variant="outline"
        :loading="sending"
        label="Non è arrivata? Inviala di nuovo"
        @click="resend"
      />
      <UButton to="/accedi" variant="link" label="Vai all’accesso" />
    </div>
  </div>
</template>
