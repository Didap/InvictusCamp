<script setup lang="ts">
import { hasHealthData } from '#shared/schemas/families'
import type { FamilyMemberCard, FamilyMembersResponse, OwnFamilyMember } from '#shared/types/families'
import { enumMeta } from '#shared/utils/constants'
import {
  andList,
  isCardToFill,
  isEmptyCard,
  memberLine,
  memberName,
  plural,
  releaseDataMissing,
} from '#shared/utils/format'

// The members of the family. Health details (disability) only after the explicit consent, which the
// family gives or withdraws at the bottom of the page (docs/spec.md, 3.8).
const api = useApi()
const saveWithReleases = useSignedReleases()
const confirm = useConfirm()
const { data, refresh } = await useApiFetch<FamilyMembersResponse>('/api/family/members')

const members = computed(() => data.value?.members ?? [])
const consent = computed(() => Boolean(data.value?.healthDataConsentAt))
const withHealth = computed(() => members.value.filter(member => member.health && hasHealthData(member.health)).length)
/** The cards come from the family data: until it is confirmed there is only the account holder's. */
const confirmed = computed(() => data.value?.formStatus === 'submitted')
/** The cards that ask «Compila»: to complete, or with questions to answer. */
const toFill = computed(() => members.value.filter(isCardToFill))
/** The first card to fill in carries the one primary button of the page: one to complete before one with questions. */
const nextCardId = computed(() => (toFill.value.find(member => member.toComplete) ?? toFill.value[0])?.id)

const description = computed(() => {
  const people = plural(members.value.length, 'persona', 'persone')
  return toFill.value.length ? `${people}, ${toFill.value.length} da compilare.` : `${people}.`
})

// The home links to #consenso: the page body scrolls inside the dashboard panel, not the window.
const route = useRoute()
onMounted(() => {
  if (route.hash === '#consenso') nextTick(() => document.getElementById('consenso')?.scrollIntoView())
})

const formOpen = ref(false)
const editing = ref<FamilyMemberCard | null>(null)

function openForm(member: FamilyMemberCard | null) {
  editing.value = member
  formOpen.value = true
}

/** Who the others' relationship refers to: the young people with a condition, by first name. */
const reference = computed(() =>
  andList(
    members.value.flatMap(member =>
      member.kind === 'young' && member.health?.hasDisability && member.firstName ? [member.firstName] : [],
    ),
  ),
)

const idDocument = enumMeta('personalDocumentCategory', 'id_document')
const idOpen = ref(false)
const idMember = ref<FamilyMemberCard | null>(null)

function openIdUpload(member: FamilyMemberCard) {
  idMember.value = member
  idOpen.value = true
}

async function idUploaded() {
  idOpen.value = false
  await refresh()
}

/** The name, or "Adulto 2" while the card is empty. */
const title = (member: OwnFamilyMember) => memberName(member, members.value)

function summary(member: OwnFamilyMember): string {
  if (isEmptyCard(member)) {
    return 'Scheda da compilare: nome, genere, parentela, data di nascita, luogo di nascita, codice fiscale'
  }
  // A card filled in before the release asked for them (02/12/2026), or of someone who now signs alone.
  const missing = releaseDataMissing({
    ...member,
    holder: member.isHolder,
    hasDisability: member.health?.hasDisability ?? false,
  })
  return missing.length ? `${memberLine(member)} · Da aggiungere: ${andList(missing)}` : memberLine(member)
}

async function remove(member: OwnFamilyMember) {
  const ok = await confirm({
    title: `Rimuovere ${title(member)}?`,
    description:
      'Verranno cancellati i suoi dati, compresi quelli sulla salute. I documenti caricati restano tra i documenti della famiglia.',
    confirmLabel: 'Rimuovi',
    danger: true,
  })
  if (!ok) return
  try {
    const url: string = `/api/family/members/${member.id}`
    const removed = await saveWithReleases(query => api(url, { method: 'DELETE', query }).then(() => true))
    if (!removed) return
    notifySuccess('Componente rimosso', title(member))
    await refresh()
  } catch (error) {
    notifyError(error, 'Componente non rimosso')
  }
}
</script>

