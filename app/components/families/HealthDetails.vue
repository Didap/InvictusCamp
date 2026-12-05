<script setup lang="ts">
import { joinMemberAnswers } from '#shared/content/member-form'
import type { MemberHealth } from '#shared/types/families'
import type { AnswerFiles, FormContent } from '#shared/types/forms'

// The health data of one member (special category data), the answers to the form of the card: only inside the
// reserved section of the admin record, never in lists. `name` fills in {nome} in the titles; `files` are those of the
// answers to file questions.
const props = defineProps<{
  health: MemberHealth & { hiddenQuestions: string[] }
  form: FormContent
  files: AnswerFiles
  name: string
}>()

const answers = computed(() => joinMemberAnswers(props.health))
const text = (value: string) => value.replaceAll('{nome}', props.name)
</script>

<template>
  <div class="space-y-5">
    <p v-if="health.hasDisability" class="flex items-center gap-2 font-semibold text-highlighted">
      <UIcon name="i-lucide-accessibility" class="size-5 text-muted" aria-hidden="true" />
      Persona con disabilità
    </p>
    <FamiliesQuestionnaireAnswers
      :answers="answers"
      :form="form"
      :hidden="health.hiddenQuestions"
      :text="text"
      :files="files"
    />
  </div>
</template>
