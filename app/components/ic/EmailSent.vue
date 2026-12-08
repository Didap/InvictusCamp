<script setup lang="ts">
import { linkValidity } from '#shared/utils/format'

// After a registration: "check your email", with a way to ask for the link again. `later`: the day's emails are over,
// so the link waits in the queue and leaves at that time («01:00»), when the count restarts.
const props = defineProps<{ email: string; later?: string }>()
const sending = ref(false)
const leavesAt = ref(props.later)
const lead = computed(() =>
  leavesAt.value ? `${linkWaitsNote(leavesAt.value)} Il link va a` : 'Ti abbiamo inviato un link a',
)

async function resend() {
  sending.value = true
  try {
    leavesAt.value = await resendVerification(props.email)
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
    <p class="mt-3 text-muted">
      {{ lead }} <strong class="text-highlighted">{{ email }}</strong
      >. Aprilo per confermare l’indirizzo ed entrare nel gestionale. Il link vale {{ linkValidity('verify_email') }}.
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
