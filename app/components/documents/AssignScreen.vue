<script setup lang="ts">
import type { AssignResult, AssignTarget, AssignTargetType, DocumentOptions } from '#shared/types/documents'
import { VISIBLE_TEAMS, enumLabel, type StaffTeam } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { formatDayRange, plural } from '#shared/utils/format'

// Assigns a resource (docs/spec.md 3.6): to chosen people, all families, all approved staff (one team or both), the
// families or the staff of a session; optional due date. Of a resource one team sees, the staff is that team. The
// numbers come from a dry run, and the confirmation says how many emails leave. Fixed parts: `documentId` (the page of
// a resource), `userIds` (an account page), `sessionId` (the Risorse tab of a session: its families or its staff only).
const props = defineProps<{
  documentId?: string
  userIds?: string[]
  /** Who `userIds` are, for the sentence of the screen. */
  peopleLabel?: string
  sessionId?: string
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ assigned: [result: AssignResult] }>()

const api = useApi()
const confirm = useConfirm()
const { data: options, refresh: refreshOptions } = useApiFetch<DocumentOptions>('/api/admin/documents/options', {
  key: 'document-options',
  lazy: true,
})

/** The targets of the areas (docs/spec.md 3.18, §11): Famiglie the families, V-team its v-team. */
const { has, general } = useAdminAreas()

/** A target, or the staff of one team. */
type TargetChoice = AssignTargetType | `staff:${StaffTeam}`
const state = reactive({
  documentId: '',
  type: 'users' as TargetChoice,
  userIds: [] as string[],
  sessionId: '',
  dueDate: '',
})
const preview = ref<AssignResult | null>(null)
const previewError = ref('')
const previewing = ref(false)
const saving = ref(false)
const documentError = ref('')
// The search of a list would take the id of its field, which its button has already.
const documentSearch = { id: useId(), placeholder: 'Cerca una risorsa' }
const peopleSearch = { id: useId(), placeholder: 'Cerca per nome, famiglia o email' }

watch(
  open,
  value => {
    if (!value) return
    refreshOptions()
    Object.assign(state, {
      documentId: '',
      type: props.sessionId ? 'session_families' : 'users',
      userIds: [],
      sessionId: props.sessionId ?? '',
      dueDate: '',
    })
    preview.value = null
    previewError.value = ''
    documentError.value = ''
  },
  { immediate: true },
)

const documentId = computed(() => props.documentId ?? state.documentId)
const chosenDocument = computed(() => options.value?.documents.find(d => d.id === documentId.value))
const fixedPeople = computed(() => {
  if (props.peopleLabel || !props.userIds) return props.peopleLabel
  const person = props.userIds.length === 1 ? options.value?.people.find(p => p.id === props.userIds![0]) : undefined
  return person ? (person.familyName ? `${person.familyName} (${person.name})` : person.name) : undefined
})
const verb = computed(() => (chosenDocument.value?.requiresSignature === false ? 'leggere' : 'firmare'))

const target = computed<AssignTarget | null>(() => {
  if (props.userIds) return { type: 'users', userIds: props.userIds }
  switch (state.type) {
    case 'users':
      return state.userIds.length ? { type: 'users', userIds: state.userIds } : null
    case 'all_families':
      return { type: 'all_families' }
    case 'all_staff':
      return { type: 'all_staff' }
    case 'staff:staff':
      return { type: 'all_staff', teams: ['staff'] }
    case 'staff:volunteer':
      return { type: 'all_staff', teams: ['volunteer'] }
    case 'session_staff':
      // Out of the general area, the v-team of the session, named as such.
      if (!state.sessionId) return null
      return general.value
        ? { type: 'session_staff', sessionId: state.sessionId }
        : { type: 'session_staff', sessionId: state.sessionId, teams: ['volunteer'] }
    default:
      return state.sessionId ? { type: state.type, sessionId: state.sessionId } : null
  }
})

