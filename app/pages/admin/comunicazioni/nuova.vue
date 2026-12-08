<script setup lang="ts">
import { personAreasOf, teamsOfAreas } from '#shared/utils/admin-areas'
import {
  AUDIENCE_TYPES,
  audienceFromDraft,
  audienceSessionId,
  communicationSchema,
  draftFromAudience,
  emptyAudienceDraft,
  isEmptyAudience,
  type AudienceDraft,
} from '#shared/schemas/communications'
import type {
  AudienceSummary,
  CommunicationDetail,
  CommunicationOptions,
  CommunicationSendResult,
  EmailQuotaSummary,
  EmailPreview,
  MessageTemplate,
} from '#shared/types/communications'
import { CONTACT_KINDS, EMAIL_ORDINARY_LIMIT, STAFF_TEAMS, type DocumentArea } from '#shared/utils/constants'
import { TEAM_SLUG } from '#shared/utils/routes'
import { plural } from '#shared/utils/format'
import {
  fillMessageFields,
  MESSAGE_FIELDS,
  MESSAGE_FIELDS_HELP,
  messageFieldValues,
} from '#shared/utils/message-fields'
import { richTextChecked, richTextContent } from '#shared/utils/rich-text'

// The composer (docs/spec.md, 3.7): audience, live count of the recipients, subject and formatted
// text, the email previewed by the real template, confirmation with the number of emails, send.
// Opened with ?groupIds=, ?kinds= or ?contactIds= (from the «Anagrafica»), ?audience=session_families&sessionId=…,
// ?audience=session_staff&sessionId=…[&team=staff|v-team], ?userIds=id1,id2 (the "Scrivi" buttons of the pages of
// families and staff), ?bozza=<id> (a saved draft) or
// ?modello=<id> (a saved template, from the Modelli tab).
const route = useRoute()
const router = useRouter()
const api = useApi()
const confirm = useConfirm()
const toast = useToast()
const warn = (title: string) => toast.add({ title, color: 'warning', icon: 'i-lucide-circle-alert' })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const queryText = (key: string) => (typeof route.query[key] === 'string' ? (route.query[key] as string) : '')

const queryList = (key: string) => [...new Set(queryText(key).split(',').filter(Boolean))]
const queryIds = (key: string) => queryList(key).filter(id => UUID.test(id))

function prefilled(): AudienceDraft {
  const userIds = queryIds('userIds')
  if (userIds.length) return { ...emptyAudienceDraft('users'), userIds }
  // «Scrivi agli interessati» of a training (Formazione).
  if (queryText('audience') === 'training' && UUID.test(queryText('optionId'))) {
    return { ...emptyAudienceDraft('training'), optionId: queryText('optionId') }
  }
  const draft = emptyAudienceDraft(AUDIENCE_TYPES.find(value => value === queryText('audience')))
  draft.groupIds = queryIds('groupIds')
  draft.contactKinds = CONTACT_KINDS.filter(kind => queryList('kinds').includes(kind))
  draft.contactIds = queryIds('contactIds')
  if (UUID.test(queryText('sessionId'))) draft.sessionId = queryText('sessionId')
  const team = STAFF_TEAMS.find(value => TEAM_SLUG[value] === queryText('team'))
  if (team) draft.staffTeams = [team]
  return draft
}

const draftId = ref(UUID.test(queryText('bozza')) ? queryText('bozza') : null)
const audienceDraft = ref<AudienceDraft>(prefilled())
const state = reactive({ subject: '', body: '', audience: computed(() => audienceFromDraft(audienceDraft.value)) })

const { areas, has, general } = useAdminAreas()
const [{ data: options }, { data: templates }] = await Promise.all([
  // Formazione writes to no session: it needs no options.
  useApiFetch<CommunicationOptions>('/api/admin/communications/options', {
    immediate: has('family', 'volunteer'),
  }),
  useApiFetch<MessageTemplate[]>('/api/admin/message-templates'),
])

