<script setup lang="ts">
// The «Annulla» of an IcScreen, next to its action: leaves as «Indietro» does, asking first when something is not saved.
withDefaults(defineProps<{ label?: string }>(), { label: 'Annulla' })
const screen = useScreen()
</script>

<template>
  <UButton color="neutral" variant="outline" :label="label" class="pointer-coarse:min-h-11" @click="screen?.back()" />
</template>