const typeItems = computed(() => {
  const session = [
    {
      value: 'session_families',
      label: props.sessionId ? 'Le famiglie della sessione' : 'Le famiglie di una sessione',
      description: 'Le titolari invitate o che hanno confermato.',
    },
    {
      value: 'session_staff',
      // Out of the general area it is the v-team of the session, and says so.
      label: general.value
        ? props.sessionId
          ? 'Lo staff della sessione'
          : 'Lo staff di una sessione'
        : props.sessionId
          ? 'Il v-team della sessione'
          : 'Il v-team di una sessione',
      description: 'Chi ha accettato la convocazione.',
    },
    // Of a resource of the families there is no staff to choose.
  ].filter(({ value }) => (value === 'session_families' ? has('family') : staffItems.value.length && has('volunteer')))
  if (props.sessionId) return session
  return [
    { value: 'users', label: 'Persone scelte', description: 'Famiglie o membri dello staff, uno per uno.' },
    ...(has('family')
      ? [{ value: 'all_families', label: 'Tutte le famiglie', description: 'Ogni account famiglia attivo.' }]
      : []),
    ...staffItems.value,
    ...session,
  ]
})

/** The staff to choose: both teams and each alone, or only the team that sees the resource. */
const staffItems = computed(() => {
  const teams = chosenDocument.value?.visibility ? VISIBLE_TEAMS[chosenDocument.value.visibility] : null
  const approved = 'Chi ha la candidatura approvata.'
  return (
    [
      { value: 'all_staff', label: 'Staff e v-team', description: approved, team: null },
      { value: 'staff:staff', label: 'Solo lo staff', description: approved, team: 'staff' as const },
      {
        value: 'staff:volunteer',
        label: 'Solo il v-team (volontari)',
        description: approved,
        team: 'volunteer' as const,
      },
    ]
      .filter(item => !teams || (item.team ? teams.includes(item.team) : teams.length > 1))
      // V-team assigns to its v-team alone.
      .filter(item => general.value || (has('volunteer') && item.team === 'volunteer'))
  )
})
// Another resource may not offer what was chosen for the one before.
watch(typeItems, items => {
  if (!items.some(item => item.value === state.type)) state.type = items[0]!.value as TargetChoice
})

const documentItems = computed(() =>
  [...(options.value?.documents ?? [])]
    .sort((a, b) => Number(b.sessionId === props.sessionId) - Number(a.sessionId === props.sessionId))
    .map(d => ({
      label: d.title,
      value: d.id,
      description: `${enumLabel('documentFormat', d.format)} · ${d.requiresSignature ? 'Da firmare' : 'Da leggere'}`,
    })),
)
const peopleItems = computed(() =>
  (options.value?.people ?? []).map(p => ({
    label: p.familyName ? `${p.familyName} (${p.name})` : p.name,
    value: p.id,
    description: `${enumLabel('userRole', p.role)}, ${p.email}`,
  })),
)
const sessionItems = computed(() =>
  (options.value?.sessions ?? []).map(s => ({
    label: `${s.title} (${formatDayRange(s.startDate, s.endDate)})`,
    value: s.id,
  })),
)

async function refreshPreview() {
  previewError.value = ''
  if (!open.value || !documentId.value || !target.value) {
    preview.value = null
    return
  }
  previewing.value = true
  try {
    preview.value = await api<AssignResult>(`/api/admin/documents/${documentId.value}/assign`, {
      method: 'POST',
      body: { target: target.value, dryRun: true },
    })
  } catch (error) {
    preview.value = null
    previewError.value = apiErrorMessage(error)
  } finally {
    previewing.value = false
  }
}
watchDebounced([target, documentId, open], refreshPreview, { debounce: 250, deep: true, immediate: true })

const summary = computed(() => {
  const p = preview.value
  if (!p) return ''
  if (!p.recipients) {
    return props.userIds
      ? 'L’account non è attivo: potrà ricevere risorse quando avrà scelto la password o sarà ripristinato.'
      : 'Nessuna persona corrisponde a questa scelta.'
  }
  if (!p.created) {
    return p.recipients === 1
      ? 'Ha già la risorsa: non parte nessuna email.'
      : `${p.recipients} persone, e tutte hanno già la risorsa: non parte nessuna email.`
  }
  const parts = [plural(p.recipients, 'persona', 'persone')]
  if (p.alreadyAssigned) {
    parts.push(
      p.alreadyAssigned === 1
        ? '1 ha già la risorsa e non riceve nulla'
        : `${p.alreadyAssigned} l’hanno già e non ricevono nulla`,
    )
  }
  return `${parts.join(', ')}. ${p.created === 1 ? 'Partirà 1 email' : `Partiranno ${p.created} email`}.`
})

