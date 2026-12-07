<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { fieldMode, formText } from '#shared/content/forms'
import { isReviewMove, requiredDocumentsText } from '#shared/schemas/staff'
import type { DeliveryReport } from '#shared/types/communications'
import type { StaffDetail, StaffTagDto } from '#shared/types/staff'
import { IN_TEAM, inStaffArea, OF_TEAM, type StaffStatus, type StaffTeam } from '#shared/utils/constants'
import { ageOn, todayIso } from '#shared/utils/dates'
import {
  andList,
  formatAge,
  formatDateTime,
  formatDay,
  formatDayRange,
  formatTown,
  fullName,
  plural,
} from '#shared/utils/format'
import { TEAM_SLUG, teamOfSlug, teamPath } from '#shared/utils/routes'

// One member of the staff or of the v-team (spec 3.4), under the list of their team. Beside: status and roles, the
// review with internal notes, the outcome email that leaves with the decision («Comunica l’esito» only when it never
// left), contacts; the team, from the link the person applied with, moves only from the menu, where the account is
// also deleted. Main column: personal sheet with the health data behind the reserved section, availability,
// convocations, personal documents (the CV of the application among them), signatures, and the training they are
// interested in, closed.
// Keyed by the person: moving to the list of the other team keeps the page, and what is typed in it.
const route = useRoute()
const userId = computed(() => String(route.params.userId))
const api = useApi()
const confirm = useConfirm()
const { label } = useEnums()
// Started before the await, so the menus of roles and tags fill with the page.
const { roleItems, tags } = useStaffLabels(() => team.value)
/** V-team on its people: everything but the health part, the move to the staff and the deletion (docs/spec.md 3.18). */
const { general } = useAdminAreas()
const { data: person, refresh } = await useApiFetch<StaffDetail>(() => `/api/admin/staff/${userId.value}`)
// The team of the person (of the path, until it is loaded): an old link, or a change of team, moves to the
// list of the person.
const team = computed(() => person.value?.team ?? teamOfSlug(route.params.team))
const list = computed(() => teamPath(team.value))
watch(
  team,
  value => {
    if (value !== teamOfSlug(route.params.team)) navigateTo(teamPath(value, userId.value), { replace: true })
  },
  { immediate: true },
)

/**
 * A person of a team the areas do not work on comes in the training view (an old link with the other team): the watch
 * above moves to the page of the real team, where it opens; nothing of the whole page shows meanwhile.
 */
const trainingView = computed(() => (person.value as { view?: string } | null)?.view === 'training')

const name = computed(() => (person.value ? fullName(person.value) : ''))
const dayOf = (instant: string | null) => (instant ? formatDay(todayIso(new Date(instant)), 'long') : '')
const today = todayIso()

// ─── Review ───
const notes = ref('')
watch(
  () => person.value?.reviewNotes,
  value => {
    notes.value = value ?? ''
  },
  { immediate: true },
)
const notesChanged = computed(() => notes.value.trim() !== (person.value?.reviewNotes ?? '').trim())
const savingNotes = ref(false)
async function saveNotes() {
  savingNotes.value = true
  try {
    await api(`/api/admin/staff/${userId.value}/notes`, { method: 'PUT', body: { notes: notes.value } })
    notifySuccess('Note salvate')
    await refresh()
  } catch (error) {
    notifyError(error)
  } finally {
    savingNotes.value = false
  }
}

// ─── Roles and «Valutazione»: saved at every change ───
const tagItems = computed(() => tags.value.map(tag => ({ label: tag.name, value: tag.id, chip: { color: tag.color } })))
// The menu shows the choice at once and the saves go one after the other, so quick picks build on each other
// and the last one wins on the server too.
const savingLabels = ref<'roles' | 'tags' | null>(null)
let saving: Promise<unknown> = Promise.resolve()
function saveLabels(field: 'roles' | 'tags', ids: string[]) {
  if (!person.value) return
  person.value = { ...person.value, [field]: ids }
  savingLabels.value = field
  const url: string = `/api/admin/staff/${userId.value}/${field}`
  const save = saving
    .then(() => api<{ ok: true }>(url, { method: 'PUT', body: { [field]: ids } }))
    .catch(async error => {
      notifyError(error)
      await refresh()
    })
  saving = save
  save.finally(() => {
    if (saving === save) savingLabels.value = null
  })
}
const labelsOpen = ref(false)

