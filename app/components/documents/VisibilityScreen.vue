<script setup lang="ts">
import type { DocumentDetail, VisibilityResult } from '#shared/types/documents'
import type { ResourceVisibility, StaffResourceMode } from '#shared/utils/constants'
import { plural } from '#shared/utils/format'
import { sameContent } from '#shared/utils/plain'
import { VISIBILITY_TEXT } from '#shared/utils/resources'

// Who sees a resource in «Risorse» (docs/spec.md 3.6), from «Cambia» on its page: one team, both, the families, or
// only who it is assigned to; and whether they only consult it or have to accept it. The choices are saved together:
// when that asks people (emails) or cancels what others still had to answer, a dry run counts them and the
// confirmation says it first. v-model:open; emits `changed` after a save, and closes.
const props = defineProps<{ document: DocumentDetail }>()
const open = defineModel<boolean>('open', { default: false })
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
    description: 'Non sta nelle «Risorse» di nessuno: la riceve chi scegli con «Assegna».',
  },
]
const modeItems = options('staffResourceMode').map(({ value, label, description }) => ({ value, label, description }))

const choice = reactive({
  visibility: NOBODY as ResourceVisibility | typeof NOBODY,
  mode: 'consult' as StaffResourceMode,
})
/** Each time it opens, from the resource as it is. */
watch(open, value => {
  if (!value) return
  choice.visibility = props.document.visibility ?? NOBODY
  choice.mode = props.document.staffResource ?? 'consult'
})

const next = computed(() => {
  const visibility = choice.visibility === NOBODY ? null : choice.visibility
  return { visibility, mode: visibility && choice.mode }
})
const othersSeeIt = computed(() => next.value.visibility !== props.document.visibility)
const dirty = computed(() => othersSeeIt.value || next.value.mode !== props.document.staffResource)

const saving = ref(false)
let asking = false
async function save() {
  // Not «saving» until it is confirmed: the button keeps the focus, for when the confirmation is refused.
  if (asking) return
  if (!dirty.value) {
    open.value = false
    return
  }
  asking = true
  const url: string = `/api/admin/documents/${props.document.id}/staff-resource`
  const body = { ...next.value }
  try {
    const preview = await api<VisibilityResult>(url, { method: 'PUT', body: { ...body, dryRun: true } })
    // Changed, or cancelled, while it was counted: what was asked is not what is chosen now.
    if (!dirty.value || !sameContent(body, next.value)) return
    if (!(await confirmed(preview))) return
    saving.value = true
    const result = await api<VisibilityResult>(url, { method: 'PUT', body })
    notifySuccess(done(), outcome(result))
    open.value = false
    emit('changed')
  } catch (error) {
    notifyError(error)
  } finally {
    saving.value = false
    asking = false
  }
}

/** Asks when people are asked to accept it, or when somebody no longer has to answer; otherwise there is nothing to say. */
async function confirmed({ asked, cancelled }: VisibilityResult): Promise<boolean> {
  if (!asked && !cancelled) return true
  const emails = asked?.created ?? 0
  const families = next.value.visibility === 'family'
  const parts: string[] = []
  if (asked) {
    const who = families
      ? plural(emails, 'famiglia', 'famiglie')
      : plural(emails, 'persona approvata', 'persone approvate')
    parts.push(
      emails
        ? `La chiediamo a ${who}: ${plural(emails, 'email', 'email')} in partenza.`
        : asked.recipients
          ? `${families ? 'Le famiglie' : 'Le persone approvate'} l’hanno già: nessuna email.`
          : `Non c’è ancora nessuna ${families ? 'famiglia' : 'persona approvata'}: nessuna email.`,
      `Chi ${families ? 'si registra' : 'viene approvato'} dopo la trova nelle sue risorse.`,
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
    title: asked ? 'Da leggere e accettare?' : othersSeeIt.value ? 'Cambiare chi la vede?' : 'Solo da consultare?',
    description: parts.join(' '),
    confirmLabel: emails ? `Chiedi e invia ${plural(emails, 'email', 'email')}` : 'Conferma',
    danger: !asked && cancelled > 0,
  })
}

const ASKED: Record<StaffResourceMode, string> = {
  accept: 'Ora va letta e accettata',
  consult: 'Ora è solo da consultare',
}
/** What changed, for the toast: who sees it, or only what they do with it. */
function done(): string {
  const { visibility, mode } = next.value
  if (!visibility) return 'Ora la vede solo chi la riceve con «Assegna»'
  return othersSeeIt.value ? VISIBILITY_TEXT[visibility].changed : ASKED[mode!]
}
/** The emails that left and the requests cancelled. */
function outcome({ asked, cancelled }: VisibilityResult): string | undefined {
  const sent = (asked?.created ?? 0) - (asked?.emailsOff ?? 0)
  const parts = [
    sent ? `${sent === 1 ? 'È partita' : 'Sono partite'} ${plural(sent, 'email', 'email')}.` : '',
    emailsOffNote(asked?.emailsOff),
    cancelled
      ? `${cancelled === 1 ? 'Annullata' : 'Annullate'} ${plural(cancelled, 'richiesta ancora aperta', 'richieste ancora aperte')}.`
      : '',
  ]
  return parts.filter(Boolean).join(' ') || undefined
}
</script>

<template>
  <IcScreen
    v-model:open="open"
    title="Chi la vede"
    description="La trovano nella loro pagina «Risorse». Chi la riceve con «Assegna» la vede comunque."
    :values="[choice.visibility, choice.mode]"
  >
    <template #body>
      <div class="grid gap-8 sm:grid-cols-2">
        <URadioGroup
          v-model="choice.visibility"
          :items="visibilityItems"
          legend="Visibilità"
          :ui="{ legend: 'mb-2 font-semibold' }"
        />
        <URadioGroup
          v-if="next.visibility"
          v-model="choice.mode"
          :items="modeItems"
          legend="Cosa ne fanno"
          :ui="{ legend: 'mb-2 font-semibold' }"
        />
      </div>
      <div class="mt-8 flex flex-wrap justify-end gap-2">
        <IcScreenCancel />
        <UButton icon="i-lucide-check" label="Salva" :loading="saving" @click="save" />
      </div>
    </template>
  </IcScreen>
</template>
