<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { adminNotesSchema } from '#shared/schemas/families'
import type { AdminFamilyDetail, FamilyMemberDto } from '#shared/types/families'
import {
  canBeReferent,
  formatDateTime,
  formatTown,
  fullName,
  isEmptyCard,
  memberLine,
  memberName,
  plural,
} from '#shared/utils/format'

// The record of one family for the administration: data and contacts, members (health details only
// in the reserved section, loaded on demand), sessions (A1), questionnaire, personal documents,
// signatures (A4), internal notes; "Aggiungi a una sessione" (A1's endpoint), "Scrivi alla
// famiglia" (A5's composer) and, in the menu, "Elimina l’account".
const route = useRoute()
const familyId = computed(() => String(route.params.id))
const api = useApi()
const {
  data: family,
  error,
  refresh,
} = await useApiFetch<AdminFamilyDetail>(() => `/api/admin/families/${familyId.value}`)

const contacts = computed(() => {
  const f = family.value
  if (!f) return []
  const phone = f.phone ?? f.referent.phone
  return [
    { label: 'Referente famiglia', value: fullName(f.referent) },
    { label: 'Email', value: f.referent.email },
    { label: 'Telefono', value: phone, action: whatsappLink(phone) },
    { label: 'Indirizzo', value: f.address },
    { label: 'Città', value: formatTown(f) },
    { label: 'Regione', value: f.region },
    { label: 'Registrata il', value: formatDateTime(f.createdAt) },
    { label: 'Ultimo accesso', value: f.referent.lastLoginAt ? formatDateTime(f.referent.lastLoginAt) : 'Mai' },
    {
      label: 'Informativa privacy',
      value: f.privacyConsentAt ? `Letta il ${formatDateTime(f.privacyConsentAt)}` : 'Non ancora letta',
    },
  ]
})

function memberSummary(member: FamilyMemberDto): string {
  return isEmptyCard(member) ? 'Scheda non ancora compilata dalla famiglia' : memberLine(member, true)
}

/** What the release reads of each card, by id; a card filled in before 02/12/2026 has none of it. */
const releaseLines = computed(
  () =>
    new Map(
      (family.value?.members ?? []).map(member => [
        member.id,
        [
          member.birthPlace && `Nascita: ${member.birthPlace}`,
          member.fiscalCode && `C.F. ${member.fiscalCode}`,
          member.email,
          member.phone,
          member.underGuardianship && 'Con tutore o amministratore di sostegno',
        ]
          .filter(Boolean)
          .join(' · '),
      ]),
    ),
)

// ─── Referenti: li indica il camp, mai la famiglia; ne resta sempre almeno uno ───
const referents = computed(() => family.value?.members.filter(member => member.isReferent).length ?? 0)

const memberActions = computed(
  () => new Map((family.value?.members ?? []).map(member => [member.id, actionsOf(member)])),
)

function actionsOf(member: FamilyMemberDto): DropdownMenuItem[] {
  if (member.isReferent) {
    return referents.value > 1
      ? [{ label: 'Togli referente', icon: 'i-lucide-star-off', onSelect: () => setReferent(member, false) }]
      : []
  }
  return canBeReferent(member)
    ? [{ label: 'Rendi referente', icon: 'i-lucide-star', onSelect: () => setReferent(member, true) }]
    : []
}

async function setReferent(member: FamilyMemberDto, isReferent: boolean) {
  const url: string = `/api/admin/families/${familyId.value}/members/${member.id}/referent`
  try {
    const updated = await api<FamilyMemberDto>(url, { method: 'PUT', body: { isReferent } })
    // Nothing else of the record depends on it: the member as it is now, without reading the family again. The data
    // of useFetch is shallow: the record is replaced, not changed in place.
    if (family.value) {
      const members = family.value.members.map(item => (item.id === updated.id ? updated : item))
      family.value = { ...family.value, members }
    }
    notifySuccess(isReferent ? 'Ora è referente' : 'Non è più referente', fullName(member))
  } catch (error) {
    notifyError(error, 'Referente non cambiato')
  }
}

const writeTo = computed(() =>
  family.value ? `/admin/comunicazioni/nuova?userIds=${family.value.referent.userId}` : '/admin/comunicazioni/nuova',
)

// ─── Elimina l’account ───
const deleteAccount = useDeleteAccount()
/** Deleting an account is the general area's (docs/spec.md 3.18). */
const { general } = useAdminAreas()
const moreItems = computed(() =>
  general.value
    ? [[{ label: 'Elimina l’account', icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: removeAccount }]]
    : [],
)
async function removeAccount() {
  const referent = family.value?.referent
  if (referent && (await deleteAccount(referent.userId, fullName(referent)))) await navigateTo('/admin/famiglie')
}

