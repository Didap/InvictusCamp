<script setup lang="ts">
import { FORMS } from '#shared/content/forms'
import type { FormDto } from '#shared/types/forms'
import { teamOfSlug, teamPath } from '#shared/utils/routes'

// The form of the personal sheet of a team (docs/spec.md 3.4), in the editor of the families' forms: staff and v-team
// have one each (/admin/staff/modulo, /admin/v-team/modulo).
definePageMeta({ path: '/admin/:team(staff|v-team)/modulo', key: route => route.fullPath })
const route = useRoute()
const team = teamOfSlug(route.params.team)
const definition = FORMS[team]

const { data: form, error } = await useApiFetch<FormDto>(`/api/admin/forms/${team}`)
</script>

<template>
  <IcPage :title="definition.title" :description="definition.description" :back="teamPath(team)">
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Modulo non caricato"
      :description="apiErrorMessage(error)"
    />
    <FamiliesFormEditor v-else-if="form" :form="form" @saved="form = $event" />
  </IcPage>
</template>
