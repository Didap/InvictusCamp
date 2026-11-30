<script setup lang="ts">
import type { FamilyHomeDto } from '#shared/types/families'
import { GUEST_AGE } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { formatDayRange, plural, relativeDay } from '#shared/utils/format'

// The family home: a greeting, what is left to do as a short checklist, the invitations to answer
// (A1's FamilyInvitations) and the next confirmed session.
const { data: home, refresh } = await useApiFetch<FamilyHomeDto>('/api/family/home')

interface Step {
  id: string
  done: boolean
  title: string
  description: string
  to: string
  action: string
}

const steps = computed<Step[]>(() => {
  const h = home.value
  if (!h) return []
  const confirmed = h.formStatus === 'submitted'
  const familyData = h.questionsToAnswer
    ? {
        title: `Rispondi a ${plural(h.questionsToAnswer, 'domanda', 'domande')} dei dati della famiglia`,
        description: 'Abbiamo cambiato qualche domanda dopo che hai confermato i tuoi dati.',
        action: 'Rispondi',
      }
    : confirmed
      ? { title: 'Dati della famiglia confermati', description: 'Puoi cambiarli quando vuoi.', action: 'Compila' }
      : {
          title: 'Compila i dati della famiglia',
          description: 'Dove abiti, chi fa parte della tua famiglia, le sessioni che preferisci.',
          action: 'Compila',
        }
  return [
    { id: 'familyData', done: confirmed && !h.questionsToAnswer, to: '/famiglia/profilo', ...familyData },
    {
      id: 'cards',
      done: confirmed && h.cardsToComplete === 0 && h.cardsToUpdate === 0,
      title: !confirmed
        ? 'Completa le schede dei componenti'
        : h.cardsToComplete
          ? `Completa ${plural(h.cardsToComplete, 'scheda', 'schede')}`
          : h.cardsToUpdate
            ? `Rispondi alle domande nuove in ${plural(h.cardsToUpdate, 'scheda', 'schede')}`
            : `Schede dei componenti compilate: ${h.memberCount}`,
      description: confirmed
        ? h.cardsToUpdate && !h.cardsToComplete
          ? 'Abbiamo cambiato qualche domanda dopo che le hai compilate.'
          : 'Nome, parentela e data di nascita di ogni persona della famiglia.'
        : 'Le creiamo noi, una per persona, quando confermi i dati della famiglia.',
      to: '/famiglia/membri',
      action: 'Compila',
    },
    {
      id: 'consent',
      done: h.healthConsent,
      title: h.healthConsent ? 'Consenso ai dati sulla salute dato' : 'Decidi sul consenso ai dati sulla salute',
      description: h.healthConsent
        ? 'Puoi indicare la disabilità e i bisogni di supporto di ogni componente.'
        : 'Serve per indicare la disabilità e i bisogni di supporto. Puoi ritirarlo quando vuoi.',
      to: '/famiglia/membri#consenso',
      action: 'Leggi',
    },
    {
      id: 'signatures',
      done: h.pendingSignatures === 0,
      title: h.pendingSignatures
        ? `${plural(h.pendingSignatures, 'documento', 'documenti')} da firmare o da leggere`
        : 'Nessun documento da firmare o da leggere',
      description: h.pendingSignatures
        ? 'Per firmare ricevi un codice via email; per gli altri confermi la lettura.'
        : 'Quando il camp te ne chiede uno, lo trovi qui.',
      to: '/famiglia/documenti',
      action: 'Apri',
    },
    // Only while there is one to answer: the questionnaire of a session that just ended.
    ...(h.openFeedback
      ? [
          {
            id: 'feedback',
            done: false,
            title: 'Rispondi al questionario di fine sessione',
            description: `Com’è andata «${h.openFeedback.title}»? Bastano pochi minuti.`,
            to: `/famiglia/questionario/${h.openFeedback.sessionId}`,
            action: 'Rispondi',
          },
        ]
      : []),
  ]
})