<template>
  <IcPage title="Componenti" width="narrow">
    <template v-if="confirmed" #actions>
      <UButton
        icon="i-lucide-user-plus"
        aria-label="Aggiungi un componente"
        :color="nextCardId ? 'neutral' : 'primary'"
        :variant="nextCardId ? 'outline' : 'solid'"
        class="pointer-coarse:min-h-11"
        @click="openForm(null)"
      >
        <span class="sm:hidden">Aggiungi</span>
        <span class="hidden sm:inline">Aggiungi un componente</span>
      </UButton>
    </template>

    <UAlert
      v-if="data && !confirmed"
      class="mb-8"
      color="info"
      variant="subtle"
      icon="i-lucide-info"
      title="Prima conferma i dati della famiglia"
      description="Ci dici quante persone ne fanno parte e creiamo una scheda per ognuna: poi le completi qui."
      :actions="[
        { label: 'Vai ai dati della famiglia', to: '/famiglia/profilo', trailingIcon: 'i-lucide-arrow-right' },
      ]"
    />

    <IcSection title="La tua famiglia" :description="description">
      <ul v-if="members.length" class="divide-y divide-default rounded-lg border border-default bg-elevated">
        <li v-for="member in members" :key="member.id" class="flex flex-wrap items-center gap-3 p-4">
          <div class="min-w-0 flex-1 basis-56">
            <p class="flex flex-wrap items-center gap-2 font-semibold text-highlighted">
              {{ title(member) }}
              <UBadge
                v-if="member.isReferent"
                color="primary"
                variant="subtle"
                icon="i-lucide-star"
                label="Referente famiglia"
              />
              <UBadge
                v-if="member.toComplete"
                color="warning"
                variant="subtle"
                icon="i-lucide-file-pen-line"
                label="Da compilare"
              />
              <UBadge
                v-else-if="member.questionsToAnswer"
                color="warning"
                variant="subtle"
                icon="i-lucide-message-circle-question"
                :label="plural(member.questionsToAnswer, 'domanda a cui rispondere', 'domande a cui rispondere')"
              />
            </p>
            <p class="text-sm text-muted">{{ summary(member) }}</p>
            <p v-if="member.hasIdDocument" class="mt-1 flex items-center gap-1.5 text-sm text-muted">
              <UIcon :name="idDocument.icon" class="size-4 shrink-0" aria-hidden="true" />
              {{ idDocument.label }} caricato
            </p>
            <p v-if="member.health?.hasDisability" class="mt-1 flex items-center gap-1.5 text-sm text-muted">
              <UIcon name="i-lucide-lock" class="size-4 shrink-0" aria-hidden="true" />
              Patologia o disabilità indicata, dati sulla salute riservati
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="!isEmptyCard(member) && !member.hasIdDocument"
              :icon="idDocument.icon"
              :label="`Carica il ${idDocument.label.toLowerCase()}`"
              color="neutral"
              variant="outline"
              class="pointer-coarse:min-h-11"
              :aria-label="`Carica il ${idDocument.label.toLowerCase()} di ${title(member)}`"
              @click="openIdUpload(member)"
            />
            <UButton
              icon="i-lucide-pencil"
              :label="isCardToFill(member) ? 'Compila' : 'Modifica'"
              :color="member.id === nextCardId ? 'primary' : 'neutral'"
              :variant="member.id === nextCardId ? 'solid' : 'outline'"
              class="pointer-coarse:min-h-11"
              :aria-label="`${isCardToFill(member) ? 'Compila la scheda' : 'Modifica'} ${title(member)}`"
              @click="openForm(member)"
            />
            <UButton
              v-if="!member.isHolder"
              icon="i-lucide-trash-2"
              color="neutral"
              variant="ghost"
              class="pointer-coarse:min-h-11 pointer-coarse:min-w-11 justify-center"
              :aria-label="`Rimuovi ${title(member)}`"
              @click="remove(member)"
            />
          </div>
        </li>
      </ul>
      <UEmpty
        v-else-if="confirmed"
        icon="i-lucide-users"
        title="Nessun componente"
        description="Aggiungi le persone della tua famiglia, a partire da te."
        :actions="[{ label: 'Aggiungi un componente', icon: 'i-lucide-user-plus', onClick: () => openForm(null) }]"
      />
    </IcSection>

    <IcSection
      id="consenso"
      title="Dati sulla salute"
      description="Il consenso per indicare disabilità, allergie e intolleranze."
    >
      <FamiliesHealthConsent
        :consent-at="data?.healthDataConsentAt ?? null"
        :members-with-health="withHealth"
        :health-documents="data?.healthDocuments ?? 0"
        @changed="refresh"
      />
    </IcSection>

    <FamiliesMemberFormScreen
      v-if="data"
      v-model:open="formOpen"
      :member="editing"
      :consent="consent"
      :reference="reference"
      :forms="data.forms"
      :files="data.files"
      @saved="refresh"
      @stale="refresh"
    />
    <IcScreen
      v-model:open="idOpen"
      :title="`${idDocument.label} di ${idMember ? title(idMember) : ''}`"
      description="Nel gestionale lo vedete solo voi e chi organizza il camp. Lo ritrovi nella pagina Documenti."
    >
      <template #body>
        <FamiliesDocumentUploadForm v-if="idMember" :members="members" :member="idMember.id" @uploaded="idUploaded" />
      </template>
    </IcScreen>
  </IcPage>
</template>