// ─── Team: staff or v-team, from the link of the application; moved only for a mistake ───
const otherTeam = computed<StaffTeam>(() => (person.value?.team === 'staff' ? 'volunteer' : 'staff'))
const movingTeam = ref(false)
/** Bumped after a move: «Firme» loads its own list, and the sheet's PDF may have changed. */
const signaturesKey = ref(0)
/** Moves the person to the other team, after saying what follows for the sheet and how many emails leave. */
async function changeTeam() {
  const p = person.value
  if (!p) return
  const to = otherTeam.value
  const { missing, sendsSheet } = p.sheet.move
  let follows = ' Nessuna email parte.'
  if (inStaffArea(p.status) && missing.length) {
    follows = ` Passa alla scheda ${OF_TEAM[to]}, che resta da completare: ${andList(missing)}. Nessuna email parte.`
  } else if (sendsSheet) {
    follows = ` Passa alla scheda ${OF_TEAM[to]}: le chiediamo di firmarla, parte 1 email.`
  }
  const roles = ` Perde i ruoli ${OF_TEAM[p.team]}, anche nelle sessioni aperte${to === 'volunteer' ? ', e non guida più gruppi' : ''}.`
  const ok = await confirm({
    title: `Sposti ${name.value} ${IN_TEAM[to]}?`,
    description: `Passa all’elenco ${OF_TEAM[to]}: serve se la candidatura è arrivata dal link sbagliato.${roles}${follows}`,
    confirmLabel: sendsSheet ? 'Sposta e invia 1 email' : `Sposta ${IN_TEAM[to]}`,
  })
  if (!ok) return
  movingTeam.value = true
  try {
    const url: string = `/api/admin/staff/${userId.value}/team`
    await api(url, { method: 'PUT', body: { team: to } })
    notifySuccess('Squadra cambiata', `${name.value} ora è nell’elenco ${OF_TEAM[to]}.`)
  } catch (error) {
    notifyError(error)
  } finally {
    // The sheet and its PDF change on the server too; the page then moves to the other list.
    await refresh()
    signaturesKey.value++
    movingTeam.value = false
  }
}

const moving = ref<StaffStatus | null>(null)
/** What approval gives, for the status line and the confirmation. */
const inTheArea = (team: StaffTeam) =>
  `${IN_TEAM[team]}: compila la scheda personale, indica la disponibilità e può ricevere convocazioni`
async function move(to: StaffStatus) {
  const p = person.value
  if (!p) return
  const from = p.status
  // A decision on the application sends its outcome, as on the server; a disabled account receives nothing.
  const sends = isReviewMove(from, to) && p.accountStatus !== 'disabled'
  const outcome = sends ? 'Riceve l’email con l’esito: parte 1 email.' : 'L’account è disattivato: nessuna email parte.'
  const questions: Partial<
    Record<StaffStatus, { title: string; description: string; confirmLabel: string; danger?: boolean }>
  > = {
    approved:
      from === 'inactive'
        ? {
            title: `Riattivi ${name.value}?`,
            description: `Torna ${IN_TEAM[p.team]}: può indicare la disponibilità e ricevere convocazioni. Nessuna email parte.`,
            confirmLabel: 'Riattiva',
          }
        : {
            title: `Approvi la candidatura di ${name.value}?`,
            description: `Entra ${inTheArea(p.team)}. ${outcome}`,
            confirmLabel: sends ? 'Approva e invia 1 email' : 'Approva la candidatura',
          },
    rejected: {
      title: `Non selezioni ${name.value}?`,
      description: `Nella sua area vedrà che la candidatura non è stata accolta. ${outcome}`,
      confirmLabel: sends ? 'Non selezionare e invia 1 email' : 'Non selezionare',
      danger: true,
    },
    inactive: {
      title: `Disattivi ${name.value}?`,
      description:
        'Non riceverà più convocazioni e non potrà indicare la disponibilità. Le convocazioni già inviate restano: se serve, annullale dalla sessione. Nessuna email parte.',
      confirmLabel: 'Disattiva',
      danger: true,
    },
  }
  const question = questions[to]
  if (!question || !(await confirm(question))) return
  moving.value = to
  try {
    const url: string = `/api/admin/staff/${userId.value}/status`
    const report = await api<DeliveryReport>(url, { method: 'POST', body: { status: to, notes: notes.value } })
    notifySuccess(
      to === 'approved'
        ? from === 'inactive'
          ? 'Di nuovo nello staff approvato'
          : 'Candidatura approvata'
        : to === 'rejected'
          ? 'Candidatura non selezionata'
          : 'Profilo disattivato',
      deliveryOutcome(report),
    )
    await refresh()
  } catch (error) {
    notifyError(error)
  } finally {
    moving.value = null
  }
}

