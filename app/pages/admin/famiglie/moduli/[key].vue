<script setup lang="ts">
import { FORMS } from '#shared/content/forms'
import { FAMILY_FORMS, type FormDto } from '#shared/types/forms'

// One form of the families, in its editor (FamiliesFormEditor).
definePageMeta({ key: route => route.fullPath })
const route = useRoute()
const key = String(route.params.key) as (typeof FAMILY_FORMS)[number]
if (!FAMILY_FORMS.includes(key)) throw createError({ statusCode: 404, message: 'Modulo non trovato', fatal: true })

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
