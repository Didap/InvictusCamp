<script setup lang="ts">
import type { FormSection } from '#shared/types/forms'
import type { AnswerFields } from '~/utils/form-answers'

// The sections of a form the administration builds, as they show for what is typed so far (useFormAnswers):
// one IcSection each, or one bordered group each in a modal. Inside a UForm, which shows the errors by question
// id; `fields` is filled in place. `text` fills in the placeholders of the words ({nome}).
withDefaults(
  defineProps<{
    sections: readonly FormSection[]
    fields: AnswerFields
    layout?: 'sections' | 'groups'
    text?: (value: string) => string
  }>(),
  { layout: 'sections', text: undefined },
)
</script>

<template>
  <template v-for="section in sections" :key="section.id">
    <fieldset v-if="layout === 'groups'" class="space-y-5 rounded-lg border border-default p-4">
      <legend class="px-1 font-semibold text-highlighted">{{ text ? text(section.title) : section.title }}</legend>
      <p v-if="section.description" class="max-w-prose text-sm whitespace-pre-wrap text-muted">
        {{ text ? text(section.description) : section.description }}
      </p>
      <FamiliesFormQuestionField
        v-for="question in section.questions"
        :key="question.id"
        :question="question"
        :fields="fields"
        :text="text"
      />
    </fieldset>
    <IcSection
      v-else
      :title="text ? text(section.title) : section.title"
      :description="section.description && text ? text(section.description) : section.description"
    >
      <div class="space-y-6">
        <FamiliesFormQuestionField
          v-for="question in section.questions"
          :key="question.id"
          :question="question"
          :fields="fields"
          :text="text"
        />
      </div>
    </IcSection>
  </template>
</template>
