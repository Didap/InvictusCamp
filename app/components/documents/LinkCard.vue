<script setup lang="ts">
// A link to read, as the signing page shows it in place of a PDF: where it goes and the button that opens it in a
// new tab. It opens through the server, which records it (GET /api/documents/:id/open).
defineProps<{ id: string; title: string; host: string | null }>()
</script>

<template>
  <div class="rounded-lg border border-default bg-elevated p-4">
    <div class="flex items-start gap-3">
      <UIcon name="i-lucide-link" class="size-8 shrink-0 text-muted" aria-hidden="true" />
      <div class="min-w-0">
        <p class="font-semibold break-words text-highlighted">{{ title }}</p>
        <p class="text-sm break-words text-muted">
          <template v-if="host">Su {{ host }}. </template>Si apre in una nuova scheda.
        </p>
      </div>
    </div>
    <UButton
      :href="`/api/documents/${id}/open`"
      external
      target="_blank"
      size="lg"
      color="neutral"
      variant="outline"
      icon="i-lucide-external-link"
      label="Apri il link"
      class="mt-4 min-h-11 justify-center max-sm:w-full"
    />
  </div>
</template>
