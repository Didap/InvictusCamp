<script setup lang="ts">
import { formText, sheetContext } from '#shared/content/forms'
import { HEALTH_SECTION } from '#shared/content/staff-form'
import { residenceForm } from '#shared/schemas/common'
import {
  HEALTH_CONSENT_NEEDED,
  needsHealthConsent,
  sheetMissingText,
  sheetModes,
  staffSheetSchema,
} from '#shared/schemas/staff'
import type {
  StaffHealthDto,
  StaffSheet,
  StaffSheetDto,
  StaffSheetSaved,
  StaffSheetSignature,
} from '#shared/types/staff'
import type { FormAnswers } from '#shared/types/forms'
import { ageOn, isIsoDay, todayIso } from '#shared/utils/dates'
import { formatAge, formatDateTime } from '#shared/utils/format'
import { fitAnswers, formQuestions, normalizeFormAnswers } from '#shared/utils/forms'
import { changedKeys } from '#shared/utils/plain'
import type { FormError } from '@nuxt/ui'
import { focusFirstError } from '~/utils/errors'

// The personal sheet of an approved staff or v-team member (docs/spec.md 3.4): name, email and phone are the
// account's (changed from /account); then the personal data and the questions of the form of their team, which the
// administration builds, the health ones last and under the consent; saved together. Once complete, the PDF of the
// sheet to sign (server/domain/staff-sheets.ts): made again when its data changes; the health data never goes in it.
const api = useApi()
const { data, refresh } = await useApiFetch<StaffSheetDto>('/api/staff/sheet')

const team = data.value?.team ?? 'staff'
const form = computed(() => data.value?.form)
const modes = computed(() => sheetModes(team, form.value ?? { fields: {} }))
const schema = computed(() => staffSheetSchema(modes.value))
/** The words of a fixed field. */
const words = (id: string) => formText(team, form.value?.texts, id)
const today = todayIso()

/** The personal data as the form holds it: '' for an empty text, nothing chosen. */
const sheetForm = (sheet: StaffSheet | undefined) => ({
  birthDate: sheet?.birthDate ?? '',
  birthPlace: sheet?.birthPlace ?? '',
  fiscalCode: sheet?.fiscalCode ?? '',
  ...residenceForm(sheet),
})
// Loaded once: a save updates `data` without overwriting what is being typed.
const state = reactive({ ...sheetForm(data.value?.sheet), consent: false })
const { fields, visible, typed, load, answers, problems } = useFormAnswers({
  key: team,
  sections: () => form.value?.sections ?? [],
  context: () => sheetContext(state),
})
load({ ...data.value?.answers, ...data.value?.health.answers })

const sections = computed(() => visible.value.filter(section => section.id !== HEALTH_SECTION))
const healthSection = computed(() => visible.value.find(section => section.id === HEALTH_SECTION))
const healthQuestions = computed(() => healthSection.value?.questions ?? [])
/** The answers of some questions as they are kept. */
const kept = (given: FormAnswers, questions = healthQuestions.value) =>
  normalizeFormAnswers(fitAnswers(given, questions), questions).answers
const health = computed(() => kept(typed.value))
const storedHealth = computed(() => kept(data.value?.health.answers ?? {}))
const consentAt = computed(() => data.value?.health.consentAt ?? null)
const needsConsent = computed(() => needsHealthConsent(health.value, storedHealth.value))

function validate(): FormError[] {
  const errors = problems()
  if (needsConsent.value && !state.consent) errors.push({ name: 'consent', message: HEALTH_CONSENT_NEEDED })
  return errors
}

const missing = computed(() => data.value?.missing ?? [])
const signature = computed(() => data.value?.signature ?? null)
/** The age counts itself from the date being typed. */
const age = computed(() =>
  isIsoDay(state.birthDate) && state.birthDate <= today
    ? `Hai ${formatAge(ageOn(state.birthDate, today))}.`
    : undefined,
)

const account = computed(() => {
  const a = data.value?.account
  if (!a) return []
  return [
    { label: 'Nome', value: a.firstName },
    { label: 'Cognome', value: a.lastName },
    { label: 'Email', value: a.email },
    { label: 'Telefono', value: a.phone },
  ]
})

/** The sheet without the health data as the server keeps it, to tell a change from a different spelling. */
const signed = (sheet: unknown, given: FormAnswers) =>
  JSON.stringify([schema.value.safeParse(sheet).data, kept(given, formQuestions(sections.value))])
const confirm = useConfirm()
const saving = ref(false)

/** The signature after a save: a new PDF to sign brings the person to «Leggi e firma». */
async function showSignature(next: StaffSheetSignature | null, title: string) {
  const renewed = next?.status === 'pending' && next.id !== signature.value?.id
  // `data` is shallow: a new object, so what reads it sees the change.
  if (data.value) data.value = { ...data.value, signature: next }
  if (!renewed) return notifySuccess(title)
  notifySuccess(title, 'Abbiamo preparato il PDF con i tuoi dati: ora firmalo.')
  await nextTick()
  document.querySelector<HTMLElement>('#firma-scheda a')?.focus()
}

