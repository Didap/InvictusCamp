<script setup lang="ts">
// The privacy notice (docs/spec.md 3.17), open to everyone: linked by the sign-in, the registrations and the consents
// on a page of its own; signed in it reads inside the dashboard, from the menu.
definePageMeta({ layout: 'reading', middleware: 'reading-layout' })
</script>

<template>
  <IcReadingPage title="Informativa privacy">
    <PrivacyNotice />
  </IcReadingPage>
</template>
