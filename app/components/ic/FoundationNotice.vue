<script setup lang="ts">
import { FOUNDATION, FOUNDATION_LINES } from '#shared/content/foundation'

// Who runs the gestionale, in the Fondazione's words (Nicola, 04/12/2026): the same lines close emails and PDFs.
const [owner, place] = FOUNDATION_LINES
</script>

<template>
  <address class="text-sm text-muted not-italic">
    <span class="block font-semibold text-toned">{{ owner }}</span>
    <span class="block">{{ place }}</span>
    <ULink :to="`mailto:${FOUNDATION.email}`" class="text-muted underline">{{ FOUNDATION.email }}</ULink>
  </address>
</template>
