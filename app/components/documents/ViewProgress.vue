<script setup lang="ts">
import type { ViewSummary } from '#shared/types/documents'

// How many of the people a resource is for have seen it, as a labelled bar: "Vista da 2 su 5".
const props = defineProps<{ views: ViewSummary }>()

const label = computed(() =>
  props.views.audience ? `Vista da ${props.views.seen} su ${props.views.audience}` : 'Per nessuno, per ora',
)
</script>

<template>
  <div class="min-w-32">
    <p class="text-sm tabular-nums" :class="views.audience ? 'text-default' : 'text-muted'">{{ label }}</p>
    <UProgress
      v-if="views.audience"
      :model-value="views.seen"
      :max="views.audience"
      size="sm"
      :color="views.seen === views.audience ? 'success' : 'primary'"
      class="mt-1.5"
      :aria-label="label"
    />
  </div>
</template>