async function save() {
  if (
    signature.value?.status === 'signed' &&
    signed(state, typed.value) !== signed(sheetForm(data.value?.sheet), data.value?.answers ?? {}) &&
    !(await confirm({
      title: 'Dovrai firmare di nuovo la scheda',
      description:
        'Hai già firmato la scheda: con i dati nuovi prepariamo un altro PDF da firmare e ti mandiamo un’email.',
      confirmLabel: 'Salva le modifiche',
    }))
  ) {
    return
  }
  // Health data the person had and the form no longer has: deleted, with the consent.
  if (
    consentAt.value &&
    Object.keys(storedHealth.value).length &&
    !Object.keys(health.value).length &&
    !(await confirm({
      title: 'Cancellare allergie e altre informazioni?',
      description: 'Le informazioni che avevi indicato vengono cancellate e il consenso viene ritirato.',
      confirmLabel: 'Cancella e salva',
      danger: true,
    }))
  ) {
    return
  }
  saving.value = true
  try {
    const body = { ...state, answers: answers(), formRevision: form.value?.revision ?? 0 }
    const { signature: next, ...saved } = await api<StaffSheetSaved>('/api/staff/sheet', { method: 'PUT', body })
    if (data.value) data.value = { ...data.value, ...saved }
    Object.assign(state, sheetForm(saved.sheet), { consent: false })
    load({ ...saved.answers, ...saved.health.answers })
    await showSignature(next, 'Scheda salvata')
  } catch (error) {
    notifyError(error, 'Scheda non salvata')
    // The administration changed the form meanwhile: the new questions, with what was typed.
    if (apiErrorData(error)?.reason === 'form_changed') {
      const before = typed.value
      await refresh()
      load(before)
    }
  } finally {
    saving.value = false
  }
}

/** Withdraws the consent and deletes the health data at once, whatever the rest of the sheet. */
const withdrawing = ref(false)
async function withdraw() {
  const ok = await confirm({
    title: 'Ritirare il consenso?',
    description: 'Allergie, preferenze e le altre informazioni che hai indicato vengono cancellate.',
    confirmLabel: 'Cancella e ritira il consenso',
    danger: true,
  })
  if (!ok) return
  withdrawing.value = true
  try {
    const health = await api<StaffHealthDto>('/api/staff/useful-info', { method: 'DELETE' })
    if (data.value) data.value = { ...data.value, health }
    const ids = changedKeys({}, typed.value)
    load(Object.fromEntries(ids.filter(id => !isHealth(id)).map(id => [id, typed.value[id]!])))
    state.consent = false
    notifySuccess('Consenso ritirato', 'Le informazioni sono state cancellate.')
  } catch (error) {
    notifyError(error, 'Consenso non ritirato')
  } finally {
    withdrawing.value = false
  }
}
const isHealth = (id: string) =>
  !!form.value?.sections.find(section => section.id === HEALTH_SECTION)?.questions.some(question => question.id === id)

/** A complete sheet with no PDF in force: saved before the PDFs came, or archived from the admin pages. */
async function preparePdf() {
  saving.value = true
  try {
    const next = await api<StaffSheetSignature | null>('/api/staff/sheet/document', { method: 'POST' })
    await showSignature(next, 'PDF preparato')
  } catch (error) {
    notifyError(error, 'PDF non preparato')
  } finally {
    saving.value = false
  }
}

/** «Firma la tua scheda»: the PDF to read and sign, or to prepare. */
const signPrompt = computed(() => {
  const style = { class: 'pointer-coarse:min-h-11', color: 'neutral', variant: 'outline' } as const
  const id = signature.value?.id
  return id
    ? {
        description:
          'Abbiamo preparato il PDF con i dati che hai salvato. Leggilo e firmalo: per confermare ti mandiamo un codice via email.',
        action: { ...style, label: 'Leggi e firma', to: `/firma/${id}` },
      }
    : {
        description:
          'Prepariamo il PDF con i dati che hai salvato: poi lo leggi e lo firmi con il codice che ti mandiamo via email.',
        action: { ...style, label: 'Prepara il PDF da firmare', loading: saving.value, onClick: preparePdf },
      }
})

/** The personal data in sight: those asked, with whether they are required. */
const asks = (id: keyof typeof modes.value) => modes.value[id] !== 'off'
const field = (id: 'birthDate' | 'birthPlace' | 'fiscalCode') => {
  const { label, help } = words(id)
  const required = modes.value[id] === 'required'
  return { name: id, label, help, required, hint: required ? undefined : 'Facoltativo' }
}
const anyPersonal = computed(() => Object.values(modes.value).some(mode => mode !== 'off'))
const residenceTexts = computed(() =>
  Object.fromEntries((['address', 'city', 'postalCode', 'region', 'province'] as const).map(id => [id, words(id)])),
)
</script>