if (draftId.value) {
  try {
    const saved = await api<CommunicationDetail>(`/api/admin/communications/${draftId.value}`)
    if (saved.sentAt) {
      await navigateTo(`/admin/comunicazioni/${saved.id}`, { replace: true })
    } else {
      state.subject = saved.subject
      state.body = saved.body
      audienceDraft.value = draftFromAudience(saved.audience)
    }
  } catch (error) {
    notifyError(error, 'Bozza non trovata')
    draftId.value = null
  }
}

/** Single accounts only when the message was opened from their page. */
const fromPeople = audienceDraft.value.type === 'users'
/**
 * Who each area writes to (docs/spec.md 3.18, §9.1): Famiglie the families (of a session, or the contacts of type
 * Famiglia), V-team its v-team (of a session, or the contacts of type V-team), Formazione one person or who is
 * interested in a training. The server checks it again at every saving and sending.
 */
const allowedType: Record<(typeof AUDIENCE_TYPES)[number], boolean> = {
  contacts: has('family', 'volunteer'),
  session_families: has('family'),
  session_staff: has('volunteer'),
  users: fromPeople,
}
const audienceTypes = [
  ...AUDIENCE_TYPES.filter(type => allowedType[type]),
  ...(audienceDraft.value.type === 'training' ? (['training'] as const) : []),
]
/** Out of the general area, the kinds of the Anagrafica and the team of a session the area writes to: its people. */
const contactKinds = general.value
  ? undefined
  : CONTACT_KINDS.filter(kind => personAreasOf(areas.value)?.includes(kind as DocumentArea))
const staffTeams = general.value ? undefined : teamsOfAreas(areas.value)

// ─── Template ──────────────────────────────────────────────────────────────────────────────────────
/** Writes the template's subject and body in, after asking when that replaces what is written. */
async function applyTemplate(template: MessageTemplate) {
  const written = state.subject.trim() || richTextContent(state.body).trim()
  const same = state.subject === template.subject && state.body === template.body
  if (written && !same) {
    const ok = await confirm({
      title: 'Sostituisci oggetto e testo?',
      description: `Quello che hai scritto lascia il posto al modello «${template.name}». Nessuna email parte.`,
      confirmLabel: 'Usa il modello',
    })
    if (!ok) return
  }
  state.subject = template.subject
  state.body = template.body
}
const templateItems = computed(() =>
  (templates.value ?? []).map(template => ({ label: template.name, onSelect: () => applyTemplate(template) })),
)
if (!draftId.value && UUID.test(queryText('modello'))) {
  const template = templates.value?.find(t => t.id === queryText('modello'))
  if (template) await applyTemplate(template)
  else warn('Modello non trovato: forse è stato eliminato.')
}

// ─── Live count ────────────────────────────────────────────────────────────────────────────────────
const summary = ref<AudienceSummary | null>(null)
const counting = ref(false)
/** What is still missing before the audience can be counted. */
const missing = computed(() => {
  const audience = state.audience
  if ((audience.type === 'session_families' || audience.type === 'session_staff') && !audience.sessionId) {
    return 'Scegli la sessione per vedere quante persone ricevono il messaggio.'
  }
  if (!isEmptyAudience(audience)) return null
  return audience.type === 'contacts'
    ? 'Scegli almeno un gruppo, un tipo o un contatto.'
    : 'Non è rimasto nessuno: scegli dall’anagrafica.'
})
/** To contacts: the email has its link to unsubscribe and leaves after the others. */
const mailing = computed(() => state.audience.type === 'contacts')
let countRequest = 0
/** Counts the audience chosen now and returns its summary (null when it cannot be counted); the last call shows. */
async function refreshSummary(): Promise<AudienceSummary | null> {
  const request = ++countRequest
  const audience = state.audience
  if (missing.value) {
    summary.value = null
    counting.value = false
    return null
  }
  counting.value = true
  try {
    const result = await api<AudienceSummary>('/api/admin/communications/audience', {
      method: 'POST',
      body: { audience },
    })
    if (request === countRequest) summary.value = result
    return result
  } catch (error) {
    if (request === countRequest) summary.value = null
    notifyError(error, 'Conteggio non riuscito')
    return null
  } finally {
    if (request === countRequest) counting.value = false
  }
}
watchDebounced(() => JSON.stringify(state.audience), refreshSummary, { debounce: 300, immediate: true })

