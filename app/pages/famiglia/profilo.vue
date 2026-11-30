<script setup lang="ts">
import type { FormError } from '@nuxt/ui'
import { familyContext, formText } from '#shared/content/forms'
import {
  cardsBeyond,
  COMPOSITION_GROUPS,
  familyDataFieldsSchema,
  GUEST_MISSING_MESSAGE,
  guestsMin,
  MAX_MEMBERS_OF_A_KIND,
  type FamilyComposition,
} from '#shared/schemas/families'
import type { FamilyDataResult, FamilyProfileDto } from '#shared/types/families'
import type { FormView } from '#shared/types/forms'
import { residenceForm } from '#shared/schemas/common'
import { questionsToAnswer } from '#shared/utils/forms'
import { formatDateTime, plural, surnameOf } from '#shared/utils/format'
import { QUESTION_UI } from '~/utils/form-answers'
import { focusFirstError } from '~/utils/errors'

// The family data (docs/spec.md, 3.8): the first form of the family, editable afterwards. Confirming it
// creates one card per person declared, filled in on /famiglia/membri; the «-» removes an empty card. The
// composition never goes below the cards filled in (the inputs stop at them): that person leaves by
// removing their card.
const api = useApi()
const [{ data: profile }, { data: form, error: formError, refresh: refreshForm }] = await Promise.all([
  useApiFetch<FamilyProfileDto>('/api/family/profile'),
  // The questions and the words as the administration set them (/admin/famiglie/moduli), with their revision.
  useApiFetch<FormView>('/api/family/form'),
])
const sections = computed(() => form.value?.sections ?? [])
/** The words of a fixed field. */
const words = (id: string) => formText('family', form.value?.texts, id)
const residenceWords = computed(() => ({
  address: words('address'),
  city: words('city'),
  postalCode: words('postalCode'),
  region: words('region'),
  province: words('province'),
}))

const submitted = computed(() => profile.value?.formStatus === 'submitted')
const filledCards = computed<FamilyComposition>(
  () => profile.value?.filledCards ?? { adults: 1, youngWithCondition: 0, youngWithoutCondition: 0 },
)

const state = reactive({
  name: '',
  phone: '',
  ...residenceForm(null),
  composition: {} as Partial<FamilyComposition>,
  /** The names of the young people with a condition, next to their number: those with a card and those added now. */
  guestCardNames: {} as Record<string, string>,
  guestNames: [] as string[],
  healthConsent: false,
})

/** The inputs stop at the cards filled in, the young people with a condition also at `guestsMin`. */
const guestsAtLeast = computed(() => guestsMin(profile.value?.formStatus ?? 'draft'))
const minOf = (key: keyof FamilyComposition) =>
  Math.max(filledCards.value[key], key === 'youngWithCondition' ? guestsAtLeast.value : 0)

const guestCount = computed(() => state.composition.youngWithCondition ?? 0)
/** The young people with a condition who already have a card, without those a lower number takes away. */
const guestCards = computed(() => {
  const cards = profile.value?.guests ?? []
  const removed = cardsBeyond(cards, guestCount.value)
  return cards.filter(card => !removed.includes(card))
})
/** Those this save adds: their cards are born with the name asked here. */
const newGuests = computed(() => Math.max(0, guestCount.value - guestCards.value.length))
const guestLabel = (i: number) =>
  guestCards.value.length + newGuests.value > 1 ? `${words('guestName').label} ${i + 1}` : words('guestName').label

function loadGuestNames() {
  state.guestNames = []
  state.guestCardNames = Object.fromEntries((profile.value?.guests ?? []).map(card => [card.id, card.firstName]))
}
loadGuestNames()

const { fields, typed, visible, load, answers, problems } = useFormAnswers({
  sections: () => sections.value,
  context: () => familyContext(state),
})
load(profile.value?.formAnswers)
/** Required questions to answer because the form changed after the family confirmed its data. */
const toAnswer = computed(() =>
  submitted.value && profile.value
    ? questionsToAnswer(
        profile.value.formAnswers,
        sections.value,
        familyContext({ composition: profile.value.cards, region: profile.value.region }),
      )
    : 0,
)

