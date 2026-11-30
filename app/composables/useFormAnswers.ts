import type { FormError } from '@nuxt/ui'
import { FORMS } from '#shared/content/forms'
import type { FormAnswers, FormContext, FormKey, FormSection } from '#shared/types/forms'
import { fitAnswers, formProblems, formQuestions, visibleSections } from '#shared/utils/forms'
import { answerFields, emptyFields, fieldAnswers, type AnswerFields } from '~/utils/form-answers'

/**
 * A form the administration builds while someone fills it in: the inputs (`fields`, for FamiliesFormQuestions),
 * the sections to show for what is typed so far, the answers to send and what is wrong with them.
 */
export function useFormAnswers(input: {
  key: FormKey
  sections: () => readonly FormSection[]
  /** What conditions read besides the questions (shared/content/forms.ts). */
  context?: () => FormContext
}) {
  const fields = reactive<AnswerFields>(emptyFields())
  const all = computed(() => formQuestions(input.sections()))
  /** Everything typed, also in questions hidden since: they come back as they were. */
  const typed = computed(() => fieldAnswers(all.value, fields))
  const visible = computed(() =>
    visibleSections(input.sections(), typed.value, input.context?.() ?? {}, FORMS[input.key].gates),
  )
  const questions = computed(() => formQuestions(visible.value))

  function load(stored: FormAnswers = {}) {
    Object.assign(fields, answerFields(all.value, stored))
  }
  const answers = (): FormAnswers => fitAnswers(typed.value, questions.value)
  const problems = (): FormError[] =>
    formProblems(answers(), questions.value).map(({ question, message }) => ({ name: question.id, message }))

  return { fields, typed, visible, questions, load, answers, problems }
}