const doneCount = computed(() => steps.value.filter(step => step.done).length)
/** The first step still to do carries the one primary button of the page. */
const nextStepId = computed(() => steps.value.find(step => !step.done)?.id)

const today = todayIso()
const when = computed(() => {
  const session = home.value?.nextSession
  if (!session) return ''
  return session.startDate <= today ? 'in corso' : relativeDay(session.startDate, today)
})
</script>

<template>
  <IcPage :title="home ? `Ciao ${home.firstName}` : 'Home'" width="narrow">
    <p v-if="home" class="mb-8 max-w-prose text-muted">
      Qui trovi cosa resta da fare per la {{ home.familyName }} e la tua prossima sessione al camp.
    </p>

    <UAlert
      v-if="home?.guestAge === 'out'"
      class="mb-8"
      color="warning"
      variant="subtle"
      icon="i-lucide-info"
      title="Sull’età dei ragazzi che accogliamo"
      :description="`Il camp è pensato per ragazzi e ragazze tra i ${GUEST_AGE.min} e i ${GUEST_AGE.max} anni, e dalle date di nascita che hai inserito nessuno rientra in questa fascia. La tua richiesta resta registrata: la valutiamo e ti scriviamo.`"
      :actions="[
        { label: 'Controlla le date di nascita', to: '/famiglia/membri', color: 'neutral', variant: 'outline' },
      ]"
    />

    <div class="mb-8 empty:hidden">
      <SessionsFamilyInvitations @answered="refresh" />
    </div>

    <IcSection
      title="Cosa fare adesso"
      :description="
        doneCount === steps.length
          ? 'Hai fatto tutto. Ti scriviamo quando ci sono novità.'
          : `${doneCount} di ${steps.length} fatti`
      "
    >
      <ol class="divide-y divide-default rounded-lg border border-default bg-elevated">
        <li v-for="step in steps" :key="step.id" class="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
          <UIcon
            :name="step.done ? 'i-lucide-circle-check' : 'i-lucide-circle-dashed'"
            class="size-6 shrink-0"
            :class="step.done ? 'text-success' : 'text-warning'"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1 basis-48">
            <p class="font-semibold text-highlighted">{{ step.title }}</p>
            <p class="text-sm text-muted">{{ step.description }}</p>
          </div>
          <UBadge
            v-if="step.done"
            color="success"
            variant="subtle"
            icon="i-lucide-check"
            label="Fatto"
            class="shrink-0"
          />
          <UButton
            v-else
            :to="step.to"
            :label="step.action"
            trailing-icon="i-lucide-arrow-right"
            :color="step.id === nextStepId ? 'primary' : 'neutral'"
            :variant="step.id === nextStepId ? 'solid' : 'outline'"
            class="shrink-0 pointer-coarse:min-h-11"
          />
        </li>
      </ol>
    </IcSection>

    <IcSection title="La tua prossima sessione">
      <div v-if="home?.nextSession" class="rounded-lg border border-default bg-elevated p-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="text-lg font-bold text-highlighted">{{ home.nextSession.title }}</p>
            <p class="mt-1">
              {{ formatDayRange(home.nextSession.startDate, home.nextSession.endDate, 'long') }}
              <span class="text-muted">· {{ when }}</span>
            </p>
            <p class="mt-1 text-muted">{{ home.nextSession.location }}</p>
          </div>
          <IcStatusBadge kind="participationStatus" :value="home.nextSession.status" />
        </div>
      </div>
      <p v-else class="max-w-prose text-muted">
        Non hai ancora una sessione confermata. Quando il camp ti invita a una sessione ricevi un’email e trovi l’invito
        in questa pagina.
      </p>
      <UButton
        to="/famiglia/sessioni"
        label="Vedi le tue sessioni"
        variant="link"
        trailing-icon="i-lucide-arrow-right"
        class="mt-3 px-0 pointer-coarse:min-h-11"
      />
    </IcSection>
  </IcPage>
</template>