// Loaded once: a save updates `profile` without overwriting what is being typed.
if (profile.value) {
  const value = profile.value
  Object.assign(state, {
    name: surnameOf(value.name),
    phone: value.phone ?? '',
    ...residenceForm(value),
    // Once confirmed, the composition is the cards; the first time the family says it.
    composition: value.formStatus === 'submitted' ? { ...value.cards } : {},
  })
}

/** The administration changed the form meanwhile: the new questions, keeping what was typed where it fits. */
async function reloadQuestions() {
  const before = typed.value
  await refreshForm()
  load(before)
}

/** Under a number that cannot go lower: a person whose card is filled in leaves from the Componenti page. */
function fieldHelp(field: (typeof COMPOSITION_GROUPS)[number]): string | undefined {
  const { help } = words(field.key)
  const filled = filledCards.value[field.key]
  if (!submitted.value || !filled) return help
  const note = `${plural(filled, 'scheda compilata', 'schede compilate')}: per toglierle usa la pagina Componenti.`
  return help ? `${help} ${note}` : note
}

/** Declaring a young person with a condition is health data: the consent comes with it, the first time. */
const needsConsent = computed(() => guestCount.value > 0 && !profile.value?.healthDataConsentAt)

function validate(): FormError[] {
  const errors: FormError[] = problems()
  if (guestCount.value < guestsAtLeast.value) {
    errors.push({ name: 'composition.youngWithCondition', message: GUEST_MISSING_MESSAGE })
  }
  for (const { id } of guestCards.value) {
    if (!state.guestCardNames[id]?.trim()) errors.push({ name: `guestCardNames.${id}`, message: 'Scrivi il nome' })
  }
  for (let i = 0; i < newGuests.value; i++) {
    if (!state.guestNames[i]?.trim()) errors.push({ name: `guestNames.${i}`, message: 'Scrivi il nome' })
  }
  if (needsConsent.value && !state.healthConsent) {
    errors.push({ name: 'healthConsent', message: 'Senza il consenso non puoi indicare questi ragazzi e ragazze' })
  }
  return errors
}

const saving = ref(false)

