<script setup lang="ts">
import { ITALIAN_REGIONS, type ItalianRegion } from '#shared/utils/constants'

// A residence, inside the parent's UForm (which validates it): required in the family data form
// (/famiglia/profilo) and in the staff's personal sheet (/staff/scheda), optional when the administration
// edits a family (FamilyDataForm).
const residence = defineModel<{
  address: string
  city: string
  postalCode: string
  province: string
  region: ItalianRegion | undefined
}>({ required: true })
/** The words of a field, when they are not the usual ones: the family data form's are the administration's. */
export interface ResidenceText {
  label: string
  help?: string
}
const props = defineProps<{ required?: boolean; texts?: Partial<Record<ResidenceFieldKey, ResidenceText>> }>()
type ResidenceFieldKey = 'address' | 'city' | 'postalCode' | 'region' | 'province'
const USUAL: Record<ResidenceFieldKey, ResidenceText> = {
  address: { label: 'Via e numero civico' },
  city: { label: 'Città' },
  postalCode: { label: 'CAP' },
  region: { label: 'Regione' },
  province: { label: 'Provincia', help: 'La sigla, per esempio TA.' },
}
const words = computed(() => ({ ...USUAL, ...props.texts }))
const hint = computed(() => (props.required ? undefined : 'Facoltativo'))
</script>

<template>
  <div class="space-y-5">
    <UFormField :label="words.address.label" name="address" :required="required" :hint="hint">
      <UInput v-model="residence.address" autocomplete="street-address" class="w-full" />
    </UFormField>
    <div class="grid gap-5 sm:grid-cols-[1fr_10rem]">
      <UFormField :label="words.city.label" name="city" :required="required" :hint="hint">
        <UInput v-model="residence.city" autocomplete="address-level2" class="w-full" />
      </UFormField>
      <UFormField :label="words.postalCode.label" name="postalCode" :required="required" :hint="hint">
        <UInput
          v-model="residence.postalCode"
          inputmode="numeric"
          maxlength="5"
          autocomplete="postal-code"
          class="w-full"
        />
      </UFormField>
    </div>
    <div class="grid gap-5 sm:grid-cols-[1fr_10rem]">
      <UFormField :label="words.region.label" name="region" :required="required" :hint="hint">
        <USelect
          v-model="residence.region"
          :items="[...ITALIAN_REGIONS]"
          placeholder="Scegli"
          autocomplete="address-level1"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="words.province.label" name="province" hint="Facoltativo" :help="words.province.help">
        <UInput
          v-model="residence.province"
          maxlength="2"
          autocomplete="off"
          class="w-full"
          :ui="{ base: 'uppercase' }"
        />
      </UFormField>
    </div>
  </div>
</template>
