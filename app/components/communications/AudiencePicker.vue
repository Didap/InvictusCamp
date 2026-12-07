<script setup lang="ts">
import { AUDIENCE_TYPE_META, AUDIENCE_TYPES, type AudienceDraft } from '#shared/schemas/communications'
import { ID_LIST_MAX } from '#shared/schemas/common'
import type { Paginated } from '#shared/types/api'
import type { CommunicationSessionOption } from '#shared/types/communications'
import type { ContactListItem } from '#shared/types/contacts'
import type { AudienceType } from '#shared/types/domain'
import type { UserListItem } from '#shared/types/users'
import type { ContactKind, StaffTeam } from '#shared/utils/constants'
import { formatDayRange, fullName, plural } from '#shared/utils/format'

// Who a message goes to (docs/spec.md, 3.7): contacts of the «Anagrafica» (groups, types, single ones), the
// families of a session (by kind and status), the staff or v-team of a session (by team and status), or the people
// the message was opened from, who can only be taken off.
const draft = defineModel<AudienceDraft>({ required: true })
/**
 * `types`: the audiences offered, all of them when missing. Out of the general area (docs/spec.md 3.18, §9.1):
 * `contactKinds` the one kind of the Anagrafica the area writes to, without groups nor single contacts (the Anagrafica
 * is the general area's); `staffTeams` the team of a session it writes to.
 */
const props = defineProps<{
  sessions: CommunicationSessionOption[]
  types?: readonly AudienceType[]
  contactKinds?: readonly ContactKind[]
  staffTeams?: readonly StaffTeam[]
}>()

const api = useApi()
const { label, options } = useEnums()

const typeItems = computed(() =>
  AUDIENCE_TYPES.filter(type => !props.types || props.types.includes(type)).map(type => ({
    // As wide as the draft's type: the interested in a training are chosen from Formazione, not here.
    value: type as AudienceType,
    ...AUDIENCE_TYPE_META[type],
  })),
)
/** Checkboxes show the label only: an item's icon would replace the tick. */
const plain = (name: 'participationKind' | 'participationStatus' | 'convocationStatus' | 'staffTeam' | 'contactKind') =>
  options(name).map(({ value, label }) => ({ value, label }))
const kindItems = plain('participationKind')
const familyStatusItems = plain('participationStatus')
const staffTeamItems = plain('staffTeam')
// Kept to what the area writes to: a single choice is set, and its checkboxes are not shown.
// When the type is chosen (and the draft starts): one kind is set; with two (Famiglie and V-team) the checkboxes
// choose among them.
watch(
  () => draft.value.type,
  type => {
    if (props.contactKinds && type === 'contacts') {
      const kinds = props.contactKinds
      draft.value.contactKinds =
        kinds.length === 1 ? [...kinds] : draft.value.contactKinds.filter(k => kinds.includes(k))
      draft.value.groupIds = []
      draft.value.contactIds = []
    }
    if (props.staffTeams && type === 'session_staff') draft.value.staffTeams = [...props.staffTeams]
  },
  { immediate: true },
)
const staffStatusItems = plain('convocationStatus')
const contactKindItems = plain('contactKind')

const sessionItems = computed(() =>
  props.sessions.map(s => ({ value: s.id, label: s.title, description: formatDayRange(s.startDate, s.endDate) })),
)
const groupUi = { legend: 'mb-2 text-sm font-semibold text-default', fieldset: 'flex-wrap gap-x-5 gap-y-2' }
const forSession = computed(() => draft.value.type === 'session_families' || draft.value.type === 'session_staff')

// ─── Single people ─────────────────────────────────────────────────────────────────────────────────
interface Person {
  value: string
  label: string
  description: string
}
/** The names of the contacts and accounts seen so far, by id. */
const known = reactive(new Map<string, Person>())
const userPerson = (user: UserListItem): Person => ({
  value: user.id,
  label: fullName(user),
  description: `${user.familyName ?? label('userRole', user.role)} · ${user.email}`,
})
function contactPerson(contact: ContactListItem): Person {
  const name = fullName(contact)
  return {
    value: contact.id,
    label: name || contact.email,
    description: [label('contactKind', contact.kind), name && contact.email, contact.unsubscribed && 'disiscritto']
      .filter(Boolean)
      .join(' · '),
  }
}
/** The ids picked one by one, of the kind of people the audience is made of. */
const pickedIds = computed({
  get: () => (draft.value.type === 'users' ? draft.value.userIds : draft.value.contactIds),
  set: ids => {
    if (draft.value.type === 'users') draft.value.userIds = ids
    else draft.value.contactIds = ids
  },
})

const searchTerm = ref('')
const found = ref<Person[]>([])
const searching = ref(false)
let search = 0

async function findContacts(term: string) {
  const request = ++search
  searching.value = true
  try {
    const result = await api<Paginated<ContactListItem>>('/api/admin/contacts', {
      query: { q: term.trim() || undefined, pageSize: 25 },
    })
    if (request !== search) return
    found.value = result.items.map(contactPerson)
    for (const person of found.value) known.set(person.value, person)
  } catch (error) {
    notifyError(error, 'Ricerca non riuscita')
  } finally {
    if (request === search) searching.value = false
  }
}
watchDebounced(searchTerm, term => draft.value.type === 'contacts' && findContacts(term), { debounce: 250 })

