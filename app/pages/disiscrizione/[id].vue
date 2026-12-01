<script setup lang="ts">
import type { ContactSubscription } from '#shared/types/contacts'
import { unsubscribeMailPath } from '#shared/utils/routes'

// The link in every message to a contact of the «Anagrafica» (spec 3.16): one button stops the messages, never the
// opening of the page (mail scanners open links). Anyone with the link, so the address is masked.
definePageMeta({ layout: 'auth' })
useHead({ title: 'Messaggi di Invictus Camp' })

const route = useRoute()
const id = String(route.params.id)
const url: string = `/api/unsubscribe/${id}`
const stopUrl: string = unsubscribeMailPath(id)
const { data, error, refresh } = await useApiFetch<ContactSubscription>(url)

const saving = ref(false)
async function change(stop: boolean) {
  saving.value = true
  try {
    await (stop ? $fetch(stopUrl, { method: 'POST' }) : $fetch(url, { method: 'DELETE' }))
    await refresh()
  } catch (failure) {
    notifyError(failure)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div aria-live="polite">
    <template v-if="error">
      <UIcon name="i-lucide-link-2-off" class="size-10 text-warning" aria-hidden="true" />
      <h1 class="mt-6 text-2xl font-bold text-highlighted">Il link non è valido</h1>
      <p class="mt-3 text-muted">{{ apiErrorMessage(error) }}</p>
    </template>
    <template v-else-if="data?.unsubscribed">
      <UIcon name="i-lucide-circle-check" class="size-10 text-success" aria-hidden="true" />
      <h1 class="mt-6 text-2xl font-bold text-highlighted">Non riceverai più i nostri messaggi</h1>
      <p class="mt-3 text-muted">
        Vale per {{ data.email }}. Se hai un account nel gestionale continui a ricevere le email che lo riguardano, come
        inviti, convocazioni e documenti.
      </p>
      <UButton
        class="mt-8"
        color="neutral"
        variant="outline"
        label="Voglio riceverli di nuovo"
        :loading="saving"
        @click="change(false)"
      />
    </template>
    <template v-else-if="data">
      <UIcon name="i-lucide-mail" class="size-10 text-primary" aria-hidden="true" />
      <h1 class="mt-6 text-2xl font-bold text-highlighted">Non vuoi più i nostri messaggi?</h1>
      <p class="mt-3 text-muted">
        Smettiamo di scrivere a {{ data.email }} con novità e messaggi del camp. Se hai un account nel gestionale
        continui a ricevere le email che lo riguardano, come inviti, convocazioni e documenti.
      </p>
      <UButton class="mt-8" label="Non voglio più riceverli" :loading="saving" @click="change(true)" />
    </template>
  </div>
</template>
