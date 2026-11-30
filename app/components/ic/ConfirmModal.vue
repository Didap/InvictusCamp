<script setup lang="ts">
// Opened by useConfirm(); resolves with true (confirm) or false (cancel, Esc, outside click).
const props = defineProps<{
  open?: boolean
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}>()
const emit = defineEmits<{ close: [boolean] }>()

// Over a screen, the back button of the browser or the phone cancels.
const { $screens } = useNuxtApp()
watch(
  () => props.open,
  (open, _, onCleanup) => {
    if (open) onCleanup($screens.openDialog(() => emit('close', false)))
  },
  { immediate: true },
)
</script>

<template>
  <UModal
    :open="open"
    :title="title"
    :description="description"
    :close="false"
    :ui="{ description: 'wrap-anywhere whitespace-pre-line' }"
    @update:open="open => !open && emit('close', false)"
  >
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton color="neutral" variant="outline" :label="cancelLabel ?? 'Annulla'" @click="emit('close', false)" />
        <UButton
          :color="danger ? 'error' : 'primary'"
          :label="confirmLabel ?? 'Conferma'"
          @click="emit('close', true)"
        />
      </div>
    </template>
  </UModal>
</template>
