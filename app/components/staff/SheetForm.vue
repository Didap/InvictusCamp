<script setup lang="ts">
import { formText, reservedIds, sheetContext } from '#shared/content/forms'
import { HEALTH_SECTION, openSections } from '#shared/content/staff-form'
import { residenceForm } from '#shared/schemas/common'
import {
  HEALTH_CONSENT_NEEDED,
  STAFF_DOCUMENT_TYPES,
  needsHealthConsent,
  sheetMissingText,
  sheetModes,
  staffSheetSchema,
} from '#shared/schemas/staff'
import type { StaffSheet, StaffSheetDto, StaffSheetSaved, StaffSheetSignature } from '#shared/types/staff'
import type { FormAnswers } from '#shared/types/forms'
import { ageOn, isIsoDay, todayIso } from '#shared/utils/dates'
import { formatAge, formatDateTime } from '#shared/utils/format'
import { formQuestions, isAnswered, keptAnswers } from '#shared/utils/forms'
import { sameContent } from '#shared/utils/plain'
import type { FormError } from '@nuxt/ui'
import { focusFirstError } from '~/utils/errors'
import type { FormFiles } from '~/utils/form-answers'

// The personal sheet of a staff or v-team member (docs/spec.md 3.4), for the form of one team: keyed by it, the page
// starts again when the administration moves the person. Name, email and phone are the account's (changed from
// /account); then the personal data and the questions of the form, the health ones last and under the consent; saved
// together. `sheet` is where it starts from, `reload` reads it again.
const props = defineProps<{ sheet: StaffSheetDto; reload: () => Promise<StaffSheetDto | undefined> }>()
const data = shallowRef(props.sheet)

const api = useApi()
const { team } = data.value
const form = computed(() => data.value.form)
const modes = computed(() => sheetModes(team, form.value))
const schema = computed(() => staffSheetSchema(modes.value))
/** The words of a fixed field. */
const words = (id: string) => formText(team, form.value.texts, id)
const today = todayIso()

/** The personal data as the form holds it: '' for an empty text, nothing chosen. */
const sheetForm = (sheet: StaffSheet) => ({
  birthDate: sheet.birthDate ?? '',
  birthPlace: sheet.birthPlace ?? '',
  fiscalCode: sheet.fiscalCode ?? '',
  ...residenceForm(sheet),
})
const storedAnswers = (): FormAnswers => ({ ...data.value.answers, ...data.value.health.answers })
// Loaded once: a save updates `data` without overwriting what is being typed.
const state = reactive({ ...sheetForm(data.value.sheet), consent: false })
/** What was loaded, to tell what the person changed since. */
let loaded = { sheet: sheetForm(data.value.sheet), answers: storedAnswers() }
const { fields, visible, typed, load, answers, problems } = useFormAnswers({
  sections: () => form.value.sections,
  context: () => sheetContext(team, form.value.fields, state),
})
load(loaded.answers)

const sections = computed(() => openSections(visible.value))
/** The file questions: PDF only, like the other documents of the staff; the files of the answers saved, and uploaded. */
const files = reactive<FormFiles>({
  endpoint: '/api/staff/sheet/file',
  accept: STAFF_DOCUMENT_TYPES.join(','),
  description: 'PDF, fino a 15 MB',
  known: { ...data.value.files },
})
watch(
  () => data.value.files,
  saved => Object.assign(files.known, saved),
)
const healthSection = computed(() => visible.value.find(section => section.id === HEALTH_SECTION))
const healthQuestions = computed(() => healthSection.value?.questions ?? [])
const health = computed(() => keptAnswers(typed.value, healthQuestions.value))
const storedHealth = computed(() => keptAnswers(data.value.health.answers, healthQuestions.value))
const consentAt = computed(() => data.value.health.consentAt)
const needsConsent = computed(() => needsHealthConsent(health.value, storedHealth.value))

function validate(): FormError[] {
  const errors = problems()
  if (needsConsent.value && !state.consent) errors.push({ name: 'consent', message: HEALTH_CONSENT_NEEDED })
  return errors
}

const missing = computed(() => data.value.missing)
const signature = computed(() => data.value.signature)
/** The age counts itself from the date being typed. */
const age = computed(() =>
  isIsoDay(state.birthDate) && state.birthDate <= today
    ? `Hai ${formatAge(ageOn(state.birthDate, today))}.`
    : undefined,
)

