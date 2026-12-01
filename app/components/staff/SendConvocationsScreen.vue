<script setup lang="ts">
import { sessionName } from '#shared/content/calendar-2027'
import { convocationSendSchema } from '#shared/schemas/convocations'
import type { DeliveryReport } from '#shared/types/communications'
import type { SessionConvocation } from '#shared/types/staff'
import { automaticEmailDefinition, emailFieldsHelp } from '#shared/utils/automatic-emails'
import type { StaffTeam } from '#shared/utils/constants'
import { fullName } from '#shared/utils/format'

// "Invia la convocazione": says who receives it and how many emails leave, takes an optional message.
const props = defineProps<{
  sessionId: string
  sessionTitle: string
  team: StaffTeam
  convocations: SessionConvocation[]
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ sent: [] }>()

const api = useApi()
const { roleName } = useStaffLabels(() => props.team)
const formId = useId()
const state = reactive({ message: '' })
/** What is sent, checked by the form as the server does. */
const input = computed(() => ({
  sessionId: props.sessionId,
  ids: props.convocations.map(convocation => convocation.id),
  message: state.message || null,
}))
const fields = automaticEmailDefinition('staff.convocation').fields
const sending = ref(false)

watch(open, value => {
  if (value) state.message = ''
})

const count = computed(() => props.convocations.length)
/** An example that names the session as the camp numbers them («la sessione 7»). */
const placeholder = computed(() => `Per esempio: Ti aspettiamo al camp per ${sessionName(props.sessionTitle)}.`)
const title = computed(() => (count.value === 1 ? 'Invia la convocazione' : `Invia ${count.value} convocazioni`))
const description = computed(() =>
  count.value === 1
    ? `Partirà 1 email per «${props.sessionTitle}».`
    : `Partiranno ${count.value} email per «${props.sessionTitle}», una per persona.`,
)

async function send() {
  sending.value = true
  try {
    const result = await api<
      { sent: number; skipped: number } & Pick<DeliveryReport, 'failed' | 'queued' | 'disabled'>
    >('/api/admin/convocations/send', {
      method: 'POST',
      body: input.value,
    })
    const notes = [
      result.failed ? `${result.failed} email non recapitate: controlla il registro delle email.` : '',
      result.queued ? `${result.queued} email in coda: partono da sole.` : '',
      emailsOffNote(result.disabled),
    ].filter(Boolean)
    notifySuccess(
      result.sent === 1 ? 'Convocazione registrata' : `${result.sent} convocazioni registrate`,
      notes.join(' ') || undefined,
    )
    open.value = false
    emit('sent')
  } catch (error) {
    notifyError(error, 'Invio non riuscito')
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <IcScreen v-model:open="open" :values="state" :title="title" :description="description">
    <template #body>
      <UForm :id="formId" :schema="convocationSendSchema" :state="input" class="space-y-5" @submit="send">
        <div>
          <p class="text-sm font-semibold text-muted">{{ count === 1 ? 'Destinatario' : 'Destinatari' }}</p>
          <ul class="mt-1 space-y-1">
            <li v-for="convocation in convocations" :key="convocation.id">
              <span class="font-semibold text-highlighted">{{ fullName(convocation) }}</span>
              <span v-if="roleName(convocation.role)" class="text-muted">, {{ roleName(convocation.role) }}</span>
            </li>
          </ul>
        </div>
        <UFormField
          label="Messaggio"
          name="message"
          hint="Facoltativo"
          :help="`Compare nella email e nel gestionale, insieme a sessione, date, luogo e ruolo. ${emailFieldsHelp('staff.convocation')}`"
        >
          <LazyIcRichEditor
            v-model="state.message"
            label="Messaggio"
            :fields="fields"
            :placeholder="placeholder"
            short
          />
        </UFormField>
      </UForm>
    </template>

    <template #footer>
      <IcScreenCancel />
      <UButton
        class="pointer-coarse:min-h-11"
        type="submit"
        :form="formId"
        icon="i-lucide-send"
        :label="title"
        :loading="sending"
      />
    </template>
  </IcScreen>
</template>
