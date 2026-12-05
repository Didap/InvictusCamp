<script setup lang="ts">
// A public page to read (the privacy notice, Scrivici), with `layout: 'reading', middleware: 'reading-layout'`:
// a page of the dashboard when signed in, an article of the reading layout otherwise.
// <IcReadingPage title="Scrivici">…</IcReadingPage>
const props = defineProps<{ title: string }>()
useHead({ title: () => `${props.title} · Invictus Camp` })

// Chosen once, with the layout: signing out from here does not change the page under the dashboard.
const inDashboard = useRoute().meta.layout === 'default'
</script>

<template>
  <IcPage v-if="inDashboard" :title="title" width="narrow">
    <slot />
  </IcPage>
  <article v-else>
    <h1 class="mb-4 text-2xl font-bold text-highlighted">{{ title }}</h1>
    <slot />
  </article>
</template>
