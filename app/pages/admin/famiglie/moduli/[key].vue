<script setup lang="ts">
import { FORMS } from '#shared/content/forms'
import { FORM_KEYS, type FormDto, type FormKey } from '#shared/types/forms'

// One form of the list, in its editor (FamiliesFormEditor). The sheets of staff and v-team are also in
// /admin/staff/modulo and /admin/v-team/modulo, from their lists.
definePageMeta({ key: route => route.fullPath })
const route = useRoute()
const key = String(route.params.key) as FormKey
if (!FORM_KEYS.includes(key)) throw createError({ statusCode: 404, message: 'Modulo non trovato', fatal: true })

const { data: form, error } = await useApiFetch<FormDto>(`/api/admin/forms/${key}`)
</script>

<template>
  <IcPage :title="FORMS[key].title" :description="FORMS[key].description" back="/admin/famiglie/moduli">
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