/** Names of the people the composer was opened with (?userIds=, ?contactIds=) or a draft was saved with. */
async function loadPicked() {
  const missing = pickedIds.value.filter(id => !known.has(id)).slice(0, ID_LIST_MAX)
  if (!missing.length) return
  const query = { ids: missing.join(','), pageSize: ID_LIST_MAX }
  try {
    const people =
      draft.value.type === 'users'
        ? (await api<Paginated<UserListItem>>('/api/admin/users', { query })).items.map(userPerson)
        : (await api<Paginated<ContactListItem>>('/api/admin/contacts', { query })).items.map(contactPerson)
    for (const person of people) known.set(person.value, person)
  } catch (error) {
    notifyError(error, 'Non riesco a caricare le persone scelte')
  }
}
watch(
  () => draft.value.type,
  type => {
    if (type !== 'contacts' && type !== 'users') return
    loadPicked()
  },
  { immediate: true },
)

const picked = computed(() =>
  pickedIds.value.map(id => known.get(id) ?? { value: id, label: 'Persona', description: '' }),
)
const contactItems = computed(() => [
  ...picked.value,
  ...found.value.filter(person => !pickedIds.value.includes(person.value)),
])
function removePerson(id: string) {
  pickedIds.value = pickedIds.value.filter(value => value !== id)
}
</script>

<template>
  <div class="space-y-5">
    <URadioGroup
      v-if="typeItems.length > 1"
      v-model="draft.type"
      legend="A chi scrivi"
      :items="typeItems"
      variant="card"
      :ui="{ legend: 'mb-2 text-sm font-semibold text-default', fieldset: 'grid gap-2 sm:grid-cols-2' }"
    />

    <template v-if="forSession">
      <UFormField label="Sessione" name="audience.sessionId" required>
        <USelect v-model="draft.sessionId" :items="sessionItems" placeholder="Scegli una sessione" class="w-full" />
      </UFormField>

      <template v-if="draft.type === 'session_families'">
        <UFormField name="audience.kinds">
          <UCheckboxGroup
            v-model="draft.kinds"
            legend="Tipo di partecipazione"
            :items="kindItems"
            orientation="horizontal"
            :ui="groupUi"
          />
        </UFormField>
        <UFormField
          name="audience.statuses"
          help="Le famiglie selezionate non vedono ancora la sessione: scrivi loro dopo l’invito."
        >
          <UCheckboxGroup
            v-model="draft.familyStatuses"
            legend="Stato della partecipazione"
            :items="familyStatusItems"
            orientation="horizontal"
            :ui="groupUi"
          />
        </UFormField>
      </template>

      <template v-else>
        <UFormField v-if="!staffTeams" name="audience.teams">
          <UCheckboxGroup
            v-model="draft.staffTeams"
            legend="Squadra"
            :items="staffTeamItems"
            orientation="horizontal"
            :ui="groupUi"
          />
        </UFormField>
        <UFormField name="audience.statuses">
          <UCheckboxGroup
            v-model="draft.staffStatuses"
            legend="Stato della convocazione"
            :items="staffStatusItems"
            orientation="horizontal"
            :ui="groupUi"
          />
        </UFormField>
      </template>
    </template>

    <template v-if="draft.type === 'contacts' && contactKinds">
      <UFormField v-if="contactKinds.length > 1" name="audience.kinds">
        <UCheckboxGroup
          v-model="draft.contactKinds"
          legend="Tipi di contatto"
          :items="contactKindItems.filter(item => contactKinds!.includes(item.value as ContactKind))"
          orientation="horizontal"
          :ui="groupUi"
        />
      </UFormField>
      <p class="text-sm text-muted">
        Ricevono tutti i contatti di questi tipi dell’Anagrafica che accettano i messaggi: gruppi e singoli contatti li
        sceglie chi ha l’area Generale.
      </p>
    </template>
    <p v-else-if="draft.type === 'training'" class="text-sm text-muted">
      Ricevono le persone di staff e v-team che hanno detto che questa formazione gli interessa.
    </p>
    <template v-else-if="draft.type === 'contacts'">
      <p class="text-sm text-muted">
        Riceve chi è in almeno uno dei gruppi, dei tipi o dei contatti che scegli, una volta sola.
      </p>
      <UFormField label="Gruppi" name="audience.groupIds" help="I gruppi si creano in «Anagrafica».">
        <ContactsGroupSelect v-model="draft.groupIds" existing placeholder="Scegli uno o più gruppi" />
      </UFormField>
      <UFormField name="audience.kinds">
        <UCheckboxGroup
          v-model="draft.contactKinds"
          legend="Tipi di contatto"
          :items="contactKindItems"
          orientation="horizontal"
          :ui="groupUi"
        />
      </UFormField>
      <UFormField label="Singoli contatti" name="audience.contactIds">
        <USelectMenu
          v-model="draft.contactIds"
          v-model:search-term="searchTerm"
          :items="contactItems"
          value-key="value"
          multiple
          ignore-filter
          :loading="searching"
          :search-input="{ placeholder: 'Cerca per nome o email' }"
          class="w-full"
          @update:open="open => open && !found.length && findContacts('')"
        >
          <template #default>
            <span v-if="draft.contactIds.length" class="truncate">
              {{ plural(draft.contactIds.length, 'contatto scelto', 'contatti scelti') }}
            </span>
            <span v-else class="truncate text-dimmed">Cerca per nome o email</span>
          </template>
        </USelectMenu>
      </UFormField>
    </template>

    <ul
      v-if="(draft.type === 'contacts' || draft.type === 'users') && picked.length"
      class="flex flex-wrap gap-2"
      aria-label="Persone scelte"
    >
      <li v-for="person in picked" :key="person.value">
        <UBadge color="neutral" variant="outline" size="lg" :ui="{ base: 'gap-1 pe-1' }">
          {{ person.label }}
          <template #trailing>
            <UButton
              icon="i-lucide-x"
              size="xs"
              color="neutral"
              variant="ghost"
              :aria-label="`Togli ${person.label}`"
              @click="removePerson(person.value)"
            />
          </template>
        </UBadge>
      </li>
    </ul>
  </div>
</template>
