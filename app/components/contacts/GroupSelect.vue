<script setup lang="ts">
import { plural } from '#shared/utils/format'

// The groups of a contact or of an import (spec 3.16): pick among the existing ones or type a new name. For the
// recipients of a message (3.7) only among the existing ones (`existing`).
const model = defineModel<string[]>({ required: true })
withDefaults(defineProps<{ ariaLabel?: string; existing?: boolean; placeholder?: string }>(), {
  placeholder: 'Nessun gruppo',
})

const { groups, create } = useContactGroups()
const items = computed(() =>
  groups.value.map(group => ({
    label: group.name,
    value: group.id,
    description: plural(group.count, 'contatto', 'contatti'),
  })),
)

async function onCreate(name: string) {
  const id = await create(name.trim())
  if (id) model.value = [...model.value, id]
}
</script>

<template>
  <USelectMenu
    v-model="model"
    :items="items"
    value-key="value"
    multiple
    :create-item="!existing"
    :placeholder="placeholder"
    :search-input="{ placeholder: existing ? 'Cerca un gruppo' : 'Cerca o scrivi un gruppo nuovo' }"
    :aria-label="ariaLabel"
    class="w-full"
    @create="onCreate"
  />
</template>
