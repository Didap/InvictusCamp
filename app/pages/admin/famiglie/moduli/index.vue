<script setup lang="ts">
import { FORMS } from '#shared/content/forms'
import { FAMILY_FORMS, type FormKey, type FormListItem } from '#shared/types/forms'
import { formatDateTime, plural } from '#shared/utils/format'

// Every form the administration builds, each with its editor: those of the families (docs/spec.md 3.8) and the
// personal sheets of staff and v-team (3.4).
const { data: forms, error } = await useApiFetch<FormListItem[]>('/api/admin/forms')

const isFamilyForm = (key: FormKey) => (FAMILY_FORMS as readonly FormKey[]).includes(key)
const groups = computed(() => {
  const all = forms.value ?? []
  return [
    {
      title: 'Famiglie',
      description: 'Quello che le famiglie compilano.',
      forms: all.filter(form => isFamilyForm(form.key)),
    },
    {
      title: 'Staff e v-team',
      description: 'La scheda personale di ogni squadra, ognuna con le sue domande.',
      forms: all.filter(form => !isFamilyForm(form.key)),
    },
  ]
})
/** «La famiglia lo trova in Componenti.» */
function where({ key }: FormListItem): string {
  const { people, where: page } = FORMS[key]
  return `${people.one.charAt(0).toLocaleUpperCase('it')}${people.one.slice(1)} lo trova in ${page}.`
}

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
    title="Moduli"
    description="Domande, opzioni e condizioni di quello che compilano famiglie, staff e v-team."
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
    <template v-else>
      <IcSection v-for="group in groups" :key="group.title" :title="group.title" :description="group.description">
        <ul class="divide-y divide-default rounded-lg border border-default bg-elevated">
          <li v-for="form in group.forms" :key="form.key">
            <NuxtLink
              :to="`/admin/famiglie/moduli/${form.key}`"
              class="flex items-start gap-4 p-4 hover:bg-accented sm:p-5"
            >
              <UIcon :name="FORMS[form.key].icon" class="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="block font-semibold text-highlighted">{{ FORMS[form.key].title }}</span>
                <span class="block">{{ FORMS[form.key].description }}</span>
                <span class="mt-1 block text-sm text-muted"> {{ where(form) }} {{ state(form) }} </span>
              </span>
              <UIcon name="i-lucide-chevron-right" class="mt-0.5 size-5 shrink-0 text-muted" aria-hidden="true" />
            </NuxtLink>
          </li>
        </ul>
      </IcSection>
    </template>
  </IcPage>
</template>
