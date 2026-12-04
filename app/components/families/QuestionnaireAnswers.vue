<script setup lang="ts">
import type { AnswerFiles, FormAnswers, FormContent, FormQuestion } from '#shared/types/forms'
import { displayAnswer, hasOptions, isAnswered, takesAnswer } from '#shared/utils/forms'

// The answers to a form, section by section as the form is now (admin record). Asked and unanswered: "Non
// indicato"; not asked (`hidden`, its conditions say no): left out. A file reads as its link (`files`, those of the
// answers). The answers to questions taken out of the form follow under a heading of their own; the family no longer
// sees them.
const props = withDefaults(
  defineProps<{
    answers: FormAnswers
    form: Pick<FormContent, 'sections' | 'retired'>
    hidden?: readonly string[]
    text?: (value: string) => string
    files?: AnswerFiles
  }>(),
  { hidden: () => [], text: (value: string) => value, files: () => ({}) },
)

/** A text someone wrote reads as they wrote it: only the options are the form's words. */
function answer(question: FormQuestion): string | null {
  const value = displayAnswer(question, props.answers[question.id])
  return value && hasOptions(question.type) ? props.text(value) : value
}
/** The file of the answer to a file question; one deleted since reads as uploaded. */
function fileOf(question: FormQuestion) {
  const value = props.answers[question.id]
  return question.type === 'file' && typeof value === 'string' ? props.files[value] : undefined
}
const items = (questions: FormQuestion[]) =>
  questions.map(question => ({
    label: question.short ?? props.text(question.label),
    value: answer(question),
    file: fileOf(question),
  }))
const answered = (question: FormQuestion) => isAnswered(props.answers[question.id])

const sections = computed(() =>
  [
    ...props.form.sections.map(section => ({
      id: section.id,
      title: props.text(section.title),
      items: items(
        section.questions.filter(
          question => takesAnswer(question) && (answered(question) || !props.hidden.includes(question.id)),
        ),
      ),
    })),
    { id: 'retired', title: 'Domande non più nel modulo', items: items(props.form.retired.filter(answered)) },
  ].filter(section => section.items.length),
)
</script>

<template>
  <div class="space-y-8">
    <div v-for="section in sections" :key="section.id">
      <h3 class="mb-4 font-bold text-highlighted">{{ section.title }}</h3>
      <IcDataList :items="section.items" :columns="2" />
    </div>
  </div>
</template>
