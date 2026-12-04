<script setup lang="ts">
import { FOUNDATION, FOUNDATION_LINES } from '#shared/content/foundation'

// Who runs the gestionale, in the Fondazione's words (Nicola, 04/12/2026): the same lines close every email.
const [owner, place] = FOUNDATION_LINES
</script>

<template>
  <address class="text-sm text-muted not-italic">
    <span class="block font-semibold text-toned">{{ owner }}</span>
    <span class="block">{{ place }}</span>
    <a :href="`mailto:${FOUNDATION.email}`" :class="CONTACT_LINK_CLASS">{{ FOUNDATION.email }}</a>
  </address>
</template>