async function save() {
  const firstTime = !submitted.value
  saving.value = true
  try {
    const result = await api<FamilyDataResult>('/api/family/profile', {
      method: 'PUT',
      body: {
        ...state,
        guestNames: state.guestNames.slice(0, newGuests.value),
        answers: answers(),
        formRevision: form.value?.revision,
      },
    })
    profile.value = result.profile
    loadGuestNames()
    state.healthConsent = false
    const title = firstTime ? 'Dati confermati' : 'Dati salvati'
    const removed = result.cardsRemoved
      ? `Abbiamo tolto ${plural(result.cardsRemoved, 'scheda vuota', 'schede vuote')}.`
      : ''
    if (result.cardsCreated) {
      notifySuccess(
        title,
        `Abbiamo creato ${plural(result.cardsCreated, 'scheda', 'schede')}: completale con i dati di ogni persona. ${removed}`.trim(),
      )
      await navigateTo('/famiglia/membri')
    } else notifySuccess(title, removed || (firstTime ? undefined : 'Vediamo già i dati nuovi.'))
  } catch (error) {
    notifyError(error, 'Dati non salvati')
    if (apiErrorData(error)?.reason === 'form_changed') await reloadQuestions()
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <IcPage title="Dati della famiglia" width="narrow">
    <UAlert
      v-if="profile && !submitted"
      class="mb-8"
      color="info"
      variant="subtle"
      icon="i-lucide-info"
      :title="words('intro').label"
      :description="words('intro').help"
      :ui="{ description: 'whitespace-pre-wrap' }"
    />
    <UAlert
      v-else-if="toAnswer"
      class="mb-8"
      color="warning"
      variant="subtle"
      icon="i-lucide-message-circle-question"
      :title="toAnswer === 1 ? 'C’è una domanda a cui rispondere' : `Ci sono ${toAnswer} domande a cui rispondere`"
      description="Abbiamo cambiato qualche domanda dopo che hai confermato i tuoi dati: le trovi qui sotto, segnate in rosso quando salvi. Rispondi e salva."
    />
    <UAlert
      v-else-if="profile?.formSubmittedAt"
      class="mb-8"
      color="success"
      variant="subtle"
      icon="i-lucide-file-check"
      :title="`Confermati il ${formatDateTime(profile.formSubmittedAt)}`"
      description="Puoi cambiarli quando vuoi: quando salvi, vediamo subito quelli nuovi."
    />

    <UAlert
      v-if="formError"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Le domande non si sono caricate"
      :description="`${apiErrorMessage(formError)}. Ricarica la pagina.`"
    />
    <UForm
      v-else
      :schema="familyDataFieldsSchema"
      :state="state"
      :validate="validate"
      @submit="save"
      @error="focusFirstError"
    >
      <IcSection :title="words('family').label" :description="words('family').help">
        <div class="space-y-5">
          <UFormField
            :label="words('name').label"
            name="name"
            required
            :description="words('name').help"
            :ui="QUESTION_UI"
          >
            <UInput v-model="state.name" class="w-full" />
          </UFormField>
          <UFormField
            :label="words('phone').label"
            name="phone"
            required
            :description="words('phone').help"
            :ui="QUESTION_UI"
          >
            <UInput v-model="state.phone" type="tel" autocomplete="tel" class="w-full" />
          </UFormField>
        </div>
      </IcSection>

      <IcSection :title="words('residence').label" :description="words('residence').help">
        <IcResidenceFields v-model="state" required :texts="residenceWords" />
      </IcSection>

      <IcSection :title="words('composition').label" :description="words('composition').help">
        <div class="space-y-5">
          <template v-for="field in COMPOSITION_GROUPS" :key="field.key">
            <UFormField
              :label="words(field.key).label"
              :description="fieldHelp(field)"
              :ui="QUESTION_UI"
              :name="`composition.${field.key}`"
              required
            >
              <UInputNumber
                v-model="state.composition[field.key]"
                :min="minOf(field.key)"
                :max="MAX_MEMBERS_OF_A_KIND"
                class="w-40"
              />
            </UFormField>
            <div
              v-if="field.key === 'youngWithCondition' && guestCards.length + newGuests"
              class="grid gap-4 border-s-2 border-default ps-4 sm:grid-cols-2"
            >
              <UFormField
                v-for="(card, i) in guestCards"
                :key="card.id"
                :label="guestLabel(i)"
                :name="`guestCardNames.${card.id}`"
                required
              >
                <UInput v-model="state.guestCardNames[card.id]" autocomplete="off" class="w-full" />
              </UFormField>
              <UFormField
                v-for="(_, i) in newGuests"
                :key="i"
                :label="guestLabel(guestCards.length + i)"
                :name="`guestNames.${i}`"
                required
              >
                <UInput v-model="state.guestNames[i]" autocomplete="off" class="w-full" />
              </UFormField>
            </div>
          </template>

          <div v-if="needsConsent" class="space-y-3 rounded-lg border border-default p-4">
            <p class="flex max-w-prose items-start gap-2 text-sm">
              <UIcon name="i-lucide-lock" class="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />
              Che un ragazzo o una ragazza abbia una patologia o una disabilità è un dato sulla salute: nel gestionale
              lo vedono solo la tua famiglia e chi organizza il camp, e non finisce mai nelle email. Lo stesso consenso
              vale per le informazioni sulla salute che scriverai nelle schede dei componenti e per certificati e
              diagnosi: quelle che servono per i pasti arrivano, con il nome, a chi li prepara, e chi vi segue durante
              la sessione riceve solo le indicazioni che servono al suo compito. Puoi ritirarlo quando vuoi dalla pagina
              Componenti: in quel caso cancelliamo questi dati e i certificati e le diagnosi caricati.
            </p>
            <UFormField name="healthConsent">
              <FamiliesHealthConsentCheckbox v-model="state.healthConsent" />
            </UFormField>
          </div>
        </div>
      </IcSection>

      <FamiliesFormQuestions :sections="visible" :fields="fields" />

      <div class="flex justify-end pt-6">
        <UButton
          type="submit"
          :label="submitted ? 'Salva le modifiche' : 'Conferma i dati'"
          :loading="saving"
          class="pointer-coarse:min-h-11"
        />
      </div>
    </UForm>
  </IcPage>
</template>
