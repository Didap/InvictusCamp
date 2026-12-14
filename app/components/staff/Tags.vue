<script setup lang="ts">
import type { StaffTagColor } from '#shared/utils/constants'

// Tags of the administration (the «Valutazione» of staff, those of the families): each with its name and colour
// (never colour alone).
withDefaults(
  defineProps<{ tags: { id: string; name: string; color: StaffTagColor }[]; empty?: string; label?: string }>(),
  { label: 'Valutazione' },
)
</script>

<template>
  <ul v-if="tags.length" class="flex flex-wrap gap-1.5" :aria-label="label">
    <li v-for="tag in tags" :key="tag.id">
      <UBadge :label="tag.name" :color="tag.color" variant="subtle" />
    </li>
  </ul>
  <span v-else-if="empty" class="text-dimmed">{{ empty }}</span>
</template>
