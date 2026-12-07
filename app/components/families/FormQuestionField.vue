<script setup lang="ts">
import type { FormQuestion } from '#shared/types/forms'
import { YES_NO_ITEMS } from '#shared/utils/constants'
import { OTHER, OTHER_LABEL, TEXT_MAX, pickLimits, scaleOf } from '#shared/utils/forms'
import { QUESTION_UI, type AnswerFields, type FormFiles } from '~/utils/form-answers'

// One question of a form the administration builds, inside a UForm that shows its error by question id.
// `fields` is filled in place; `files`, those of the file questions, too.
const props = defineProps<{
  question: FormQuestion
  fields: AnswerFields
  text?: (value: string) => string
  files?: FormFiles
}>()

const say = (value: string | undefined) => (value && props.text ? props.text(value) : value)
const label = computed(() => say(props.question.label) ?? '')
const link = computed(() => {
  const { link: given } = props.question
  return given && { ...given, label: say(given.label) ?? '' }
})
const items = computed(() => [
  ...(props.question.options ?? []).map(({ id, label, description }) => ({
    label: say(label) ?? '',
    value: id,
    description: say(description),
  })),
  ...(props.question.other ? [{ label: OTHER_LABEL, value: OTHER }] : []),
])

// An option that stands alone («Nessuno») takes the others out, and goes when another is picked.
const alone = computed(() => new Set(props.question.options?.filter(option => option.alone).map(option => option.id)))
const choices = computed({
  get: () => props.fields.choices[props.question.id] ?? [],
  set: (next: string[]) => {
    const before = props.fields.choices[props.question.id] ?? []
    const added = next.find(id => !before.includes(id))
    if (added && alone.value.has(added)) props.fields.choices[props.question.id] = [added]
    else props.fields.choices[props.question.id] = added ? next.filter(id => !alone.value.has(id)) : next
  },
})

/** A menu shows what it offers now: an option chosen and then hidden by its condition is kept, not shown. */
const offered = computed(() => new Set(items.value.map(item => item.value)))
const chosen = computed(() => {
  const value = props.fields.texts[props.question.id] ?? ''
  return offered.value.has(value) ? value : undefined
})
const pickedItems = computed(() => items.value.filter(item => choices.value.includes(item.value)))
const picked = computed({
  get: () => pickedItems.value.map(item => item.value),
  set: (next: string[]) => {
    choices.value = [...next, ...choices.value.filter(id => !offered.value.has(id))]
  },
})

const withOther = computed(() =>
  props.question.type === 'multiselect'
    ? choices.value.includes(OTHER)
    : props.fields.texts[props.question.id] === OTHER,
)

const scale = computed(() => {
  const { min, max } = scaleOf(props.question)
  return Array.from({ length: max - min + 1 }, (_, i) => ({ label: String(min + i), value: min + i }))
})
const scaleHint = computed(() => {
  const { min, max, minLabel, maxLabel } = { minLabel: '', maxLabel: '', ...scaleOf(props.question) }
  return [minLabel && `${min} = ${minLabel}`, maxLabel && `${max} = ${maxLabel}`].filter(Boolean).join(', ')
})

/** How many options a multiple choice takes, under the question. */
const limits = computed(() => {
  if (props.question.type !== 'multiselect') return ''
  const { min, max } = pickLimits(props.question)
  if (min !== undefined && max !== undefined) return min === max ? `Scegline ${min}.` : `Scegline da ${min} a ${max}.`
  if (min !== undefined) return `Scegline almeno ${min}.`
  return max === undefined ? '' : `Scegline al massimo ${max}.`
})
const help = computed(() => [say(props.question.help), limits.value].filter(Boolean).join(' ') || undefined)

/** A single choice cannot be unticked by clicking it again: an optional one has a way back. */
const clearable = computed(() => {
  const { id, type, required } = props.question
  if (required) return false
  if (type === 'select' || type === 'dropdown') return !!chosen.value
  if (type === 'boolean') return props.fields.yesNo[id] !== undefined
  return type === 'scale' && props.fields.numbers[id] != null
})
function clear() {
  const { id, type } = props.question
  if (type === 'boolean') props.fields.yesNo[id] = undefined
  else if (type === 'scale') props.fields.numbers[id] = undefined
  else props.fields.texts[id] = ''
}
// A group is named by its legend: the label above does not reach the options.
const GROUP_UI = { legend: 'sr-only', description: 'whitespace-pre-wrap' }
// Options and answers are read in full: a long one takes more lines.
const MENU_UI = {
  value: 'text-start whitespace-normal',
  item: 'pointer-coarse:py-3',
  itemLabel: 'whitespace-normal',
  itemDescription: 'whitespace-normal',
}
/** The list of a menu that takes several answers says so. */
const SEVERAL = { 'aria-multiselectable': true } as object
/** Explained options read one under the other, with room between them. */
const explained = computed(() => items.value.some(item => 'description' in item && item.description))
const columns = computed(() =>
  explained.value ? 'gap-y-3' : items.value.length > 5 ? 'grid gap-2 sm:grid-cols-2' : '',
)
</script>

