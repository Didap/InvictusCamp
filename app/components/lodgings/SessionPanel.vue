<script setup lang="ts">
import type { SelectMenuItem } from '@nuxt/ui'
import type {
  SessionLodgingFamily,
  SessionLodgingFamilyName,
  SessionLodgingStaff,
  SessionLodgingsDto,
  SessionLodgingsNamesDto,
} from '#shared/types/lodgings'
import { enumLabel, enumMeta, OF_TEAM, STAFF_TEAMS, type StaffTeam } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { andList, formatDay, NO_CARDS, plural } from '#shared/utils/format'
import {
  groupByLocation,
  lodgingFits,
  lodgingLine,
  lodgingName,
  needsLabel,
  placeGuests,
  suggestLodgings,
} from '#shared/utils/lodgings'

// The Alloggi tab of a session (docs/spec.md 3.11): each titolare holding a place gets a lodging of the
// layout, chosen by its size and needs (the tab suggests one that fits), and so does each member of the staff and v-team (several in one
// lodging, never with a family); below, the layout of the session lodging by lodging. Saving a choice sends
// no email. Once the layout is final, «Mostra l’alloggio alle famiglie» lets each family see its own, with the
// photos, in its sessions. V-team (docs/spec.md 3.18) places its v-team and reads the families by name only.
const props = defineProps<{ sessionId: string }>()

const api = useApi()
const { has, general, worksOn } = useAdminAreas()
const forFamilies = computed(() => has('family'))
const { data, status, refresh } = useApiFetch<SessionLodgingsDto | SessionLodgingsNamesDto>(
  () => `/api/admin/sessions/${props.sessionId}/lodgings`,
)
/** The families of the tab; by name only for V-team, completed so the layout still places them. */
const families = computed<SessionLodgingFamily[]>(() =>
  (data.value?.families ?? []).map((family: SessionLodgingFamily | SessionLodgingFamilyName) =>
    'needs' in family
      ? family
      : { ...family, familyId: '', status: 'confirmed', people: 0, needs: [], otherNeeds: [], stay: null, km: null },
  ),
)

/** What does not fit a lodging: said to who places the families (it reads their people and needs). */
const warningsShown = (item: { warnings: string[] }) => (forFamilies.value ? item.warnings : [])

/** Each lodging with its family and what does not fit. */
const placed = computed(() => (data.value ? placeGuests(data.value.lodgings, families.value, data.value.staff) : []))
/** The layout of the session, by location. */
const layout = computed(() => groupByLocation(placed.value))
const warningsOf = computed(
  () => new Map(placed.value.flatMap(item => (item.family ? [[item.family.id, warningsShown(item)] as const] : []))),
)

const free = computed(() => placed.value.filter(item => !item.family && !item.staff.length))
/** A free lodging that fits each family still without one; none once the session is closed. */
const suggestions = computed(() =>
  data.value?.editable ? suggestLodgings(free.value, families.value) : new Map<string, Placed>(),
)
/** The families with the lodging suggested or, when there is one to look for and none for it, why. */
const rows = computed(() =>
  families.value.map(family => {
    const suggested = suggestions.value.get(family.id)
    const looking = data.value?.editable && !family.lodgingId && family.people > 0 && family.stay !== 'day'
    const none = free.value.some(lodging => lodgingFits(family, lodging))
      ? 'Gli alloggi liberi adatti sono consigliati ad altre famiglie'
      : 'Nessun alloggio libero è adatto'
    return { family, suggested, noSuggestion: looking && !suggested ? none : null }
  }),
)

const summary = computed(() => {
  const count = families.value.length
  const taken = placed.value.filter(item => item.family).length
  return [
    count && `${taken} su ${plural(count, 'famiglia', 'famiglie')} con un alloggio`,
    plural(placed.value.filter(item => !item.family && !item.staff.length).length, 'alloggio libero', 'alloggi liberi'),
  ]
    .filter(Boolean)
    .join(' · ')
})

const people = (family: SessionLodgingFamily) =>
  family.people ? plural(family.people, 'persona', 'persone') : NO_CARDS

type Placed = (typeof placed.value)[number]
/** «2 dello staff e 1 del v-team»: who of the two teams sleeps in a lodging. */
const staffLine = (item: Placed) =>
  andList(
    STAFF_TEAMS.flatMap(team => {
      const count = item.staff.filter(person => person.team === team).length
      return count ? [`${count} ${OF_TEAM[team]}`] : []
    }),
  )