// ─── Preview ───────────────────────────────────────────────────────────────────────────────────────
const chosenSession = computed(
  () => options.value?.sessions.find(session => session.id === audienceSessionId(state.audience)) ?? null,
)
const firstRecipient = computed(() => summary.value?.recipients[0])
/** What {nome}, {sessione} and {date} become for the first recipient. */
const fieldValues = computed(() => messageFieldValues(firstRecipient.value?.firstName, chosenSession.value))
/** Contacts without a name, when the message uses it: their email goes without. */
const unnamed = computed(() =>
  `${state.subject} ${richTextChecked(state.body)}`.includes('{nome}')
    ? (summary.value?.recipients.filter(person => !person.firstName).length ?? 0)
    : 0,
)
const preview = ref<EmailPreview | null>(null)
let previewRequest = 0
watchDebounced(
  [() => state.subject, () => state.body, fieldValues, mailing] as const,
  async ([subject, body, values, toContacts]) => {
    const request = ++previewRequest
    try {
      const result = await api<EmailPreview>('/api/admin/communications/preview', {
        method: 'POST',
        body: { subject: subject.slice(0, 200), body, values, mailing: toContacts },
      })
      if (request === previewRequest) preview.value = result
    } catch {
      // The preview keeps the last good render; the form says what is wrong.
    }
  },
  { debounce: 500, immediate: true },
)

// ─── Save and send ─────────────────────────────────────────────────────────────────────────────────
const sending = ref(false)
const saving = ref(false)
const count = computed(() => summary.value?.count ?? 0)

async function send() {
  if (sending.value) return
  // The confirmation counts the audience as it is now, and exactly that message leaves.
  const message = { subject: state.subject, body: state.body, audience: state.audience }
  sending.value = true
  try {
    const fresh = await refreshSummary()
    if (!fresh) {
      // Something is missing, or the count failed and has already said so.
      if (missing.value) warn(missing.value)
      return
    }
    if (!fresh.count) {
      warn('Nessun destinatario: nessuno che possa ricevere email corrisponde alla scelta.')
      return
    }
    const emails = plural(fresh.count, 'email', 'email')
    const names = fresh.recipients.map(person => person.name || person.email)
    const who = names.length <= 3 ? names.join(', ') : fresh.label
    const quota = await api<EmailQuotaSummary>('/api/admin/email-log/quota')
    // Messages to contacts always wait for 23:59; the others leave at once while the day has room for them.
    const leavingNow = mailing.value ? 0 : Math.min(fresh.count, quota.ordinaryLeft)
    const waiting = fresh.count - leavingNow
    const limit = mailing.value
      ? 'I messaggi ai contatti aspettano la notte'
      : `Di giorno ne partono al massimo ${EMAIL_ORDINARY_LIMIT}, le altre restano per i link di accesso`
    const limitNote = waiting
      ? ` ${limit}: ${leavingNow ? `${leavingNow} subito, ` : ''}${waiting} in coda, che partono dalle 23:59 con le email avanzate dalla giornata e, quelle che non trovano posto, le notti seguenti.`
      : ''
    const ok = await confirm({
      title: `Invierai ${emails}`,
      description: `Destinatari: ${who}. ${fresh.count === 1 ? 'Riceve' : 'Ognuno riceve'} «${fillMessageFields(state.subject, messageFieldValues(fresh.recipients[0]?.firstName, chosenSession.value)).trim()}» al proprio indirizzo.${limitNote} Dopo l’invio il messaggio non si può ritirare.`,
      confirmLabel: `Invia ${emails}`,
    })
    if (!ok) return
    const result = await api<CommunicationSendResult>(
      draftId.value ? `/api/admin/communications/${draftId.value}/send` : '/api/admin/communications',
      { method: 'POST', body: message },
    )
    const outcome = deliveryOutcome(result)
    notifySuccess('Messaggio inviato', outcome)
    await navigateTo(`/admin/comunicazioni/${result.id}`)
  } catch (error) {
    notifyError(error, 'Invio non riuscito')
  } finally {
    sending.value = false
  }
}

