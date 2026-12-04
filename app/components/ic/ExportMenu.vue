<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { ExportFormat } from '#shared/schemas/common'

// «Esporta» on a list: the list as the page shows it, as Excel (a CSV that Excel in Italian opens as it is) or as a
// PDF. The endpoint gets the filters of the page, empty ones left out, and `format`.
const props = defineProps<{
  /** The endpoint of the export, e.g. /api/admin/families/export. */
  to: string
  query: Record<string, string | number | null | undefined>
  /** Nothing to export: the list is empty. */
  disabled?: boolean
}>()

const FORMATS: { format: ExportFormat; label: string; icon: string }[] = [
  { format: 'csv', label: 'Excel', icon: 'i-lucide-file-spreadsheet' },
  { format: 'pdf', label: 'PDF', icon: 'i-lucide-file-text' },
]

const items = computed<DropdownMenuItem[]>(() =>
  FORMATS.map(({ format, label, icon }) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(props.query)) {
      if (value !== null && value !== undefined && value !== '') params.set(key, String(value))
    }
    params.set('format', format)
    return { label, icon, to: `${props.to}?${params}`, external: true, download: '' }
  }),
)
</script>

<template>
  <UDropdownMenu :items="items" :content="{ align: 'end' }" :disabled="disabled">
    <UButton
      icon="i-lucide-download"
      label="Esporta"
      trailing-icon="i-lucide-chevron-down"
      aria-label="Esporta l’elenco"
      color="neutral"
      variant="outline"
      :disabled="disabled"
      :ui="{ label: 'max-sm:sr-only' }"
      class="pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center"
    />
  </UDropdownMenu>
</template>
