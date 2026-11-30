<script setup lang="ts">
// The privacy notice (docs/spec.md 3.17), open to everyone: linked by the sign-in, the registrations and the consents
// on a page of its own; signed in it reads inside the dashboard, from the menu.
definePageMeta({
  layout: 'reading',
  middleware: to => {
    if (useUserSession().loggedIn.value) to.meta.layout = 'default'
  },
})
useHead({ title: 'Informativa privacy · Invictus Camp' })

const { loggedIn } = useUserSession()
</script>

<template>
  <IcPage v-if="loggedIn" title="Informativa privacy" width="narrow">
    <PrivacyNotice />
  </IcPage>
  <article v-else>
    <h1 class="mb-4 text-2xl font-bold text-highlighted">Informativa privacy</h1>
    <PrivacyNotice />
  </article>
</template>