const outcomeOpen = ref(false)
const outcomePending = computed(() => Boolean(person.value?.outcome.template && !person.value.outcome.sentAt))
/** «Stato» has buttons: a decision to take or to change, an outcome that never left, a reactivation. */
const statusActions = computed(() => {
  const status = person.value?.status
  return outcomePending.value || status === 'applied' || status === 'rejected' || status === 'inactive'
})

const statusLine = computed(() => {
  const p = person.value
  if (!p) return ''
  const by = p.reviewedByName ? ` da ${p.reviewedByName}` : ''
  switch (p.status) {
    case 'registered':
      return 'Ha creato l’account: la candidatura arriva quando conferma l’email e c’è il CV.'
    case 'applied':
      return `Candidatura inviata il ${dayOf(p.appliedAt)}: da valutare. La decidi tu: se la approvi, entra ${inTheArea(p.team)}.`
    case 'approved':
      return p.reviewedAt ? `Candidatura approvata il ${dayOf(p.reviewedAt)}${by}.` : `Approvata ${IN_TEAM[p.team]}.`
    case 'rejected':
      return p.reviewedAt
        ? `Candidatura non selezionata il ${dayOf(p.reviewedAt)}${by}.`
        : 'Candidatura non selezionata.'
    default:
      return 'Non riceve convocazioni e non può indicare la disponibilità.'
  }
})

const moreItems = computed<DropdownMenuItem[][]>(() => {
  const p = person.value
  if (!p) return []
  const teamMove = {
    label: `Sposta ${IN_TEAM[otherTeam.value]}`,
    icon: 'i-lucide-arrow-right-left',
    disabled: movingTeam.value,
    onSelect: changeTeam,
  }
  const disable = {
    label: 'Disattiva',
    icon: 'i-lucide-pause',
    color: 'error' as const,
    onSelect: () => move('inactive'),
  }
  const remove = {
    label: 'Elimina l’account',
    icon: 'i-lucide-trash-2',
    color: 'error' as const,
    onSelect: removeAccount,
  }
  return [
    ...(general.value ? [[teamMove]] : []),
    ...(p.status === 'approved' ? [[disable]] : []),
    ...(p.accountStatus === 'disabled' || !general.value ? [] : [[remove]]),
  ]
})

const deleteAccount = useDeleteAccount()
async function removeAccount() {
  if (await deleteAccount(userId.value, name.value)) await navigateTo(list.value)
}

const contacts = computed(() => {
  const p = person.value
  if (!p) return []
  return [
    { label: 'Email', value: p.email },
    { label: 'Telefono', value: p.phone, action: whatsappLink(p.phone) },
    { label: 'Account creato il', value: dayOf(p.createdAt) },
  ]
})

/** The sheet is the approved person's to fill in: a candidate has at most what the older form asked. */
const withSheet = computed(() => inStaffArea(person.value?.status))
/** Said only while the approved person still has something to fill in. */
const sheetNote = computed(() => {
  const missing = person.value?.sheet.missing ?? []
  return withSheet.value && missing.length
    ? `Non ancora completa, la compila la persona. ${missing.length === 1 ? 'Manca' : 'Mancano'}: ${andList(missing)}.`
    : undefined
})

