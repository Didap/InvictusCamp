<script setup lang="ts">
import type { StaffHealthDetail } from '#shared/types/staff'

// The reserved section of a staff member's admin page: the health answers of their sheet (allergies, diet and the
// other details they shared), closed until opened (IcReservedHealth).
const props = defineProps<{ userId: string; consentAt: string | null }>()

const api = useApi()
function load() {
  const url: string = `/api/admin/staff/${props.userId}/health`
  return api<StaffHealthDetail>(url)
}
</script>

<template>
  <IcReservedHealth
    v-slot="{ data }"
    :load="load"
    :consent-at="consentAt"
    no-consent="La persona non ha segnalato allergie, diete o altre informazioni sulla salute."
  >
    <FamiliesQuestionnaireAnswers
      v-if="Object.keys(data.answers).length"
      :answers="data.answers"
      :form="data.form"
      :hidden="data.hidden"
    />
    <p v-else class="text-muted">Nessun dato sulla salute.</p>
  </IcReservedHealth>
</template>