async function saveDraft() {
  if (!state.subject.trim()) {
    warn('Scrivi almeno l’oggetto per salvare la bozza.')
    return
  }
  saving.value = true
  try {
    const body = { subject: state.subject, body: state.body, audience: state.audience }
    if (draftId.value) {
      await api(`/api/admin/communications/${draftId.value}`, { method: 'PUT', body })
    } else {
      const { id } = await api<{ id: string }>('/api/admin/communications/drafts', { method: 'POST', body })
      draftId.value = id
      await router.replace({ query: { bozza: id } })
    }
    notifySuccess('Bozza salvata', 'Nessuna email è partita. La ritrovi tra i messaggi.')
  } catch (error) {
    notifyError(error, 'Bozza non salvata')
  } finally {
    saving.value = false
  }
}

async function deleteDraft() {
  if (!draftId.value) return
  const ok = await confirm({
    title: 'Elimini la bozza?',
    description: 'Il testo e i destinatari scelti si perdono. Nessuna email è partita.',
    confirmLabel: 'Elimina la bozza',
    danger: true,
  })
  if (!ok) return
  try {
    await api(`/api/admin/communications/${draftId.value}`, { method: 'DELETE' })
    notifySuccess('Bozza eliminata')
    await navigateTo('/admin/comunicazioni')
  } catch (error) {
    notifyError(error)
  }
}

const sendLabel = computed(() => (count.value ? `Invia a ${plural(count.value, 'persona', 'persone')}` : 'Invia'))
</script>

