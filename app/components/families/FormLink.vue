<script setup lang="ts">
import type { FormLink } from '#shared/types/forms'

// The link of a question («Per maggiori info, clicca qui»). In a new tab: what is being filled in stays.
defineProps<{ link: FormLink }>()
</script>

<template>
  <p class="text-sm">
    <a
      :href="link.url"
      target="_blank"
      rel="noopener"
      class="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline pointer-coarse:min-h-11"
    >
      {{ link.label }}
      <UIcon name="i-lucide-external-link" class="size-4 shrink-0" aria-hidden="true" />
      <span class="sr-only">(si apre in una nuova scheda)</span>
    </a>
  </p>
</template>
