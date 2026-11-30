<script setup lang="ts">
import type { FormCondition, FormQuestion, FormRule } from '#shared/types/forms'
import { FORM_RULE_OPS, type FormRuleOp } from '#shared/utils/constants'
import { needsValues, opsFor, ruleChoices, ruleProblem } from '#shared/utils/forms'
import { MAX_CONDITION_RULES } from '#shared/schemas/questionnaires'

// When a section, a question or an option of a form shows: always, or only for some answers. `sources` are the
// questions it can read, those before it. What is still missing in a rule is said under it.
const condition = defineModel<FormCondition | undefined>({ required: true })
const props = defineProps<{ sources: FormQuestion[]; label: string }>()

const enums = useEnums()
const sourceOf = (id: string) => props.sources.find(source => source.id === id)
const sourceItems = computed(() => props.sources.map(({ id, short, label }) => ({ value: id, label: short ?? label })))

function newRule(source: FormQuestion): FormRule {
  const op = opsFor(source.type)[0]!
  if (!needsValues(op)) return { question: source.id, op }
  return { question: source.id, op, values: source.type === 'boolean' ? ['true'] : [] }
}

function toggle(on: boolean) {
  const last = props.sources.at(-1)
  condition.value = on && last ? { match: 'all', rules: [newRule(last)] } : undefined
}
function setRules(rules: FormRule[]) {
  condition.value = rules.length ? { match: condition.value?.match ?? 'all', rules } : undefined
}
function setRule(index: number, rule: FormRule) {
  setRules(condition.value!.rules.map((item, i) => (i === index ? rule : item)))
}
function setSource(index: number, id: string) {
  const source = sourceOf(id)
  if (source) setRule(index, newRule(source))
}
function setOp(index: number, rule: FormRule, op: FormRuleOp) {
  setRule(index, needsValues(op) ? { ...rule, op, values: rule.values ?? [] } : { question: rule.question, op })
}
function addRule() {
  const last = props.sources.at(-1)
  if (last) setRules([...condition.value!.rules, newRule(last)])
}
function setMatch(match: FormCondition['match']) {
  condition.value = { ...condition.value!, match }
}

const opItems = (rule: FormRule) =>
  enums.options('formRuleOp', sourceOf(rule.question) ? opsFor(sourceOf(rule.question)!.type) : FORM_RULE_OPS)
const choiceItems = (rule: FormRule) => {
  const source = sourceOf(rule.question)
  return source ? ruleChoices(source).map(({ id, label }) => ({ value: id, label })) : []
}
const isNumber = (rule: FormRule) => ['number', 'scale'].includes(sourceOf(rule.question)?.type ?? '')
const problem = (rule: FormRule) => ruleProblem(rule, sourceOf(rule.question))

const MATCHES = [
  { value: 'all', label: 'Valgono tutte' },
  { value: 'any', label: 'Ne vale almeno una' },
]
</script>

<template>
  <div>
    <!-- Every control has a field of its own: inside the field of the modal they would share its id. -->
    <UFormField>
      <USwitch
        :model-value="!!condition"
        :label="label"
        :disabled="!sources.length && !condition"
        :description="sources.length ? undefined : 'Serve prima una domanda da cui dipendere.'"
        @update:model-value="toggle"
      />
    </UFormField>
    <div v-if="condition" class="mt-3 space-y-3 border-s-2 border-default ps-4">
      <UFormField v-if="condition.rules.length > 1">
        <USelect
          :model-value="condition.match"
          :items="MATCHES"
          aria-label="Quante condizioni devono valere"
          class="w-full sm:w-56"
          @update:model-value="setMatch($event as FormCondition['match'])"
        />
      </UFormField>
      <ul class="space-y-3">
        <li v-for="(rule, index) in condition.rules" :key="index" class="flex items-start gap-1">
          <div class="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <UFormField class="min-w-0">
              <USelect
                :model-value="rule.question"
                :items="sourceItems"
                placeholder="Scegli la domanda"
                :aria-label="`Condizione ${index + 1}: la domanda`"
                class="w-full"
                @update:model-value="setSource(index, String($event))"
              />
            </UFormField>
            <UFormField class="min-w-0">
              <USelect
                :model-value="rule.op"
                :items="opItems(rule)"
                :aria-label="`Condizione ${index + 1}: il confronto`"
                class="w-full"
                @update:model-value="setOp(index, rule, $event as FormRuleOp)"
              />
            </UFormField>
            <UFormField v-if="needsValues(rule.op)" class="min-w-0">
              <UInput
                v-if="isNumber(rule)"
                :model-value="rule.values?.[0] ?? ''"
                type="number"
                :aria-label="`Condizione ${index + 1}: il numero`"
                class="w-full"
                @update:model-value="setRule(index, { ...rule, values: String($event) === '' ? [] : [String($event)] })"
              />
              <USelect
                v-else
                :model-value="rule.values ?? []"
                :items="choiceItems(rule)"
                multiple
                placeholder="Scegli le risposte"
                :aria-label="`Condizione ${index + 1}: le risposte`"
                class="w-full"
                @update:model-value="setRule(index, { ...rule, values: ($event as string[]).map(String) })"
              />
            </UFormField>
            <p v-if="problem(rule)" data-problem class="text-sm text-error sm:col-span-3">
              {{ problem(rule)!.charAt(0).toUpperCase() + problem(rule)!.slice(1) }}.
            </p>
          </div>
          <UButton
            icon="i-lucide-x"
            color="neutral"
            variant="ghost"
            :aria-label="`Togli la condizione ${index + 1}`"
            class="pointer-coarse:size-11 pointer-coarse:justify-center"
            @click="setRules(condition.rules.filter((_, i) => i !== index))"
          />
        </li>
      </ul>
      <UButton
        v-if="condition.rules.length < MAX_CONDITION_RULES"
        icon="i-lucide-plus"
        color="neutral"
        variant="ghost"
        size="sm"
        label="Aggiungi una condizione"
        class="pointer-coarse:min-h-11"
        @click="addRule"
      />
    </div>
  </div>
</template>
