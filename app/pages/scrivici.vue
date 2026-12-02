<script setup lang="ts">
// How to write to the camp (docs/spec.md 4): every email links here, since the address it leaves from receives
// nothing. Open to everyone like the privacy notice, because a contact of the «Anagrafica» has no account; signed in
// it reads inside the dashboard. Families and staff see their own address (useContact), everyone else all of them.
definePageMeta({ layout: 'reading', middleware: 'reading-layout' })

const { user } = useUserSession()
const ownAddress = computed(() => showsContact(user.value?.role))
const addresses = useContactAddresses()
</script>

<template>
  <IcReadingPage title="Scrivici">
    <div class="space-y-4">
      <p>
        Le email del gestionale partono da un indirizzo che non riceve messaggi: se rispondi lì, nessuno ti legge.
        {{ ownAddress ? 'Per scriverci usa questo indirizzo.' : 'Per scriverci usa uno di questi indirizzi.' }}
      </p>
      <IcContactLine v-if="ownAddress" class="text-lg" />
      <dl v-else class="grid gap-y-4">
        <div v-for="row in addresses" :key="row.label" class="min-w-0">
          <dt class="text-sm font-semibold text-muted">{{ row.label }}</dt>
          <dd class="mt-0.5">
            <a :href="`mailto:${row.email}`" :class="CONTACT_LINK_CLASS">{{ row.email }}</a>
          </dd>
        </div>
      </dl>
    </div>
  </IcReadingPage>
</template>
