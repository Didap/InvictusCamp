<script setup lang="ts">
import type { ButtonProps } from '@nuxt/ui'
import type { FileDto } from '#shared/types/api'

// Label and value pairs (a person's details, a session's facts). Empty values read "Non indicato", texts keep their
// line breaks. An item can carry a small button next to its value (the WhatsApp chat beside a phone number), or be a
// stored file, which shows as its link (the answer to a file question).
defineProps<{
  items: {
    label: string
    value?: string | number | null
    action?: ButtonProps
    file?: Pick<FileDto, 'id' | 'originalName' | 'mimeType' | 'sizeBytes'>
  }[]
  columns?: 1 | 2 | 3
}>()
const isEmpty = (value: string | number | null | undefined) => value == null || value === ''
</script>

<template>
  <dl
    class="grid gap-x-8 gap-y-5"
    :class="{ 'sm:grid-cols-2': columns === 2, 'sm:grid-cols-2 lg:grid-cols-3': columns === 3 }"
  >
    <div v-for="(item, index) in items" :key="index" class="min-w-0">
      <dt class="text-sm font-semibold text-muted">{{ item.label }}</dt>
      <dd
        class="mt-0.5 break-words"
        :class="[
          isEmpty(item.value) ? 'text-dimmed' : 'text-default',
          { 'flex flex-wrap items-center gap-x-3 gap-y-1': item.action },
        ]"
      >
        <IcFileLink v-if="item.file" :file="item.file" />
        <span v-else class="whitespace-pre-line">{{ isEmpty(item.value) ? 'Non indicato' : item.value }}</span>
        <UButton v-if="item.action" size="sm" color="neutral" variant="outline" v-bind="item.action" />
      </dd>
    </div>
  </dl>
</template>
