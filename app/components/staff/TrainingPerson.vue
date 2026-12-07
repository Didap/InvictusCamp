<script setup lang="ts">
import { fieldMode, formText } from '#shared/content/forms'
import type { StaffTrainingDetail } from '#shared/types/staff'
import type { StaffTeam } from '#shared/utils/constants'
import { ageOn, todayIso } from '#shared/utils/dates'
import { formatAge, formatDay, formatTown, fullName } from '#shared/utils/format'
import { teamPath } from '#shared/utils/routes'

// A person of staff or v-team as the training area reads them (docs/spec.md 3.18, §8): contacts, the personal sheet
// without the health section and the contract formula, the identity document and the certificates, the trainings
// that interest them. Never the review, the application, availability, convocations or signatures.
const props = defineProps<{ team: StaffTeam; userId: string }>()

const { label } = useEnums()
const today = todayIso()
const { data: person, error } = await useApiFetch<StaffTrainingDetail>(() => `/api/admin/staff/${props.userId}`)

// An old link, or a change of team, moves to the page under the person's team.
watch(
  () => person.value?.team,
  value => {
    if (value && value !== props.team) navigateTo(teamPath(value, props.userId), { replace: true })
  },
  { immediate: true },
)

const name = computed(() => (person.value ? fullName(person.value) : ''))
const contacts = computed(() => {
  const p = person.value
  if (!p) return []
  return [
    { label: 'Email', value: p.email },
    { label: 'Telefono', value: p.phone, action: whatsappLink(p.phone) },
  ]
})

/** The personal data of the sheet, as the form of the team asks them (codice fiscale and residence for the courses). */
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
  ].filter(({ asked, value }) => asked || value)
})
const documentFiles = computed(() => Object.fromEntries((person.value?.documents ?? []).map(doc => [doc.id, doc.file])))
</script>

<template>
  <IcPage :title="person ? name : label('staffTeam', team)" :back="teamPath(team)" width="wide">
    <template v-if="person" #actions>
      <UButton
        :to="`/admin/comunicazioni/nuova?userIds=${person.userId}`"
        icon="i-lucide-mail"
        label="Scrivi"
        color="neutral"
        variant="outline"
      />
    </template>

    <UEmpty
      v-if="error || !person"
      icon="i-lucide-user-x"
      title="Persona non trovata"
      :description="error ? apiErrorMessage(error, 'Non riesco a caricare la persona') : undefined"
      :actions="[{ label: 'Torna all’elenco', icon: 'i-lucide-arrow-left', to: teamPath(team) }]"
    />

    <div v-else class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <aside class="space-y-8 lg:order-2">
        <IcSection title="Stato">
          <div class="flex flex-wrap items-center gap-2">
            <IcStatusBadge kind="staffStatus" :value="person.status" size="lg" />
            <IcStatusBadge kind="staffTeam" :value="person.team" />
          </div>
        </IcSection>
        <IcSection title="Contatti">
          <IcDataList :items="contacts" />
        </IcSection>
      </aside>

      <div class="min-w-0 space-y-8 lg:order-1">
        <IcSection title="Scheda personale" description="Senza i dati sulla salute e senza la formula contrattuale.">
          <div class="space-y-6">
            <IcDataList v-if="sheet.length" :items="sheet" :columns="2" />
            <FamiliesQuestionnaireAnswers
              :answers="person.sheet.answers"
              :form="person.sheet.form"
              :hidden="person.sheet.hidden"
              :files="documentFiles"
            />
          </div>
        </IcSection>

        <IcSection title="Documento d’identità e attestati" description="Caricati dalla persona.">
          <p v-if="!person.documents.length" class="text-muted">Nessun documento caricato.</p>
          <ul v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
            <li v-for="doc in person.documents" :key="doc.id" class="space-y-1 px-4 py-3">
              <IcFileLink :file="doc.file" :label="doc.title" />
              <p class="text-sm text-muted">
                {{ label('personalDocumentCategory', doc.category) }} · caricato il
                {{ formatDay(todayIso(new Date(doc.createdAt))) }}
              </p>
            </li>
          </ul>
        </IcSection>

        <IcSection title="Formazione" description="Le formazioni proposte che le interessano.">
          <p v-if="!person.training.length" class="text-muted">Nessuna indicata.</p>
          <ul v-else class="list-disc space-y-1 pl-5">
            <li v-for="training in person.training" :key="training.id">{{ training.title }}</li>
          </ul>
        </IcSection>
      </div>
    </div>
  </IcPage>
</template>