/** The personal data of the sheet the person fills in once approved (/staff/scheda): what the form asks. */
const sheet = computed(() => {
  const p = person.value
  if (!p) return []
  const { sheet: s, form } = p.sheet
  const item = (id: string, value: string | null, field = id) => ({
    label: formText(p.team, form.texts, id).label,
    value,
    asked: fieldMode(p.team, form.fields, field) !== 'off',
  })
  return [
    item('birthDate', s.birthDate && `${formatDay(s.birthDate, 'long')} (${formatAge(ageOn(s.birthDate, today))})`),
    item('birthPlace', s.birthPlace),
    item('fiscalCode', s.fiscalCode),
    item('address', s.address, 'residence'),
    item('city', formatTown(s), 'residence'),
    item('region', s.region, 'residence'),
  ]
})
/** What the form asks; a candidate has at most what the older form asked. */
const sheetAsked = computed(() => sheet.value.filter(({ asked, value }) => (withSheet.value ? asked : value)))
/** Written when the form still asked it: it stays stored, out of the sheet. */
const sheetNoMore = computed(() => (withSheet.value ? sheet.value.filter(({ asked, value }) => !asked && value) : []))
/** The files of the answers to file questions, among the person's documents. */
const documentFiles = computed(() => Object.fromEntries((person.value?.documents ?? []).map(doc => [doc.id, doc.file])))
/** The answers to the questions of the form, when there is something to show. */
const answers = computed(() => {
  const p = person.value
  if (!p || (!withSheet.value && !Object.keys(p.sheet.answers).length)) return null
  return p.sheet
})

/** The sessions the person can come to: the ones still ahead first. */
const availability = computed(() => {
  const all = person.value?.availability ?? []
  return [...all.filter(s => s.startDate > today), ...all.filter(s => s.startDate <= today).reverse()]
})

const documentsAlert = computed(() => {
  const missing = person.value?.documentsMissing ?? []
  return `${missing.length === 1 ? 'Manca' : 'Mancano'} ${requiredDocumentsText(missing)}`
})

/** The availability confirmed, and the reset the person asked for: «Riapri la disponibilità». */
const availabilityNote = computed(() => {
  const at = person.value?.availabilityConfirmedAt
  return at
    ? `Ultima conferma il ${dayOf(at)}: le sessioni confermate cambiano solo se riapri la disponibilità.`
    : 'Le sessioni per cui ha indicato la disponibilità, dal primo all’ultimo giorno. Non ancora confermate.'
})
const reopening = ref(false)
async function reopenAvailability() {
  const emailed = person.value?.accountStatus !== 'disabled'
  const ok = await confirm({
    title: 'Riapri la disponibilità?',
    description: `${name.value} potrà cambiare le sessioni per cui è disponibile e confermarle di nuovo. Le risposte date restano. ${
      emailed ? 'Parte 1 email.' : 'L’account è eliminato: non parte nessuna email.'
    }`,
    confirmLabel: emailed ? 'Riapri e invia 1 email' : 'Riapri',
  })
  if (!ok) return
  reopening.value = true
  try {
    const url: string = `/api/admin/staff/${userId.value}/availability-reopen`
    await api(url, { method: 'POST' })
    notifySuccess('Disponibilità riaperta', emailed ? 'Abbiamo avvisato la persona via email.' : undefined)
  } catch (error) {
    notifyError(error, 'Disponibilità non riaperta')
  } finally {
    await refresh()
    reopening.value = false
  }
}

function convocationNote(c: StaffDetail['convocations'][number]): string {
  if (c.status === 'sent' && c.sentAt) return `Inviata il ${dayOf(c.sentAt)}`
  if ((c.status === 'accepted' || c.status === 'declined') && c.respondedAt) {
    return `${c.status === 'accepted' ? 'Accettata' : 'Rifiutata'} il ${dayOf(c.respondedAt)}`
  }
  return ''
}
</script>

