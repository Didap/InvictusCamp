<script setup lang="ts">
import { enumMeta, type EnumMeta, type SignatureStatus } from '#shared/utils/constants'

// The status of a request. A document to read (requiresSignature false) reads "Da leggere" / "Letto" instead of
// "Da firmare" / "Firmato". The administration reads it of a resource (`resource`): "Firmata", "Letta", "Annullata".
const props = withDefaults(
  defineProps<{ status: SignatureStatus; requiresSignature: boolean; resource?: boolean; size?: 'lg' | 'xl' }>(),
  { size: 'lg' },
)

const READ: Partial<Record<SignatureStatus, EnumMeta>> = {
  pending: { label: 'Da leggere', icon: 'i-lucide-eye', color: 'warning' },
  signed: { label: 'Letto', icon: 'i-lucide-book-check', color: 'success' },
}
const badge = computed(() => {
  const known = (!props.requiresSignature && READ[props.status]) || enumMeta('signatureStatus', props.status)
  if (!props.resource) return known
  const labels: Record<SignatureStatus, string> = {
    pending: known.label,
    signed: props.requiresSignature ? 'Firmata' : 'Letta',
    cancelled: 'Annullata',
  }
  return { ...known, label: labels[props.status] }
})
</script>

<template>
  <UBadge :color="badge.color" variant="subtle" :size="size" :icon="badge.icon" :label="badge.label" class="shrink-0" />
</template>