const account = computed(() => {
  const a = data.value.account
  return [
    { label: 'Nome', value: a.firstName },
    { label: 'Cognome', value: a.lastName },
    { label: 'Email', value: a.email },
    { label: 'Telefono', value: a.phone },
  ]
})

/** The sheet without the health data as the server keeps it, to tell a change from a different spelling. */
const signed = (sheet: unknown, given: FormAnswers) => [
  schema.value.safeParse(sheet).data,
  keptAnswers(given, formQuestions(openSections(form.value.sections))),
]
const confirm = useConfirm()
const saving = ref(false)

/** The signature after a save: a new PDF to sign brings the person to «Leggi e firma». */
async function showSignature(next: StaffSheetSignature | null, title: string) {
  const renewed = next?.status === 'pending' && next.id !== signature.value?.id
  data.value = { ...data.value, signature: next }
  if (!renewed) return notifySuccess(title)
  notifySuccess(title, 'Abbiamo preparato il PDF con i tuoi dati: ora firmalo.')
  await nextTick()
  document.querySelector<HTMLElement>('#firma-scheda a')?.focus()
}

async function save() {
  if (
    signature.value?.status === 'signed' &&
    !sameContent(signed(state, answers()), signed(sheetForm(data.value.sheet), data.value.answers)) &&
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
    const body = {
      ...state,
      answers: answers(),
      formRevision: form.value.revision,
      version: data.value.version,
    }
    const { signature: next, ...saved } = await api<StaffSheetSaved>('/api/staff/sheet', { method: 'PUT', body })
    data.value = { ...data.value, ...saved }
    startAgain()
    await showSignature(next, 'Scheda salvata')
  } catch (error) {
    notifyError(error, 'Scheda non salvata')
    const reason = apiErrorData(error)?.reason
    if (reason === 'form_changed' || reason === 'sheet_changed') await catchUp()
  } finally {
    saving.value = false
  }
}

/** The page as saved, nothing typed. */
function startAgain() {
  loaded = { sheet: sheetForm(data.value.sheet), answers: storedAnswers() }
  Object.assign(state, loaded.sheet, { consent: false })
  load(loaded.answers)
}

/**
 * The form or the sheet changed meanwhile (the administration, another window): what was typed here stays, the rest is
 * as it is saved now.
 */
async function catchUp() {
  const before = loaded
  const here = { sheet: { ...state }, answers: typed.value }
  const now = await props.reload()
  // Another team, another form: the page starts again.
  if (now?.team !== team) return
  data.value = now
  loaded = { sheet: sheetForm(data.value.sheet), answers: storedAnswers() }
  const changed = (a: unknown, b: unknown) => JSON.stringify(a ?? '') !== JSON.stringify(b ?? '')
  for (const key of Object.keys(loaded.sheet) as (keyof typeof loaded.sheet)[]) {
    if (!changed(here.sheet[key], before.sheet[key])) Object.assign(state, { [key]: loaded.sheet[key] })
  }
  const given = (value: FormAnswers[string] | undefined) => (isAnswered(value) ? value : undefined)
  const typedHere = Object.entries(here.answers).filter(([id, value]) =>
    changed(given(value), given(before.answers[id])),
  )
  load({ ...loaded.answers, ...Object.fromEntries(typedHere) })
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
    const { health, version } = await api<StaffSheetSaved>('/api/staff/useful-info', { method: 'DELETE' })
    data.value = { ...data.value, health, version }
    // What is being typed elsewhere in the sheet stays.
    loaded = { ...loaded, answers: storedAnswers() }
    load(Object.fromEntries(Object.entries(typed.value).filter(([id]) => !isHealth(id))))
    state.consent = false
    notifySuccess('Consenso ritirato', 'Le informazioni sono state cancellate.')
  } catch (error) {
    notifyError(error, 'Consenso non ritirato')
  } finally {
    withdrawing.value = false
  }
}
const isHealth = (id: string) => reservedIds(team, form.value.sections).has(id)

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
  <div>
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

      <FamiliesFormQuestions :sections="sections" :fields="fields" :files="files" />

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
              description="Allergie, intolleranze e le altre informazioni possono essere dati sulla salute: li usiamo solo per organizzare i pasti e la tua partecipazione al camp. Restano riservati, ma sono indispensabili. Senza consenso non li salviamo, e se hai allergie o intolleranze non possiamo inserirti in una sessione. Puoi ritirarlo quando vuoi da questa pagina: in quel caso li cancelliamo."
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
  </div>
</template>
