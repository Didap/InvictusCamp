<script setup lang="ts">
import { formText } from '#shared/content/forms'
import { feedbackAnswerSchema } from '#shared/schemas/feedback-answers'
import type { FamilyFeedbackForm } from '#shared/types/feedback'
import { isAnswered } from '#shared/utils/forms'
import { formatDateTime, formatDayRange } from '#shared/utils/format'
import { focusFirstError } from '~/utils/errors'

// The end-of-session questionnaire (docs/spec.md 3.13): a vote from 1 to 5 for each activity of the session,
// then the questions as the administration set them. Something must be filled in; once sent it cannot be changed.
const route = useRoute()
const sessionId = String(route.params.sessionId)
const { data, error, refresh } = await useApiFetch<FamilyFeedbackForm>(`/api/family/feedback/${sessionId}`)

const api = useApi()
const confirm = useConfirm()

const words = (id: string) => formText('feedback', data.value?.form.texts, id)
// No vote: an activity the family did not do.
const NO_VOTE = 'none'
const voteItems = computed(() => [
  { label: words('notDone').label, value: NO_VOTE },
  ...[1, 2, 3, 4, 5].map(vote => ({ label: String(vote), value: String(vote) })),
])
const votes = reactive<Record<string, string | undefined>>({})
const { fields, typed, visible, load, answers, problems } = useFormAnswers({
  key: 'feedback',
  sections: () => data.value?.form.sections ?? [],
})
load()

const payload = computed(() => ({
  votes: Object.fromEntries(
    Object.entries(votes)
      .filter(([, vote]) => vote && vote !== NO_VOTE)
      .map(([label, vote]) => [label, Number(vote)]),
  ),
  answers: Object.fromEntries(Object.entries(answers()).filter(([, answer]) => isAnswered(answer))),
  formRevision: data.value?.form.revision,
}))
const filled = computed(
  () => Object.keys(payload.value.votes).length > 0 || Object.keys(payload.value.answers).length > 0,
)

const sending = ref(false)
async function send() {
  const parsed = feedbackAnswerSchema.safeParse(payload.value)
  if (!parsed.success) return notifyError(parsed.error, 'Risposte non inviate')
  const ok = await confirm({
    title: 'Inviare le risposte?',
    description: 'Dopo l’invio non potrai più cambiarle.',
    confirmLabel: 'Invia',
  })
  if (!ok) return
  sending.value = true
  try {
    const url: string = `/api/family/feedback/${sessionId}`
    await api(url, { method: 'POST', body: parsed.data })
    notifySuccess('Risposte inviate', 'Grazie per il tempo che ci hai dedicato.')
    await refresh()
  } catch (error) {
    notifyError(error, 'Risposte non inviate')
    // Sent meanwhile from another device: the page turns to the thanks. The questions changed: the new ones.
    const before = typed.value
    await refresh()
    load(before)
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <IcPage title="Questionario" back="/famiglia/sessioni" width="narrow">
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Non riesco a caricare il questionario"
      :description="apiErrorMessage(error)"
      :actions="[{ label: 'Riprova', color: 'neutral', variant: 'outline', onClick: () => refresh() }]"
    />

    <template v-else-if="data">
      <p class="mb-8 text-muted">
        <span class="font-semibold text-highlighted">{{ data.session.title }}</span
        >,
        {{ formatDayRange(data.session.startDate, data.session.endDate, 'long') }}
      </p>

      <UEmpty
        v-if="data.sentAt"
        icon="i-lucide-message-square-heart"
        title="Grazie per le tue risposte"
        :description="`Le hai inviate il ${formatDateTime(data.sentAt)}. Ci aiutano a preparare le prossime sessioni.`"
        :actions="[{ label: 'Torna alle sessioni', color: 'neutral', variant: 'outline', to: '/famiglia/sessioni' }]"
      />

      <UForm v-else :state="fields" :validate="problems" class="grid gap-10" @submit="send" @error="focusFirstError">
        <p class="text-pretty whitespace-pre-line">{{ words('intro').label }}</p>

        <IcSection
          v-if="data.activities.length"
          :title="words('activities').label"
          :description="words('activities').help"
        >
          <ul class="divide-y divide-default rounded-lg border border-default bg-elevated">
            <li v-for="activity in data.activities" :key="activity" class="p-4">
              <URadioGroup
                v-model="votes[activity]"
                :legend="activity"
                :items="voteItems"
                orientation="horizontal"
                :ui="{ legend: 'mb-2 font-medium text-highlighted', fieldset: 'flex-wrap gap-y-2' }"
              />
            </li>
          </ul>
        </IcSection>

        <FamiliesFormQuestions :sections="visible" :fields="fields" />

        <div class="flex flex-wrap items-center gap-4">
          <UButton type="submit" label="Invia le risposte" :loading="sending" :disabled="!filled" />
          <p v-if="!filled" class="text-sm text-muted">Dai almeno un voto o scrivi una risposta.</p>
        </div>
      </UForm>
    </template>
  </IcPage>
</template>