async function submit() {
  documentError.value = documentId.value ? '' : 'Scegli la risorsa da assegnare'
  // Busy from the first click, the confirmation included: a double click asks once.
  if (!documentId.value || !target.value || saving.value) return
  saving.value = true
  try {
    await refreshPreview()
    const count = preview.value?.created ?? 0
    if (!count) return
    const ok = await confirm({
      title: 'Assegnare la risorsa?',
      description: `${count === 1 ? 'Partirà 1 email' : `Partiranno ${count} email`} con il link per ${verb.value} «${chosenDocument.value?.title ?? 'la risorsa'}».`,
      confirmLabel: count === 1 ? 'Invia 1 email' : `Invia ${count} email`,
    })
    if (!ok) return
    const result = await api<AssignResult>(`/api/admin/documents/${documentId.value}/assign`, {
      method: 'POST',
      body: { target: target.value, dueDate: state.dueDate || null },
    })
    const sent = result.created - (result.emailsOff ?? 0)
    notifySuccess(
      'Risorsa assegnata',
      [sent === 1 ? 'È partita 1 email.' : sent ? `Sono partite ${sent} email.` : '', emailsOffNote(result.emailsOff)]
        .filter(Boolean)
        .join(' ') || undefined,
    )
    emit('assigned', result)
    open.value = false
  } catch (error) {
    notifyError(error, 'Assegnazione non riuscita')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <IcScreen
    v-model:open="open"
    :values="[state.documentId, state.userIds, state.sessionId, state.dueDate]"
    title="Assegna la risorsa"
    :description="
      userIds
        ? `Scegli la risorsa che ${fixedPeople ?? 'questa persona'} deve firmare o leggere.`
        : 'Scegli chi deve firmarla o leggerla. Ognuno riceve un’email con il link.'
    "
  >
    <template #body>
      <form class="space-y-5" @submit.prevent="submit">
        <UFormField v-if="!props.documentId" label="Risorsa" :error="documentError || undefined" required>
          <USelectMenu
            v-model="state.documentId"
            :items="documentItems"
            value-key="value"
            placeholder="Scegli una risorsa"
            :search-input="documentSearch"
            class="w-full"
          />
          <template v-if="!documentItems.length && options" #help>
            Non ci sono risorse in uso: aggiungine una dalla pagina Risorse.
          </template>
        </UFormField>

        <UFormField v-if="!userIds" label="A chi" required>
          <URadioGroup v-model="state.type" :items="typeItems" variant="card" class="w-full" />
        </UFormField>

        <UFormField v-if="!userIds && state.type === 'users'" label="Persone" required>
          <USelectMenu
            v-model="state.userIds"
            :items="peopleItems"
            value-key="value"
            multiple
            :filter-fields="['label', 'description']"
            placeholder="Cerca per nome, famiglia o email"
            :search-input="peopleSearch"
            class="w-full"
          />
        </UFormField>

        <UFormField
          v-if="!userIds && !sessionId && (state.type === 'session_families' || state.type === 'session_staff')"
          label="Sessione"
          required
        >
          <USelect v-model="state.sessionId" :items="sessionItems" placeholder="Scegli una sessione" class="w-full" />
        </UFormField>

        <UFormField
          :label="`Da ${verb} entro`"
          hint="Facoltativa"
          help="La data compare nell’email e nella pagina di firma."
        >
          <UInput v-model="state.dueDate" type="date" :min="todayIso()" class="w-full sm:w-56" />
        </UFormField>

        <p
          v-if="previewing || summary || previewError"
          class="flex items-start gap-2 rounded-md bg-muted px-3 py-2.5 text-sm"
          :class="previewError ? 'text-error' : 'text-default'"
          aria-live="polite"
        >
          <UIcon
            :name="previewError ? 'i-lucide-circle-alert' : 'i-lucide-mail'"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>{{ previewError || (previewing && !summary ? 'Conto i destinatari' : summary) }}</span>
        </p>

        <div class="flex flex-wrap justify-end gap-2 pt-2">
          <IcScreenCancel />
          <UButton
            type="submit"
            icon="i-lucide-send"
            :loading="saving"
            :disabled="!target || !documentId || !preview?.created"
            :label="
              preview?.created
                ? `Assegna e invia ${preview.created === 1 ? '1 email' : `${preview.created} email`}`
                : 'Assegna'
            "
          />
        </div>
      </form>
    </template>
  </IcScreen>
</template>
