<script setup lang="ts">
import type { DocumentDetail, VisibilityResult } from '#shared/types/documents'
import type { ResourceVisibility, StaffResourceMode } from '#shared/utils/constants'
import { plural } from '#shared/utils/format'
import { VISIBILITY_DONE } from '#shared/utils/resources'

// Who sees a resource in «Risorse» (docs/spec.md 3.6): one team, both, or only who it is assigned to; and whether
// they only consult it or have to accept it. Each choice is saved at once; when it asks people (emails) or cancels
// what others still had to answer, a dry run counts them and the confirmation says it first.
const props = defineProps<{ document: DocumentDetail }>()
const emit = defineEmits<{ changed: [] }>()

const api = useApi()
const confirm = useConfirm()
const { options } = useEnums()

const NOBODY = 'nobody'
const visibilityItems = [
  ...options('resourceVisibility').map(({ value, label, description }) => ({ value, label, description })),
  {
    value: NOBODY,
    label: 'Solo a chi la assegno',
    description: 'Non sta nelle «Risorse» di nessuno: la riceve chi scegli con «Assegna», per esempio le famiglie.',
  },
]
const modeItems = options('staffResourceMode').map(({ value, label, description }) => ({ value, label, description }))

const saving = ref(false)
async function change(visibility: ResourceVisibility | null, mode: StaffResourceMode | null) {
  const next = { visibility, mode: visibility && (mode ?? 'consult') }
  if (next.visibility === props.document.visibility && next.mode === props.document.staffResource) return
  const url: string = `/api/admin/documents/${props.document.id}/staff-resource`
  saving.value = true
  try {
    const preview = await api<VisibilityResult>(url, { method: 'PUT', body: { ...next, dryRun: true } })
    if (!(await confirmed(preview))) return
    const result = await api<VisibilityResult>(url, { method: 'PUT', body: next })
    notifySuccess(
      next.visibility ? VISIBILITY_DONE[next.visibility] : 'Ora la vede solo chi la riceve con «Assegna»',
      emailsOffNote(result.asked?.emailsOff) || undefined,
    )
    emit('changed')
  } catch (error) {
    notifyError(error)
  } finally {
    saving.value = false
  }
}

/** Asks when people are asked to accept it, or when somebody no longer has to answer; otherwise there is nothing to say. */
async function confirmed({ asked, cancelled }: VisibilityResult): Promise<boolean> {
  if (!asked && !cancelled) return true
  const emails = asked?.created ?? 0
  const parts: string[] = []
  if (asked) {
    parts.push(
      emails
        ? `La chiediamo a ${plural(emails, 'persona approvata', 'persone approvate')}: ${plural(emails, 'email', 'email')} in partenza.`
        : asked.recipients
          ? 'Le persone approvate l’hanno già: nessuna email.'
          : 'Non c’è ancora nessuna persona approvata: nessuna email.',
      'Chi viene approvato dopo la trova nelle sue risorse.',
    )
  }
  if (cancelled) {
    parts.push(
      cancelled === 1
        ? 'La richiesta ancora aperta di 1 persona che non deve più rispondere viene annullata, senza email.'
        : `Le richieste ancora aperte di ${cancelled} persone che non devono più rispondere vengono annullate, senza email.`,
    )
  }
  return confirm({
    title: asked ? 'Da leggere e accettare?' : 'Cambiare chi la vede?',
    description: parts.join(' '),
    confirmLabel: emails ? `Chiedi e invia ${plural(emails, 'email', 'email')}` : 'Conferma',
    danger: !asked && cancelled > 0,
  })
}

const disabled = computed(() => saving.value || Boolean(props.document.archivedAt))
</script>

<template>
  <IcSection
    title="Chi la vede"
    description="La trovano nella loro pagina «Risorse». Chi la riceve con «Assegna» la vede comunque."
  >
    <div class="grid gap-8 lg:grid-cols-2">
      <URadioGroup
        :model-value="document.visibility ?? NOBODY"
        :items="visibilityItems"
        :disabled="disabled"
        legend="Visibilità"
        :ui="{ legend: 'mb-2 font-semibold' }"
        @update:model-value="
          value => change(value === NOBODY ? null : (value as ResourceVisibility), document.staffResource)
        "
      />
      <URadioGroup
        v-if="document.visibility"
        :model-value="document.staffResource ?? 'consult'"
        :items="modeItems"
        :disabled="disabled"
        legend="Cosa ne fanno"
        :ui="{ legend: 'mb-2 font-semibold' }"
        @update:model-value="value => change(document.visibility, value as StaffResourceMode)"
      />
    </div>
  </IcSection>
</template>