// ─── Aggiungi a una sessione ───
const addOpen = ref(false)
const historyKey = ref(0)
async function onAdded() {
  historyKey.value++
  await refresh()
}

// ─── Dati della famiglia, modificati per suo conto ───
const editOpen = ref(false)
async function onDataSaved() {
  editOpen.value = false
  await refresh()
}

// ─── Tag: saved at every change ───
const { tags } = useFamilyTags()
const tagItems = computed(() => tags.value.map(tag => ({ label: tag.name, value: tag.id, chip: { color: tag.color } })))
const tagsOpen = ref(false)
// The menu shows the choice at once and the saves go one after the other, so quick picks build on each other and
// the last one wins on the server too. A failed save drops the ones queued after it (they built on it) and reloads.
const savingTags = ref(false)
let tagSaves: Promise<unknown> = Promise.resolve()
let tagFailures = 0
function saveTags(ids: string[]) {
  if (!family.value) return
  family.value = { ...family.value, tags: ids }
  savingTags.value = true
  const url: string = `/api/admin/families/${family.value.id}/tags`
  const failures = tagFailures
  const save = tagSaves
    .then(() =>
      failures === tagFailures ? api<{ tags: string[] }>(url, { method: 'PUT', body: { tags: ids } }) : undefined,
    )
    .catch(async error => {
      tagFailures++
      notifyError(error, 'Tag non salvati')
      await refresh()
    })
  tagSaves = save
  save.finally(() => {
    if (tagSaves === save) savingTags.value = false
  })
}

// ─── Note interne ───
const notes = reactive({ adminNotes: '' })
watch(
  () => family.value?.adminNotes,
  value => {
    notes.adminNotes = value ?? ''
  },
  { immediate: true },
)
const notesChanged = computed(() => notes.adminNotes.trim() !== (family.value?.adminNotes ?? ''))
const savingNotes = ref(false)

async function saveNotes() {
  if (!family.value) return
  savingNotes.value = true
  try {
    const result = await api<{ adminNotes: string | null }>(`/api/admin/families/${family.value.id}/notes`, {
      method: 'PUT',
      body: notes,
    })
    family.value.adminNotes = result.adminNotes
    notifySuccess('Note salvate')
  } catch (error) {
    notifyError(error, 'Note non salvate')
  } finally {
    savingNotes.value = false
  }
}
</script>

