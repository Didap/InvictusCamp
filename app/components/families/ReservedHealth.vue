<script setup lang="ts">
import { compositionGroupOf, hasHealthData } from '#shared/schemas/families'
import type { AdminFamilyHealth } from '#shared/types/families'
import { memberName } from '#shared/utils/format'

// The reserved section of the admin family record: the members' health details, closed until opened
// (IcReservedHealth).
const props = defineProps<{ familyId: string; consentAt: string | null }>()

const api = useApi()
/** The members, and those with health data among them, picked once. */
async function load() {
  const url: string = `/api/admin/families/${props.familyId}/health`
  const health = await api<AdminFamilyHealth>(url)
  const { members, forms, files } = health
  return { members, withHealth: members.filter(hasHealthData), forms, files }
}
</script>

<template>
  <IcReservedHealth
    v-slot="{ data }"
    :load="load"
    :consent-at="consentAt"
    no-consent="La famiglia non ha segnalato disabilità, allergie, diete o altre informazioni sulla salute dei componenti."
  >
    <p v-if="!data.withHealth.length" class="text-muted">Nessun componente con dati sulla salute.</p>
    <div
      v-for="member in data.withHealth"
      :key="member.id"
      class="border-t border-default pt-5 first:border-t-0 first:pt-0"
    >
      <h3 class="mb-3 font-bold text-highlighted">{{ memberName(member, data.members) }}</h3>
      <FamiliesHealthDetails
        :health="member"
        :form="data.forms[compositionGroupOf(member)]"
        :files="data.files"
        :name="member.firstName ?? memberName(member, data.members)"
      />
    </div>
    <p v-if="data.withHealth.length && data.withHealth.length < data.members.length" class="text-sm text-muted">
      Gli altri componenti non hanno dati sulla salute.
    </p>
  </IcReservedHealth>
</template>