<template>
  <IcPage :title="draftId ? 'Bozza di messaggio' : 'Nuovo messaggio'" back="/admin/comunicazioni" width="wide">
    <UForm
      :schema="communicationSchema"
      :state="state"
      class="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]"
      @submit="send"
    >
      <div class="min-w-0 lg:col-start-1">
        <IcSection
          title="Destinatari"
          :description="
            mailing
              ? 'Ricevono l’email i contatti dell’anagrafica, anche senza account. Chi si è disiscritto o ha l’account eliminato non riceve niente.'
              : 'Ricevono l’email solo gli account attivi con l’indirizzo confermato, una volta sola anche se compaiono più volte.'
          "
        >
          <UAlert
            v-if="!audienceTypes.length"
            color="neutral"
            variant="subtle"
            icon="i-lucide-info"
            title="Scrivi da una persona o da una formazione"
            description="Apri la pagina di una persona e scegli «Scrivi», oppure «Scrivi agli interessati» in Formazione."
          />
          <CommunicationsAudiencePicker
            v-else
            v-model="audienceDraft"
            :sessions="options?.sessions ?? []"
            :types="audienceTypes"
            :contact-kinds="contactKinds"
            :staff-teams="staffTeams"
          />

          <div
            class="mt-6 rounded-lg border border-default bg-elevated p-4"
            role="status"
            aria-live="polite"
            :aria-busy="counting"
          >
            <p v-if="missing" class="text-muted">{{ missing }}</p>
            <template v-else-if="summary">
              <p class="flex items-center gap-2 font-semibold text-highlighted">
                <UIcon name="i-lucide-users-round" class="size-5 shrink-0 text-primary" aria-hidden="true" />
                {{
                  summary.count
                    ? `Riceveranno l’email ${plural(summary.count, 'persona', 'persone')}`
                    : 'Nessuno riceverà l’email'
                }}
              </p>
              <p class="mt-1 text-sm text-muted">{{ summary.label }}</p>
              <p v-if="summary.excluded" class="mt-1 text-sm text-muted">
                {{ plural(summary.excluded, 'account escluso', 'account esclusi') }}:
                {{
                  mailing ? 'account eliminato.' : 'account eliminato, invito non accettato o indirizzo non confermato.'
                }}
              </p>
              <p v-if="summary.unsubscribed" class="mt-1 text-sm text-muted">
                {{ plural(summary.unsubscribed, 'contatto escluso', 'contatti esclusi') }}:
                {{ summary.unsubscribed === 1 ? 'non vuole' : 'non vogliono' }} messaggi.
              </p>
              <p v-if="unnamed" class="mt-1 text-sm text-muted">
                {{ plural(unnamed, 'contatto', 'contatti') }} senza nome: per chi non ce l’ha «Ciao {nome},» diventa
                «Ciao,».
              </p>
              <UCollapsible v-if="summary.count" class="mt-3">
                <UButton
                  label="Mostra i destinatari"
                  color="neutral"
                  variant="link"
                  trailing-icon="i-lucide-chevron-down"
                  class="px-0"
                  :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180 transition-transform' }"
                />
                <template #content>
                  <ul class="mt-2 max-h-72 divide-y divide-default overflow-y-auto text-sm">
                    <li v-for="person in summary.recipients" :key="person.email" class="py-2">
                      <span class="font-semibold text-highlighted">{{ person.name || person.email }}</span>
                      <span v-if="person.name" class="block text-muted">{{ person.email }}</span>
                    </li>
                  </ul>
                </template>
              </UCollapsible>
            </template>
            <p v-else class="text-muted">Conto i destinatari…</p>
          </div>
        </IcSection>

        <IcSection title="Messaggio" description="Non scrivere dettagli sulla salute delle persone.">
          <div class="space-y-5">
            <UDropdownMenu v-if="templateItems.length" :items="templateItems" :content="{ align: 'start' }">
              <UButton
                label="Parti da un modello"
                icon="i-lucide-file-text"
                trailing-icon="i-lucide-chevron-down"
                color="neutral"
                variant="outline"
              />
            </UDropdownMenu>
            <UFormField label="Oggetto" name="subject" required>
              <UInput v-model="state.subject" maxlength="200" class="w-full" />
            </UFormField>
            <UFormField label="Testo" name="body" required :help="MESSAGE_FIELDS_HELP">
              <LazyIcRichEditor v-model="state.body" label="Testo" :fields="MESSAGE_FIELDS" />
            </UFormField>
          </div>
        </IcSection>
      </div>

      <aside
        class="min-w-0 lg:sticky lg:top-0 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start"
        aria-label="Anteprima dell’email"
      >
        <IcSection
          title="Anteprima"
          :description="
            firstRecipient
              ? `Così arriva nella casella di posta di ${firstRecipient.name || firstRecipient.email}.`
              : 'Così arriva nella casella di posta.'
          "
        >
          <CommunicationsEmailFrame v-if="preview" :html="preview.html" title="Anteprima dell’email" />
          <USkeleton v-else class="h-96 w-full" />
        </IcSection>
      </aside>
      <div class="flex flex-wrap items-center justify-end gap-2 border-t border-default pt-6 lg:col-start-1">
        <UButton
          v-if="draftId"
          label="Elimina la bozza"
          icon="i-lucide-trash-2"
          color="error"
          variant="ghost"
          class="me-auto"
          @click="deleteDraft"
        />
        <UButton
          :label="draftId ? 'Salva la bozza' : 'Salva come bozza'"
          color="neutral"
          variant="outline"
          :loading="saving"
          @click="saveDraft"
        />
        <UButton type="submit" icon="i-lucide-send" :label="sendLabel" :loading="sending" />
      </div>
    </UForm>
  </IcPage>
</template>