<template>
  <IcPage :title="family?.name ?? 'Famiglia'" back="/admin/famiglie">
    <!-- A deleted account receives nothing and joins no session: its page is only to read. -->
    <template v-if="family && family.referent.status !== 'disabled'" #actions>
      <UButton :to="writeTo" icon="i-lucide-mail" color="neutral" variant="outline" aria-label="Scrivi alla famiglia">
        <span class="hidden md:inline">Scrivi alla famiglia</span>
      </UButton>
      <UButton icon="i-lucide-calendar-plus" aria-label="Aggiungi a una sessione" @click="addOpen = true">
        <span class="hidden md:inline">Aggiungi a una sessione</span>
      </UButton>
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
      v-if="error || !family"
      icon="i-lucide-search-x"
      title="Famiglia non trovata"
      description="Il link potrebbe essere sbagliato, oppure la famiglia non esiste più."
      :actions="[{ label: 'Torna alle famiglie', icon: 'i-lucide-arrow-left', to: '/admin/famiglie' }]"
    />

    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <IcStatusBadge kind="familyFormStatus" :value="family.formStatus" />
        <IcStatusBadge v-if="family.referent.status !== 'active'" kind="userStatus" :value="family.referent.status" />
        <span class="text-sm text-muted">{{ plural(family.members.length, 'componente', 'componenti') }}</span>
      </div>

      <IcSection title="Dati e contatti">
        <template #actions>
          <UButton
            label="Modifica i dati"
            icon="i-lucide-pencil"
            color="neutral"
            variant="outline"
            @click="editOpen = true"
          />
        </template>
        <IcDataList :items="contacts" :columns="3" />
      </IcSection>

      <IcSection
        title="Componenti"
        description="Senza dati sulla salute: quelli sono nella sezione riservata qui sotto. Chi è referente lo decidi tu, dal menu accanto a ogni adulto."
      >
        <ul v-if="family.members.length" class="divide-y divide-default rounded-lg border border-default bg-elevated">
          <li
            v-for="member in family.members"
            :key="member.id"
            class="relative flex flex-wrap items-center gap-x-3 gap-y-1 py-3 ps-4 pe-14"
          >
            <span class="font-semibold text-highlighted">{{ memberName(member, family.members) }}</span>
            <UBadge
              v-if="member.isReferent"
              color="primary"
              variant="subtle"
              icon="i-lucide-star"
              label="Referente famiglia"
            />
            <UBadge
              v-if="member.isHolder"
              color="neutral"
              variant="outline"
              icon="i-lucide-user-round"
              label="Account"
            />
            <span class="basis-full text-sm text-muted sm:basis-auto">{{ memberSummary(member) }}</span>
            <span v-if="releaseLines.get(member.id)" class="basis-full text-sm text-muted">{{
              releaseLines.get(member.id)
            }}</span>
            <div v-if="memberActions.get(member.id)?.length" class="absolute end-2 top-2">
              <UDropdownMenu :items="memberActions.get(member.id)" :content="{ align: 'end' }">
                <UButton
                  icon="i-lucide-ellipsis-vertical"
                  color="neutral"
                  variant="ghost"
                  class="pointer-coarse:min-h-11 pointer-coarse:min-w-11 justify-center"
                  :aria-label="`Azioni per ${memberName(member, family.members)}`"
                />
              </UDropdownMenu>
            </div>
          </li>
        </ul>
        <p v-else class="text-muted">La famiglia non ha ancora indicato i componenti.</p>
      </IcSection>

      <IcSection
        title="Dati sulla salute"
        description="Dati particolari (art. 9 GDPR): solo qui, mai in liste, email o note."
      >
        <template #actions>
          <UBadge color="neutral" variant="outline" icon="i-lucide-lock" label="Riservato" />
        </template>
        <FamiliesReservedHealth :family-id="family.id" :consent-at="family.healthDataConsentAt" />
      </IcSection>

      <IcSection title="Sessioni">
        <SessionsFamilyHistory :key="historyKey" :family-id="family.id" />
      </IcSection>

      <IcSection
        title="Le risposte della famiglia"
        :description="
          family.formSubmittedAt
            ? `Dati confermati il ${formatDateTime(family.formSubmittedAt)}.`
            : 'La famiglia non ha ancora confermato i suoi dati.'
        "
      >
        <template #actions>
          <IcStatusBadge kind="familyFormStatus" :value="family.formStatus" />
        </template>
        <FamiliesQuestionnaireAnswers
          :answers="family.formAnswers"
          :form="family.form"
          :hidden="family.hiddenQuestions"
        />
      </IcSection>

      <IcSection
        title="Documenti personali"
        description="Caricati dalla famiglia: certificati, diagnosi, documenti. Aprire un certificato, una diagnosi o il file di una scheda resta registrato."
      >
        <FamiliesDocumentsList v-if="family.documents.length" :documents="family.documents" />
        <p v-else class="text-muted">La famiglia non ha ancora caricato documenti.</p>
      </IcSection>

      <IcSection title="Firme" description="Le risorse assegnate alla famiglia, da firmare o da leggere.">
        <DocumentsUserSignatures :user-id="family.referent.userId" />
      </IcSection>

      <IcSection title="Tag" description="La famiglia non li vede mai.">
        <div class="flex max-w-prose flex-wrap items-end gap-3">
          <UFormField label="Tag della famiglia" class="min-w-0 flex-1 basis-64">
            <USelectMenu
              :model-value="family.tags"
              :items="tagItems"
              value-key="value"
              multiple
              placeholder="Nessun tag"
              :loading="savingTags"
              class="w-full"
              @update:model-value="value => saveTags(value as string[])"
            />
          </UFormField>
          <UButton
            label="Gestisci i tag"
            icon="i-lucide-tags"
            color="neutral"
            variant="ghost"
            @click="tagsOpen = true"
          />
        </div>
        <FamiliesTagsScreen v-model:open="tagsOpen" @deleted="() => refresh()" />
      </IcSection>

      <IcSection title="Note interne" description="La famiglia non le vede mai.">
        <UForm :schema="adminNotesSchema" :state="notes" class="max-w-prose space-y-4" @submit="saveNotes">
          <UFormField label="Note" name="adminNotes" hint="Facoltativo">
            <UTextarea v-model="notes.adminNotes" autoresize :rows="4" class="w-full" />
          </UFormField>
          <UButton
            type="submit"
            color="neutral"
            variant="outline"
            label="Salva le note"
            :disabled="!notesChanged"
            :loading="savingNotes"
          />
        </UForm>
      </IcSection>

      <IcScreen
        v-model:open="editOpen"
        title="Modifica i dati della famiglia"
        description="Per conto della famiglia: la modifica viene registrata. Email e nome del referente famiglia sono dell’account (Utenti)."
      >
        <template #body>
          <FamiliesFamilyDataForm :family="family" @saved="onDataSaved" />
        </template>
      </IcScreen>

      <FamiliesAddToSessionScreen
        v-model:open="addOpen"
        :family-id="family.id"
        :family-name="family.name"
        :active-session-ids="family.activeSessionIds"
        @added="onAdded"
      />
    </template>
  </IcPage>
</template>
