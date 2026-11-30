<script setup lang="ts">
import type { StaffSheetDto } from '#shared/types/staff'

// The personal sheet of an approved staff or v-team member (docs/spec.md 3.4), with the form of their team. Once
// complete, the PDF of the sheet to sign (server/domain/staff-sheets.ts): made again when its data changes; the health
// data never goes in it.
const { data, refresh } = await useApiFetch<StaffSheetDto>('/api/staff/sheet')
async function reload() {
  await refresh()
  return data.value
}
</script>

<template>
  <IcPage title="Scheda personale" width="narrow">
    <StaffSheetForm v-if="data" :key="data.team" :sheet="data" :reload="reload" />
  </IcPage>
</template>
