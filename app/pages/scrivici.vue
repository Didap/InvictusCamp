<script setup lang="ts">
import { IcPage } from '#components'

// How to write to the camp (docs/spec.md 4): every email links here, since the address it leaves from receives
// nothing. Open to everyone like the privacy notice, because a contact of the «Anagrafica» has no account; signed in
// it reads inside the dashboard. Families and staff see their own address (useContact), everyone else all of them.
definePageMeta({
  layout: 'reading',
  middleware: to => {
    if (useUserSession().loggedIn.value) to.meta.layout = 'default'
  },
})
useHead({ title: 'Scrivici · Invictus Camp' })

// Chosen once, with the layout: signing out from here does not change the page under the dashboard.
const inDashboard = useRoute().meta.layout === 'default'
const wrapper = inDashboard ? IcPage : 'article'

const { user } = useUserSession()
const ownAddress = computed(() => showsContact(user.value?.role))

const { email, familiesEmail, staffEmail, volunteersEmail } = useRuntimeConfig().public.contact
const addresses = [
  { label: 'Famiglie', email: familiesEmail },
  { label: 'Staff', email: staffEmail },
  { label: 'V-team', email: volunteersEmail },
  { label: 'Per tutto il resto', email },
].filter(row => row.email)
</script>

<template>
  <component :is="wrapper" v-bind="inDashboard ? { title: 'Scrivici', width: 'narrow' } : {}">
    <h1 v-if="!inDashboard" class="mb-4 text-2xl font-bold text-highlighted">Scrivici</h1>
    <div class="space-y-4">
      <p>
        Le email del gestionale partono da un indirizzo che non riceve messaggi: se rispondi lì, nessuno ti legge.
        {{ ownAddress ? 'Per scriverci usa questo indirizzo.' : 'Per scriverci usa l’indirizzo giusto per te.' }}
      </p>
      <IcContactLine v-if="ownAddress" class="text-lg" />
      <dl v-else class="grid gap-y-4">
        <div v-for="row in addresses" :key="row.label" class="min-w-0">
          <dt class="text-sm font-semibold text-muted">{{ row.label }}</dt>
          <dd class="mt-0.5 break-words">
            <a
              :href="`mailto:${row.email}`"
              class="rounded-sm font-semibold text-primary underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >{{ row.email }}</a
            >
          </dd>
        </div>
      </dl>
    </div>
  </component>
</template>