<template>
  <IcPage title="Scheda personale" width="narrow">
    <template v-if="data">
      <UAlert
        v-if="missing.length"
        class="mb-8"
        color="warning"
        variant="subtle"
        icon="i-lucide-id-card"
        title="Completa la tua scheda"
        :description="sheetMissingText(missing)"
      />
      <UAlert
        v-else-if="signature?.status !== 'signed'"
        id="firma-scheda"
        class="mb-8"
        color="warning"
        variant="subtle"
        icon="i-lucide-pen-line"
        title="Firma la tua scheda"
        :description="signPrompt.description"
        :actions="[signPrompt.action]"
      />
      <p v-else class="mb-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
        <span class="inline-flex items-center gap-2">
          <IcStatusBadge kind="signatureStatus" value="signed" />
          il {{ formatDateTime(signature.signedAt) }}
        </span>
        <ULink :to="`/firma/${signature.id}`" class="font-semibold text-primary underline">Vedi la copia firmata</ULink>
      </p>

      <IcSection title="I tuoi dati">
        <IcDataList :items="account" :columns="2" />
        <p class="mt-4 text-sm text-muted">
          Nome, cognome e telefono li cambi da
          <ULink to="/account" class="font-semibold text-primary underline">Account</ULink>.
        </p>
      </IcSection>

      <UForm :schema="schema" :state="state" :validate="validate" @submit="save" @error="focusFirstError">
        <IcSection v-if="anyPersonal" :title="words('personal').label" :description="words('personal').help">
          <div class="space-y-5">
            <div v-if="asks('birthDate') || asks('birthPlace')" class="grid gap-5 sm:grid-cols-2">
              <UFormField v-if="asks('birthDate')" v-bind="field('birthDate')" :help="age">
                <UInput v-model="state.birthDate" type="date" :max="today" min="1900-01-01" class="w-full" />
              </UFormField>
              <UFormField v-if="asks('birthPlace')" v-bind="field('birthPlace')">
                <UInput v-model="state.birthPlace" class="w-full" />
              </UFormField>
            </div>
            <UFormField v-if="asks('fiscalCode')" v-bind="field('fiscalCode')">
              <UInput
                v-model="state.fiscalCode"
                maxlength="20"
                autocomplete="off"
                spellcheck="false"
                class="w-full sm:max-w-xs"
                :ui="{ base: 'uppercase' }"
              />
            </UFormField>
            <fieldset v-if="asks('residence')" class="space-y-4">
              <legend class="font-semibold text-highlighted">{{ words('residence').label }}</legend>
              <p v-if="words('residence').help" class="max-w-prose text-sm whitespace-pre-line text-muted">
                {{ words('residence').help }}
              </p>
              <IcResidenceFields v-model="state" :required="modes.residence === 'required'" :texts="residenceTexts" />
            </fieldset>
          </div>
        </IcSection>

        <FamiliesFormQuestions :sections="sections" :fields="fields" />

        <IcSection v-if="healthSection" :title="healthSection.title" :description="healthSection.description">
          <div class="space-y-6">
            <FamiliesFormQuestionField
              v-for="question in healthQuestions"
              :key="question.id"
              :question="question"
              :fields="fields"
            />
            <p v-if="consentAt && !needsConsent" class="flex items-center gap-2 text-sm text-muted">
              <UIcon name="i-lucide-shield-check" class="size-4 shrink-0" aria-hidden="true" />
              Consenso dato il {{ formatDateTime(consentAt) }}.
            </p>
            <UFormField
              v-else
              name="consent"
              :help="
                consentAt ? 'Hai cambiato queste informazioni: per salvarle spunta di nuovo il consenso.' : undefined
              "
            >
              <UCheckbox
                v-model="state.consent"
                label="Acconsento al trattamento di questi dati per organizzare il camp"
                description="Allergie, intolleranze e le altre informazioni possono essere dati sulla salute: li usiamo solo per organizzare i pasti e la tua partecipazione al camp. Senza consenso non li salviamo."
              />
            </UFormField>
            <UButton
              v-if="consentAt"
              label="Cancella queste informazioni e ritira il consenso"
              color="error"
              variant="ghost"
              :loading="withdrawing"
              class="-ms-2.5 pointer-coarse:min-h-11"
              @click="withdraw"
            />
          </div>
        </IcSection>

        <div class="flex justify-end">
          <UButton type="submit" label="Salva la scheda" :loading="saving" class="pointer-coarse:min-h-11" />
        </div>
      </UForm>
    </template>
  </IcPage>
</template>