<template>
  <div v-if="question.type === 'info'" class="rounded-lg border border-default bg-elevated p-4">
    <p class="font-semibold whitespace-pre-wrap text-highlighted">{{ label }}</p>
    <p v-if="help" class="mt-1 max-w-prose text-sm whitespace-pre-wrap">{{ help }}</p>
    <FamiliesFormLink v-if="link" :link="link" class="mt-2" />
  </div>
  <!--
    What helps to answer comes before the answer: under the question, with the line breaks it was written with. A text
    is checked as it is written: its error going away on blur would move the page under the next click, which is lost.
  -->
  <UFormField
    v-else
    :name="question.id"
    :label="label"
    :description="help"
    :required="question.required"
    :hint="question.required ? undefined : 'Facoltativo'"
    :eager-validation="question.type === 'text' || question.type === 'textarea'"
    :ui="QUESTION_UI"
  >
    <FamiliesFormLink v-if="link" :link="link" class="mb-3" />
    <UInput
      v-if="question.type === 'text'"
      v-model="fields.texts[question.id]"
      :maxlength="TEXT_MAX.text"
      class="w-full"
    />
    <UTextarea
      v-else-if="question.type === 'textarea'"
      v-model="fields.texts[question.id]"
      autoresize
      :rows="3"
      :maxlength="TEXT_MAX.textarea"
      class="w-full"
    />
    <UInput v-else-if="question.type === 'date'" v-model="fields.texts[question.id]" type="date" class="w-48" />
    <UInput v-else-if="question.type === 'time'" v-model="fields.texts[question.id]" type="time" class="w-36" />
    <FamiliesFormFileField
      v-else-if="question.type === 'file'"
      v-model="fields.texts[question.id]"
      :question="question"
      :files="files"
    />
    <UInputNumber
      v-else-if="question.type === 'number'"
      v-model="fields.numbers[question.id]"
      :min="question.min"
      :max="question.max"
      class="w-40"
    />
    <URadioGroup
      v-else-if="question.type === 'select'"
      v-model="fields.texts[question.id]"
      :items="items"
      :legend="label"
      :ui="{ ...GROUP_UI, fieldset: columns }"
    />
    <USelect
      v-else-if="question.type === 'dropdown'"
      :model-value="chosen"
      :items="items"
      placeholder="Scegli"
      class="w-full sm:w-96"
      :ui="MENU_UI"
      @update:model-value="fields.texts[question.id] = String($event)"
    />
    <USelect
      v-else-if="question.type === 'multiselect' && question.menu"
      v-model="picked"
      multiple
      :items="items"
      :content="SEVERAL"
      class="w-full sm:w-96"
      :ui="MENU_UI"
    >
      <span v-if="pickedItems.length" class="flex flex-wrap gap-1.5">
        <UBadge
          v-for="(item, index) in pickedItems"
          :key="item.value"
          color="neutral"
          variant="subtle"
          size="lg"
          class="text-start whitespace-normal"
        >
          <span>{{ item.label }}<span v-if="index < pickedItems.length - 1" class="sr-only">, </span></span>
        </UBadge>
      </span>
      <template v-else>Scegli una o più risposte</template>
    </USelect>
    <UCheckboxGroup
      v-else-if="question.type === 'multiselect'"
      v-model="choices"
      :items="items"
      :legend="label"
      :ui="{ ...GROUP_UI, fieldset: columns }"
    />
    <template v-else-if="question.type === 'scale'">
      <URadioGroup
        :model-value="fields.numbers[question.id] ?? undefined"
        :items="scale"
        orientation="horizontal"
        :legend="label"
        :ui="{ ...GROUP_UI, fieldset: 'flex-wrap gap-x-4 gap-y-2' }"
        @update:model-value="fields.numbers[question.id] = Number($event)"
      />
      <p v-if="scaleHint" class="mt-2 text-sm text-muted">{{ scaleHint }}</p>
    </template>
    <URadioGroup
      v-else
      v-model="fields.yesNo[question.id]"
      :items="YES_NO_ITEMS"
      orientation="horizontal"
      :legend="label"
      :ui="GROUP_UI"
    />

    <!-- A field of its own, or the input would share the id of the choice above. -->
    <UFormField v-if="withOther" class="mt-3">
      <UInput
        v-model="fields.others[question.id]"
        :maxlength="TEXT_MAX.other"
        placeholder="Scrivi qui"
        :aria-label="`${OTHER_LABEL}: scrivi la risposta`"
        class="w-full"
      />
    </UFormField>
    <UButton
      v-if="clearable"
      variant="link"
      color="neutral"
      size="sm"
      label="Cancella la scelta"
      class="mt-1 px-0 pointer-coarse:min-h-11"
      @click="clear"
    />
  </UFormField>
</template>
