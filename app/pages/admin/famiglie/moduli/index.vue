<script setup lang="ts">
import { FORMS } from '#shared/content/forms'
import type { FormListItem } from '#shared/types/forms'
import { formatDateTime, plural } from '#shared/utils/format'

// The forms the families fill in (docs/spec.md 3.8), each with its editor.
const { data: forms, error } = await useApiFetch<FormListItem[]>('/api/admin/forms')

function state(form: FormListItem): string {
  const questions = plural(form.questions, 'domanda', 'domande')
  const conditional = form.conditional ? `, ${form.conditional} con condizioni` : ''
  if (!form.updatedAt) return `${questions}${conditional}. Mai modificato.`
  const who = form.updatedByName ? ` da ${form.updatedByName}` : ''
  return `${questions}${conditional}. Modificato il ${formatDateTime(form.updatedAt)}${who}.`
}
</script>

<template>
  <IcPage
    title="Moduli delle famiglie"
    description="Domande, opzioni e condizioni di quello che le famiglie compilano."
    back="/admin/famiglie"
  >
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Moduli non caricati"
      :description="apiErrorMessage(error)"
    />
    <ul v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
      <li v-for="form in forms ?? []" :key="form.key">
        <NuxtLink
          :to="`/admin/famiglie/moduli/${form.key}`"
          class="flex items-start gap-4 p-4 hover:bg-accented sm:p-5"
        >
          <UIcon :name="FORMS[form.key].icon" class="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="block font-semibold text-highlighted">{{ FORMS[form.key].title }}</span>
            <span class="block">{{ FORMS[form.key].description }}</span>
            <span class="mt-1 block text-sm text-muted">
              La famiglia lo trova in {{ FORMS[form.key].where }}. {{ state(form) }}
            </span>
          </span>
          <UIcon name="i-lucide-chevron-right" class="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
        </NuxtLink>
      </li>
    </ul>
  </IcPage>
</template>
