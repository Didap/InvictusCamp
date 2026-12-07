<script setup lang="ts">
import type { AdminArea } from '#shared/utils/constants'

// The four areas of the administration with what each holds (docs/spec.md 3.18, §12): Generale holds the others, so
// choosing it leaves it alone, and choosing another takes it away. At least one: the server refuses none.
const model = defineModel<AdminArea[]>({ required: true })

const items = useEnums()
  .options('adminArea')
  .map(({ value, label, description }) => ({ value, label, description }))

function update(next: AdminArea[]) {
  const added = next.find(area => !model.value.includes(area))
  if (added === 'general') model.value = ['general']
  else model.value = next.filter(area => area !== 'general')
}
</script>

<template>
  <UCheckboxGroup
    :model-value="model"
    :items="items"
    legend="Aree"
    variant="card"
    :ui="{ legend: 'mb-2 text-sm font-semibold text-default', fieldset: 'gap-2' }"
    @update:model-value="value => update(value as AdminArea[])"
  />
</template>
