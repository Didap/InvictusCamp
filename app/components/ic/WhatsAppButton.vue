<script setup lang="ts">
// The WhatsApp chat with a person of a list, as an icon beside the row: nothing when the number cannot have WhatsApp.
const props = defineProps<{ phone: string | null; name: string }>()
const link = computed(() => whatsappLink(props.phone))
</script>

<template>
  <UButton
    v-if="link"
    :to="link.to"
    :target="link.target"
    :icon="link.icon"
    color="neutral"
    variant="ghost"
    :title="link.label"
    :aria-label="`${link.label}: ${name} (si apre in una nuova scheda)`"
  />
</template>
