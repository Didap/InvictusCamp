<script setup lang="ts">
import type { SignedReleasesChoice } from '~/composables/useSignedReleases'

// Opened by useSignedReleases(): a change touches data written in releases already signed. Resolves with the
// choice, or null (Annulla, Esc, outside click): nothing is saved.
defineProps<{ titles: string[] }>()
const emit = defineEmits<{ close: [SignedReleasesChoice | null] }>()
</script>

<template>
  <UModal
    title="Liberatorie già firmate"
    description="Questa modifica cambia dati scritti in liberatorie che sono già firmate. Puoi mantenere le firme, oppure rifare le liberatorie con i dati nuovi e firmarle di nuovo."
    :close="false"
    @update:open="open => !open && emit('close', null)"
  >
    <template #body>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li v-for="title in titles" :key="title">{{ title }}</li>
      </ul>
      <p class="text-muted mt-3 text-sm">
        Se le mantieni restano firmate e valide come sono, con i dati di quando le hai firmate. Se le firmi di nuovo,
        partono {{ plural(titles.length, 'email', 'email') }} per firmarle, una per liberatoria.
      </p>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton color="neutral" variant="ghost" label="Annulla" @click="emit('close', null)" />
        <UButton color="neutral" variant="outline" label="Firma di nuovo" @click="emit('close', 'rifai')" />
        <UButton label="Mantieni le firme" @click="emit('close', 'mantieni')" />
      </div>
    </template>
  </UModal>
</template>
