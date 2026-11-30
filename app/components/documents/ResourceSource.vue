<script setup lang="ts">
import type { ResourceSource } from '#shared/types/documents'

// What a person opens: the PDF, or the link with the site it goes to. A link opens through the server, which
// records it and only then sends to the address (GET /api/documents/:id/open).
defineProps<{ id: string; source: ResourceSource; label?: string }>()
</script>

<template>
  <IcFileLink v-if="source.file" :file="source.file" :label="label" />
  <div v-else class="flex min-w-0 items-center gap-3">
    <UIcon name="i-lucide-link" class="size-5 shrink-0 text-muted" aria-hidden="true" />
    <a
      :href="`/api/documents/${id}/open`"
      target="_blank"
      rel="noopener"
      class="truncate font-semibold text-primary hover:underline"
    >
      {{ label ?? 'Apri il link' }}
    </a>
    <span v-if="source.linkHost" class="truncate text-sm text-muted">{{ source.linkHost }}</span>
    <UIcon name="i-lucide-external-link" class="size-4 shrink-0 text-muted" aria-hidden="true" />
  </div>
</template>
