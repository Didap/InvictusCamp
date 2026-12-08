<script setup lang="ts">
import { registerFamilySchema } from '#shared/schemas/auth'
import type { AccessLinkResult } from '#shared/types/communications'
import { todayIso } from '#shared/utils/dates'

definePageMeta({ layout: 'auth' })
useHead({ title: 'Registra la tua famiglia · Invictus Camp' })

const state = reactive({
  familyName: '',
  firstName: '',
  lastName: '',
  birthDate: '',
  email: '',
  phone: '',
  password: '',
  privacy: false,
})
const today = todayIso()
const loading = ref(false)
const sentTo = ref<string | null>(null)
const later = ref<string>()

async function onSubmit() {
  loading.value = true
  try {
    const result = await $fetch<AccessLinkResult & { email: string }>('/api/auth/register-family', {
      method: 'POST',
      body: state,
    })
    sentTo.value = result.email
    later.value = result.later
  } catch (error) {
    notifyError(error, 'Registrazione non riuscita')
  } finally {
    loading.value = false
  }
}

const contact = useContact(true)
</script>

<template>
  <IcEmailSent v-if="sentTo" :email="sentTo" :later="later" />
  <div v-else>
    <h1 class="text-2xl font-bold text-highlighted">Crea l’account della tua famiglia</h1>

    <UForm :schema="registerFamilySchema" :state="state" class="mt-8 space-y-5" @submit="onSubmit">
      <UFormField label="Cognome della famiglia" name="familyName" help="Per esempio: Rossi" required>
        <UInput v-model="state.familyName" size="lg" class="w-full" />
      </UFormField>
      <div class="grid gap-5 sm:grid-cols-2">
        <UFormField label="Nome del referente famiglia" name="firstName" required>
          <UInput v-model="state.firstName" autocomplete="given-name" size="lg" class="w-full" />
        </UFormField>
        <UFormField label="Cognome del referente famiglia" name="lastName" required>
          <UInput v-model="state.lastName" autocomplete="family-name" size="lg" class="w-full" />
        </UFormField>
      </div>
      <UFormField label="Data di nascita del referente famiglia" name="birthDate" required>
        <UInput
          v-model="state.birthDate"
          type="date"
          :max="today"
          min="1900-01-01"
          autocomplete="bday"
          size="lg"
          class="w-full sm:w-60"
        />
      </UFormField>
      <UFormField label="Email" name="email" help="La useremo per gli inviti e le comunicazioni del camp." required>
        <UInput v-model="state.email" type="email" autocomplete="email" size="lg" class="w-full" />
      </UFormField>
      <UFormField label="Telefono" name="phone" required>
        <UInput v-model="state.phone" type="tel" autocomplete="tel" size="lg" class="w-full" />
      </UFormField>
      <UFormField label="Crea una password" name="password" help="Almeno 8 caratteri." required>
        <IcPasswordInput v-model="state.password" autocomplete="new-password" />
      </UFormField>
      <UFormField name="privacy">
        <UCheckbox v-model="state.privacy">
          <template #label>
            Ho letto l’<ULink to="/privacy" target="_blank" class="font-semibold text-primary underline"
              >informativa privacy</ULink
            >
          </template>
        </UCheckbox>
      </UFormField>
      <UButton type="submit" block size="lg" :loading="loading" label="Crea l’account" />
    </UForm>

    <p class="mt-8 text-sm text-muted">{{ contact.question }} <IcContactLine as="span" families /></p>
    <p class="mt-2 text-sm text-muted">
      Hai già un account? <ULink to="/accedi" class="font-semibold text-primary">Accedi</ULink>
    </p>
  </div>
</template>
