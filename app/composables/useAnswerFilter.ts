import type { FormQuestion } from '#shared/types/forms'
import { answerChoices, type AnswerFilter } from '#shared/utils/forms'

const ALL = 'all'

/**
 * «Risposta della scheda», the filter of a list by a question of a form and one of its answers (families, staff,
 * v-team): the models and the choices of its two menus. `questions` is undefined while the form loads; `set` writes the
 * two in the query string, always together: never half a filter.
 */
export function useAnswerFilter(options: {
  questions: () => FormQuestion[] | undefined
  current: () => Partial<AnswerFilter>
  set: (filter: { question: string | undefined; answer: string | undefined }) => void
}) {
  const answersOf = computed(() => new Map(options.questions()?.map(item => [item.id, answerChoices(item)])))
  const question = computed({
    get: () => options.current().question ?? ALL,
    // A question starts from its first answer (Sì, its first option, «Ha risposto»).
    set: value => {
      const first = answersOf.value.get(value)?.[0]
      options.set({ question: first && value, answer: first?.value })
    },
  })
  const answer = computed({
    get: () => options.current().answer ?? '',
    set: value => options.set({ question: question.value, answer: value }),
  })
  const questionItems = computed(() => [
    { label: 'Tutte le risposte', value: ALL },
    ...(options.questions() ?? []).map(({ id, label, short }) => ({ label: short ?? label, value: id })),
  ])
  const answerItems = computed(() => answersOf.value.get(question.value) ?? [])
  /** What an old link names and the form no longer has: a question taken out since, an answer it no longer has. */
  const stale = computed(() => {
    const { question: asked, answer: wanted } = options.current()
    if (!options.questions() || (!asked && !wanted)) return false
    return !answerItems.value.some(item => item.value === wanted)
  })
  const active = computed(() => question.value !== ALL && answer.value !== '')
  return { question, answer, questionItems, answerItems, stale, active }
}