<template>
  <div v-if="trainingView" />
  <IcPage v-else :title="person ? name : label('staffTeam', team)" :back="list" width="wide">
    <template #actions>
      <UButton
        v-if="person?.accountStatus !== 'disabled'"
        class="pointer-coarse:min-h-11"
        :to="`/admin/comunicazioni/nuova?userIds=${userId}`"
        icon="i-lucide-mail"
        label="Scrivi"
        color="neutral"
        variant="outline"
      />
      <UDropdownMenu v-if="moreItems.length" :items="moreItems" :content="{ align: 'end' }">
        <UButton
          class="pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          icon="i-lucide-ellipsis-vertical"
          color="neutral"
          variant="ghost"
          aria-label="Altre azioni"
        />
      </UDropdownMenu>
    </template>

    <UEmpty
      v-if="!person"
      icon="i-lucide-user-x"
      title="Persona non trovata"
      description="Forse l’account è stato eliminato. Torna all’elenco."
      :actions="[{ label: 'Torna all’elenco', to: list, color: 'neutral', variant: 'outline' }]"
    />

    <div v-else class="grid gap-x-12 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <aside class="lg:order-2" aria-label="Stato e contatti">
        <IcSection title="Stato">
          <div class="space-y-5">
            <div class="flex flex-wrap items-center gap-2">
              <IcStatusBadge kind="staffStatus" :value="person.status" size="lg" />
              <IcStatusBadge kind="staffTeam" :value="person.team" />
              <IcStatusBadge v-if="person.accountStatus !== 'active'" kind="userStatus" :value="person.accountStatus" />
            </div>
            <p class="text-sm text-muted">{{ statusLine }}</p>
            <UFormField label="Ruoli" help="Li dai tu, e li cambi quando vuoi.">
              <USelectMenu
                :model-value="person.roles"
                :items="roleItems"
                value-key="value"
                multiple
                placeholder="Nessun ruolo"
                :loading="savingLabels === 'roles'"
                class="w-full"
                @update:model-value="value => saveLabels('roles', value as string[])"
              />
            </UFormField>

            <UAlert
              v-if="outcomePending"
              color="warning"
              variant="subtle"
              icon="i-lucide-mail-warning"
              title="Esito non ancora comunicato"
              description="Vede lo stato nella sua area, ma non ha ricevuto l’email con l’esito."
            />
            <p v-else-if="person.outcome.queued" class="flex items-center gap-2 text-sm text-muted">
              <UIcon name="i-lucide-clock" class="size-4 shrink-0" aria-hidden="true" />
              Esito in coda: l’email parte da sola
            </p>
            <p v-else-if="person.outcome.sentAt" class="flex items-center gap-2 text-sm text-muted">
              <UIcon name="i-lucide-mail-check" class="size-4 shrink-0" aria-hidden="true" />
              Esito comunicato il {{ formatDateTime(person.outcome.sentAt) }}
            </p>

            <div v-if="statusActions" class="flex flex-wrap gap-2">
              <template v-if="person.status === 'applied'">
                <UButton
                  class="pointer-coarse:min-h-11"
                  icon="i-lucide-badge-check"
                  label="Approva la candidatura"
                  :loading="moving === 'approved'"
                  @click="move('approved')"
                />
                <UButton
                  class="pointer-coarse:min-h-11"
                  icon="i-lucide-circle-x"
                  label="Non selezionare"
                  color="error"
                  variant="outline"
                  :loading="moving === 'rejected'"
                  @click="move('rejected')"
                />
              </template>
              <UButton
                class="pointer-coarse:min-h-11"
                v-if="outcomePending"
                icon="i-lucide-send"
                label="Comunica l’esito"
                :disabled="person.accountStatus === 'disabled'"
                @click="outcomeOpen = true"
              />
              <UButton
                class="pointer-coarse:min-h-11"
                v-if="person.status === 'rejected'"
                icon="i-lucide-badge-check"
                label="Approva comunque"
                color="neutral"
                variant="outline"
                :loading="moving === 'approved'"
                @click="move('approved')"
              />
              <UButton
                class="pointer-coarse:min-h-11"
                v-if="person.status === 'inactive'"
                icon="i-lucide-play"
                label="Riattiva"
                :loading="moving === 'approved'"
                @click="move('approved')"
              />
            </div>
          </div>
        </IcSection>

        <IcSection title="Valutazione" description="La vedi solo tu: la persona non la vede mai.">
          <div class="space-y-5">
            <UFormField label="Tag">
              <USelectMenu
                :model-value="person.tags"
                :items="tagItems"
                value-key="value"
                multiple
                placeholder="Nessun tag"
                :loading="savingLabels === 'tags'"
                class="w-full"
                @update:model-value="value => saveLabels('tags', value as string[])"
              />
            </UFormField>
            <UFormField label="Note interne" help="Si salvano anche quando approvi o non selezioni.">
              <UTextarea v-model="notes" :rows="4" autoresize :maxlength="4000" class="w-full" />
            </UFormField>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="notesChanged"
                label="Salva le note"
                icon="i-lucide-save"
                color="neutral"
                variant="outline"
                :loading="savingNotes"
                @click="saveNotes"
              />
              <UButton
                label="Gestisci ruoli e tag"
                icon="i-lucide-tags"
                color="neutral"
                variant="ghost"
                @click="labelsOpen = true"
              />
            </div>
          </div>
        </IcSection>
        <StaffLabelsScreen v-model:open="labelsOpen" :team="team" @deleted="refresh" />

        <IcSection title="Contatti">
          <IcDataList :items="contacts" />
        </IcSection>
      </aside>

      <div class="min-w-0 lg:order-1">
        <IcSection v-if="withSheet || sheetAsked.length || answers" title="Scheda personale" :description="sheetNote">
          <div class="space-y-6">
            <IcDataList v-if="sheetAsked.length" :items="sheetAsked" :columns="2" />
            <FamiliesQuestionnaireAnswers
              v-if="answers"
              :answers="answers.answers"
              :form="answers.form"
              :hidden="answers.hidden"
              :files="documentFiles"
            />
            <div v-if="sheetNoMore.length">
              <h3 class="mb-4 font-bold text-highlighted">Dati che il modulo non chiede più</h3>
              <IcDataList :items="sheetNoMore" :columns="2" />
            </div>
            <StaffReservedHealth
              v-if="withSheet && general"
              :user-id="person.userId"
              :consent-at="person.healthConsentAt"
            />
          </div>
        </IcSection>

        <IcSection title="Disponibilità" :description="availabilityNote">
          <template v-if="person.availabilityConfirmedAt && person.status === 'approved'" #actions>
            <UButton
              label="Riapri la disponibilità"
              icon="i-lucide-calendar-cog"
              color="neutral"
              variant="outline"
              :loading="reopening"
              class="pointer-coarse:min-h-11"
              @click="reopenAvailability"
            />
          </template>
          <UAlert
            v-if="person.availabilityResetRequestedAt"
            class="mb-4"
            color="warning"
            variant="subtle"
            icon="i-lucide-calendar-clock"
            :title="`Ha chiesto di cambiare la disponibilità il ${dayOf(person.availabilityResetRequestedAt)}`"
            description="Riaprila e la persona potrà modificarla: riceve un’email che la avvisa."
          />
          <p v-if="!availability.length" class="text-muted">
            {{
              person.status === 'approved'
                ? 'Non ha ancora indicato sessioni.'
                : 'La disponibilità si indica dopo l’approvazione della candidatura.'
            }}
          </p>
          <ul v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
            <li
              v-for="session in availability"
              :key="session.id"
              class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3"
            >
              <ULink
                :to="`/admin/sessioni/${session.id}?tab=${TEAM_SLUG[team]}`"
                class="font-semibold hover:underline"
                :class="session.startDate > today ? 'text-primary' : 'text-muted'"
              >
                {{ session.title }}
              </ULink>
              <span class="text-sm text-muted tabular-nums">
                {{ formatDayRange(session.startDate, session.endDate, 'long')
                }}<template v-if="session.endDate < today"> · Passata</template
                ><template v-else-if="session.startDate <= today"> · In corso</template>
              </span>
            </li>
          </ul>
        </IcSection>

        <IcSection title="Convocazioni" description="Le sessioni a cui è convocata, confermate o da confermare.">
          <p v-if="!person.convocations.length" class="text-muted">Nessuna convocazione finora.</p>
          <ul v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
            <li v-for="c in person.convocations" :key="c.id" class="space-y-2 px-4 py-3">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <ULink
                    :to="`/admin/sessioni/${c.sessionId}?tab=${TEAM_SLUG[team]}`"
                    class="font-semibold text-primary hover:underline"
                  >
                    {{ c.sessionTitle }}
                  </ULink>
                  <p class="text-sm text-muted">
                    {{ formatDayRange(c.startDate, c.endDate)
                    }}<template v-if="c.roleName"> · {{ c.roleName }}</template>
                  </p>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  <StaffConvocationBadge :status="c.status" :confirmed="c.confirmed" />
                  <StaffContractBadge v-if="c.status === 'accepted'" :state="c.contract" />
                </div>
              </div>
              <p v-if="convocationNote(c)" class="text-sm text-muted">{{ convocationNote(c) }}</p>
              <p v-if="c.declineReason" class="text-sm text-muted">«{{ c.declineReason }}»</p>
            </li>
          </ul>
        </IcSection>

        <IcSection
          title="Documenti personali"
          description="Caricati dalla persona: il curriculum, il documento d’identità, titoli, attestati e certificati. Aprire un certificato medico resta registrato."
        >
          <UAlert
            v-if="person.documentsMissing.length"
            class="mb-4"
            color="warning"
            variant="subtle"
            icon="i-lucide-file-warning"
            :title="documentsAlert"
            description="Il curriculum e il documento d’identità in PDF sono obbligatori: la persona li carica dai suoi Documenti."
          />
          <p v-if="!person.cv && !person.documents.length" class="text-muted">Nessun documento caricato.</p>
          <ul v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
            <li v-if="person.cv" class="space-y-1 px-4 py-3">
              <IcFileLink :file="person.cv" label="Curriculum" />
              <p class="text-sm text-muted">
                {{
                  person.appliedAt
                    ? `Curriculum · inviato con la candidatura il ${dayOf(person.appliedAt)}`
                    : 'Curriculum · caricato con la registrazione'
                }}
              </p>
            </li>
            <li v-for="doc in person.documents" :key="doc.id" class="space-y-1 px-4 py-3">
              <IcFileLink :file="doc.file" :label="doc.title" />
              <p class="text-sm text-muted">
                {{ label('personalDocumentCategory', doc.category) }} · caricato il {{ dayOf(doc.createdAt) }}
              </p>
            </li>
          </ul>
        </IcSection>

        <IcSection title="Firme" description="Le risorse assegnate a questa persona, da firmare o da leggere.">
          <DocumentsUserSignatures :key="signaturesKey" :user-id="person.userId" />
        </IcSection>

        <IcSection title="Formazione" description="Le formazioni proposte che le interessano.">
          <p v-if="!person.training.length" class="text-muted">Nessuna indicata.</p>
          <UCollapsible v-else>
            <UButton
              :label="plural(person.training.length, 'formazione', 'formazioni')"
              color="neutral"
              variant="link"
              trailing-icon="i-lucide-chevron-down"
              class="px-0 pointer-coarse:min-h-11"
              :ui="{ trailingIcon: 'group-data-[state=open]:rotate-180 transition-transform' }"
            />
            <template #content>
              <ul class="mt-2 list-disc space-y-1 pl-5">
                <li v-for="training in person.training" :key="training.id">{{ training.title }}</li>
              </ul>
            </template>
          </UCollapsible>
        </IcSection>
      </div>
    </div>

    <StaffOutcomeScreen
      v-if="person && person.outcome.template"
      v-model:open="outcomeOpen"
      :user-id="person.userId"
      :first-name="person.firstName"
      :name="name"
      :email="person.email"
      :outcome="person.outcome"
      @sent="refresh"
    />
  </IcPage>
</template>
