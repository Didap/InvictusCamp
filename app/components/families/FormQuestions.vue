<script setup lang="ts">
import type { FormSection } from '#shared/types/forms'
import type { AnswerFields, FormFiles } from '~/utils/form-answers'

// The sections of a form the administration builds, as they show for what is typed so far (useFormAnswers):
// one IcSection each, or one bordered group each in a screen. Inside a UForm, which shows the errors by question
// id; `fields` is filled in place, and `files` (where the file questions upload, what they hold). `text` fills in the
// placeholders of the words ({nome}).
withDefaults(
  defineProps<{
    sections: readonly FormSection[]
    fields: AnswerFields
    layout?: 'sections' | 'groups'
    text?: (value: string) => string
    files?: FormFiles
  }>(),
  { layout: 'sections', text: (value: string) => value },
)
</script>

<template>
  <template v-for="section in sections" :key="section.id">
    <fieldset v-if="layout === 'groups'" class="space-y-5 rounded-lg border border-default p-4">
      <legend class="px-1 font-semibold text-highlighted">{{ text(section.title) }}</legend>
      <p v-if="section.description" class="max-w-prose text-sm whitespace-pre-wrap text-muted">
        {{ text(section.description) }}
      </p>
      <FamiliesFormQuestionField
        v-for="question in section.questions"
        :key="question.id"
        :question="question"
        :fields="fields"
        :text="text"
        :files="files"
      />
    </fieldset>
    <IcSection v-else :title="text(section.title)" :description="section.description && text(section.description)">
      <div class="space-y-6">
        <FamiliesFormQuestionField
          v-for="question in section.questions"
          :key="question.id"
          :question="question"
          :fields="fields"
          :text="text"
          :files="files"
        />
      </div>
    </IcSection>
  </template>
</template>