/** The lodgings by location as choices: `taken` says why one cannot be chosen, `line` what it is. */
function menu(choice: (item: Placed) => { taken?: string; line?: string }): SelectMenuItem[][] {
  return layout.value.map(group => [
    { type: 'label', label: group.label },
    ...group.items.map(item => {
      const { taken, line } = choice(item)
      // With the location, so that the chosen one reads unambiguously in the closed select.
      const label = lodgingName(item)
      return { label, value: item.id, description: taken ?? line ?? lodgingLine(item), disabled: !!taken }
    }),
  ])
}

/** The choices of each family: lodgings of another family or of the staff named and not selectable. */
const choices = computed(
  () =>
    new Map<string, SelectMenuItem[][]>(
      families.value.map(family => [
        family.id,
        menu(item => {
          if (item.family && item.family.id !== family.id) return { taken: `Assegnato a ${item.family.familyName}` }
          return item.staff.length ? { taken: `Occupato da ${staffLine(item)}` } : {}
        }),
      ]),
    ),
)

/** The people convocated of one team: staff and v-team are two lists. */
const staffByTeam = computed(() => {
  const staff = data.value?.staff ?? []
  return Object.fromEntries(STAFF_TEAMS.map(team => [team, staff.filter(person => person.team === team)])) as Record<
    StaffTeam,
    typeof staff
  >
})

/** The choices of the staff: any lodging without a family, with the staff already in it. */
const staffChoices = computed(() =>
  menu(item =>
    item.family
      ? { taken: `Assegnato a ${item.family.familyName}` }
      : item.staff.length
        ? { line: `${staffLine(item)} · ${lodgingLine(item)}` }
        : {},
  ),
)

const saving = ref<string | null>(null)
/** Places a family (its participation) or a member of the staff (their convocation), or takes them out. */
async function assign(who: { id: string; lodgingId: string | null }, path: string, value: string | null | undefined) {
  const lodgingId = value ?? null
  if (lodgingId === who.lodgingId) return
  saving.value = who.id
  try {
    const url: string = `/api/admin/sessions/${props.sessionId}/lodgings/${path}`
    data.value = await api<SessionLodgingsDto>(url, { method: 'PUT', body: { lodgingId } })
  } catch (error) {
    notifyError(error, 'Alloggio non assegnato')
    await refresh()
  } finally {
    saving.value = null
  }
}
const assignFamily = (family: SessionLodgingFamily, value: string | null | undefined) =>
  assign(family, family.id, value)
const assignStaff = (person: SessionLodgingStaff, value: string | null | undefined) =>
  assign(person, `staff/${person.id}`, value)

const sharing = ref(false)
/** Shows the families their lodging, or hides it again while the layout changes. No email. */
async function share(shared: boolean) {
  sharing.value = true
  try {
    const url: string = `/api/admin/sessions/${props.sessionId}/lodgings/shared`
    data.value = await api<SessionLodgingsDto>(url, { method: 'PUT', body: { shared } })
    notifySuccess(shared ? 'Le famiglie vedono il loro alloggio' : 'Le famiglie non vedono più l’alloggio')
  } catch (error) {
    notifyError(error, 'Modifica non salvata')
  } finally {
    sharing.value = false
  }
}
const sharedDescription = computed(() => {
  const since = data.value?.sharedAt
  return since
    ? `Acceso dal ${formatDay(todayIso(new Date(since)), 'long')}: ogni famiglia con un alloggio lo vede, con le foto, nella sua pagina Sessioni, e se lo cambi vede subito quello nuovo. Non parte nessuna email.`
    : 'Spento: le famiglie non vedono ancora l’alloggio. Accendilo quando lo schema è definitivo: ognuna vede il suo, con le foto e le note dell’alloggio, nella sua pagina Sessioni. Non parte nessuna email.'
})
</script>

<template>
  <div>
    <div v-if="!data && status === 'pending'" class="space-y-3" aria-busy="true">
      <USkeleton class="h-6 w-64" />
      <USkeleton class="h-32 w-full" />
    </div>

    <UAlert
      v-else-if="!data"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Non riesco a caricare gli alloggi della sessione"
      description="Controlla la connessione e riprova."
      :actions="[{ label: 'Riprova', color: 'error', variant: 'outline', onClick: () => refresh() }]"
    />

    <UEmpty
      v-else-if="!data.lodgings.length"
      icon="i-lucide-bed-double"
      title="Ancora nessun alloggio"
      description="Inserisci lo schema dei posti letto del camp: lo fai una volta sola e vale per tutte le sessioni."
      :actions="[{ label: 'Inserisci gli alloggi', icon: 'i-lucide-plus', to: '/admin/alloggi' }]"
    />

    <template v-else>
      <IcSection title="Famiglie e alloggi" :description="summary">
        <template #actions>
          <UButton
            v-if="general"
            class="pointer-coarse:min-h-11"
            to="/admin/alloggi"
            icon="i-lucide-bed-double"
            label="Schema dei posti letto"
            color="neutral"
            variant="ghost"
          />
          <UButton
            v-if="forFamilies"
            class="pointer-coarse:min-h-11"
            :to="`/api/admin/sessions/${sessionId}/lodgings/export`"
            external
            download
            icon="i-lucide-download"
            label="Scarica CSV"
            color="neutral"
            variant="outline"
          />
          <UButton
            v-if="forFamilies"
            class="pointer-coarse:min-h-11"
            :to="`/api/admin/sessions/${sessionId}/lodgings/pdf`"
            external
            download
            icon="i-lucide-file-down"
            label="Genera PDF dello schema"
          />
        </template>

        <UAlert
          v-if="!data.editable"
          color="neutral"
          variant="subtle"
          icon="i-lucide-lock"
          title="La sessione è conclusa o annullata"
          description="Gli alloggi restano qui per lo storico e non si possono più cambiare."
          class="mb-6"
        />

        <div v-if="forFamilies" class="mb-6 rounded-lg border border-default bg-elevated p-4">
          <USwitch
            :model-value="!!data.sharedAt"
            label="Mostra l’alloggio alle famiglie"
            :description="sharedDescription"
            :disabled="!data.editable || sharing"
            :loading="sharing"
            @update:model-value="share"
          />
        </div>

        <UEmpty
          v-if="!families.length"
          icon="i-lucide-heart-handshake"
          title="Nessuna famiglia con un posto"
          description="Qui compaiono le famiglie titolari della sessione, finché non rinunciano: le riserve ricevono un alloggio quando vengono chiamate."
        />

        <ul v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
          <li
            v-for="{ family, suggested, noSuggestion } in rows"
            :key="family.id"
            class="flex flex-col gap-3 p-4 md:flex-row md:items-start md:justify-between"
          >
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <ULink
                  v-if="forFamilies"
                  :to="`/admin/famiglie/${family.familyId}`"
                  class="font-semibold text-highlighted hover:underline"
                >
                  {{ family.familyName }}
                </ULink>
                <span v-else class="font-semibold text-highlighted">{{ family.familyName }}</span>
                <IcStatusBadge v-if="forFamilies" kind="participationStatus" :value="family.status" />
              </div>
              <p v-if="forFamilies" class="text-sm text-muted">
                {{ people(family) }}
                <template v-if="needsLabel(family)"> · Esigenze: {{ needsLabel(family) }}</template>
              </p>
              <p
                v-for="warning in warningsOf.get(family.id) ?? []"
                :key="warning"
                class="flex items-start gap-1.5 text-sm text-warning"
              >
                <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {{ warning }}
              </p>
              <template v-if="forFamilies">
                <p v-if="family.stay === 'day'" class="text-sm text-muted">
                  Diurna: abita a {{ Math.round(family.km ?? 0) }} km dal camp
                </p>
                <div v-if="suggested" class="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-sm">
                  <p class="text-default">
                    Consigliato: <span class="font-medium">{{ lodgingName(suggested) }}</span>
                    <span class="text-muted"> · {{ lodgingLine(suggested) }}</span>
                  </p>
                  <p v-if="family.otherNeeds.length" class="flex w-full items-start gap-1.5 text-warning">
                    <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    Verifica tu: {{ family.otherNeeds.join(', ') }}
                  </p>
                  <UButton
                    class="pointer-coarse:min-h-11"
                    size="sm"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-check"
                    label="Assegna"
                    :aria-label="`Assegna ${lodgingName(suggested)} a ${family.familyName}`"
                    :disabled="saving !== null"
                    @click="assignFamily(family, suggested.id)"
                  />
                </div>
                <p v-if="noSuggestion" class="text-sm text-muted">{{ noSuggestion }}</p>
              </template>
            </div>
            <UFormField label="Alloggio" class="w-full shrink-0 md:w-72">
              <USelectMenu
                :model-value="family.lodgingId ?? undefined"
                :items="choices.get(family.id) ?? []"
                value-key="value"
                placeholder="Nessun alloggio"
                :search-input="data.lodgings.length > 8 ? { placeholder: 'Cerca un alloggio' } : false"
                :disabled="!data.editable || saving !== null || !forFamilies"
                :loading="saving === family.id"
                :aria-label="`Alloggio di ${family.familyName}`"
                clear
                class="w-full"
                @update:model-value="value => assignFamily(family, value as string | null | undefined)"
              />
            </UFormField>
          </li>
        </ul>
      </IcSection>

      <IcSection
        v-for="team in STAFF_TEAMS"
        :key="team"
        :title="enumLabel('staffTeam', team)"
        description="Chi è convocato alla sessione. Più persone possono dormire nello stesso alloggio, mai con una famiglia."
      >
        <UEmpty
          v-if="!staffByTeam[team].length"
          :icon="enumMeta('staffTeam', team).icon"
          :title="`Nessuna persona ${OF_TEAM[team]} convocata`"
          description="Qui compaiono le persone convocate alla sessione, finché non rifiutano."
        />
        <ul v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
          <li
            v-for="person in staffByTeam[team]"
            :key="person.id"
            class="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
          >
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <span class="font-semibold text-highlighted">{{ person.name }}</span>
              <IcStatusBadge kind="convocationStatus" :value="person.status" />
            </div>
            <UFormField label="Alloggio" class="w-full shrink-0 md:w-72">
              <USelectMenu
                :model-value="person.lodgingId ?? undefined"
                :items="staffChoices"
                value-key="value"
                placeholder="Nessun alloggio"
                :search-input="data.lodgings.length > 8 ? { placeholder: 'Cerca un alloggio' } : false"
                :disabled="!data.editable || saving !== null || !worksOn(team)"
                :loading="saving === person.id"
                :aria-label="`Alloggio di ${person.name}`"
                clear
                class="w-full"
                @update:model-value="value => assignStaff(person, value as string | null | undefined)"
              />
            </UFormField>
          </li>
        </ul>
      </IcSection>

      <IcSection
        title="Schema della sessione"
        description="Località per località, chi dorme in ogni alloggio: è lo schema del PDF, con il telefono del referente famiglia."
      >
        <div v-for="group in layout" :key="group.location" class="mb-8 last:mb-0">
          <h3 class="mb-3 font-semibold text-highlighted">{{ group.label }}</h3>
          <ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <li
              v-for="item in group.items"
              :key="item.id"
              class="rounded-lg border p-4"
              :class="item.family || item.staff.length ? 'border-default bg-elevated' : 'border-dashed border-default'"
            >
              <p class="font-semibold text-highlighted">{{ item.name }}</p>
              <p class="text-sm text-muted">{{ lodgingLine(item) }}</p>
              <p v-if="item.description" class="text-sm text-muted">{{ item.description }}</p>
              <p v-if="item.family" class="mt-2 flex items-center gap-1.5 text-sm">
                <UIcon name="i-lucide-heart-handshake" class="size-4 shrink-0 text-muted" aria-hidden="true" />
                <span class="font-medium text-default">{{ item.family.familyName }}</span>
                <span v-if="forFamilies" class="text-muted">· {{ people(item.family) }}</span>
              </p>
              <p v-else-if="item.staff.length" class="mt-2 flex items-start gap-1.5 text-sm">
                <UIcon name="i-lucide-id-card" class="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />
                <span class="text-default">{{ item.staff.map(person => person.name).join(', ') }}</span>
              </p>
              <p v-else class="mt-2 text-sm text-muted">Libero</p>
              <p
                v-for="warning in warningsShown(item)"
                :key="warning"
                class="mt-1 flex items-start gap-1.5 text-sm text-warning"
              >
                <UIcon name="i-lucide-triangle-alert" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {{ warning }}
              </p>
            </li>
          </ul>
        </div>
      </IcSection>
    </template>
  </div>
</template>
