<script setup lang="ts">
import type { DropdownMenuItem, FormError, FormErrorEvent } from '@nuxt/ui'
import { FORMS, lockOf } from '#shared/content/forms'
import {
  fileQuestionProblem,
  formQuestionSchema,
  MAX_QUESTION_OPTIONS,
  OPTION_MAX,
  SCALE_MAX,
} from '#shared/schemas/questionnaires'
import { isFamilyForm, type FormCondition, type FormKey, type FormOption, type FormQuestion } from '#shared/types/forms'
import {
  FORM_FILE_CATEGORIES,
  FORM_QUESTION_TYPES,
  type FormFileCategory,
  type FormQuestionType,
} from '#shared/utils/constants'
import { conditionProblems, fileCategoryOf, hasOptions, keepsAnswers, optionLabel } from '#shared/utils/forms'
import { plural } from '#shared/utils/format'
import { copyOf, moveAt, newId } from '#shared/utils/plain'
import { focusFirstError } from '~/utils/errors'

// Adds a question (`question` null) to a form the administration builds, or edits one: words, kind of answer, options,
// conditions. `saved` is the question as it is in the saved form, if it is there: a kind of answer its answers
// do not fit gives it a new id, one they fit gives it back the saved one (`replaces`). The questions the code reads
// (locks) keep what it needs.
export interface EditedQuestion {
  question: FormQuestion
  /** The id it had until now, when its kind of answer gives it another. */
  replaces?: string
  /** The option to ask more about: the editor opens a new question that depends on it. */
  followUp?: string
}

const props = defineProps<{
  formKey: FormKey
  question: FormQuestion | null
  saved: FormQuestion | null
  /** What its conditions can read: the questions before it and what the app knows. */
  sources: FormQuestion[]
  /** The condition a new question starts with. */
  preset?: FormCondition
  /** Of the section of health data: nobody has to answer. */
  reserved?: boolean
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ submit: [value: EditedQuestion] }>()

interface OptionRow extends FormOption {
  key: number
}

const formId = useId()
const formRef = useTemplateRef<{ submit: () => Promise<void> }>('formRef')
const state = reactive({
  id: '',
  label: '',
  short: '',
  help: '',
  linkLabel: '',
  linkUrl: '',
  type: 'select' as FormQuestionType,
  /** Of a menu: several answers, or one. */
  many: false,
  required: false,
  options: [] as OptionRow[],
  other: false,
  // How many options, and which numbers: two pairs, or one would become the other when the kind changes.
  fewest: undefined as number | null | undefined,
  most: undefined as number | null | undefined,
  lowest: undefined as number | null | undefined,
  highest: undefined as number | null | undefined,
  scaleMin: 1,
  scaleMax: 5,
  minLabel: '',
  maxLabel: '',
  /** Of a file: what it becomes among the person's documents. */
  document: 'certification' as FormFileCategory,
  showIf: undefined as FormCondition | undefined,
})
const required = toRef(state, 'required')
/** A question with conditions is required only when it shows. */
const requiredLabel = computed(() => (state.showIf ? 'Risposta obbligatoria quando compare' : 'Risposta obbligatoria'))
let nextKey = 0
const row = (option: FormOption = { id: newId('o'), label: '' }): OptionRow => ({ ...copyOf(option), key: nextKey++ })

watch(open, value => {
  if (!value) return
  const question = props.question
  const menu = question?.type === 'multiselect' && !!question.menu
  // A choice that became something else keeps its options here, for when it goes back to what it was saved as.
  const choice = [question, props.saved].find(item => item && hasOptions(item.type))
  const limits = (kind: FormQuestionType) => [question, props.saved].find(item => item?.type === kind)
  Object.assign(state, {
    id: question?.id ?? newId('q'),
    label: question?.label ?? '',
    short: question?.short ?? '',
    help: question?.help ?? '',
    linkLabel: question?.link?.label ?? '',
    linkUrl: question?.link?.url ?? '',
    type: menu ? 'dropdown' : (question?.type ?? 'select'),
    many: choice?.type === 'multiselect' && !!choice.menu,
    required: question?.required ?? false,
    options: choice?.options?.map(option => row(option)) ?? [row(), row()],
    other: choice?.other ?? false,
    fewest: limits('multiselect')?.min,
    most: limits('multiselect')?.max,
    lowest: limits('number')?.min,
    highest: limits('number')?.max,
    scaleMin: question?.scale?.min ?? 1,
    scaleMax: question?.scale?.max ?? 5,
    minLabel: question?.scale?.minLabel ?? '',
    maxLabel: question?.scale?.maxLabel ?? '',
    document: fileCategoryOf(question ?? {}),
    showIf: copyOf(question ? (question.showIf ?? null) : (props.preset ?? null)) ?? undefined,
  })
  followUp.value = undefined
})

const enums = useEnums()
const lock = computed(() => lockOf(props.formKey, state.id))
const lockNote = computed(() => {
  if (!lock.value) return ''
  const { reason, free, always, closed } = lock.value
  if (closed)
    return `${reason} Puoi cambiare i testi: le opzioni restano queste, e non si toglie né si rende facoltativa.`
  const words = hasOptions(state.type) ? 'testi e opzioni' : 'i testi'
  if (free) return `${reason} Puoi cambiare ${words}, o toglierla; il tipo di risposta solo tra quelli proposti.`
  return `${reason} Puoi cambiare ${words}, non toglierla${always ? ' né renderla facoltativa o condizionale' : ''}.`
})
/** The kind of answer as it is stored: a menu that takes several is a multiple choice in a menu. */
const type = computed(() => (state.type === 'dropdown' && state.many ? 'multiselect' : state.type))
const several = computed(() => type.value === 'multiselect')
/**
 * The kinds the code understands; a menu is one also for a question of several answers. A file only in the forms about
 * one person, out of the health data.
 */
const kinds = computed(() =>
  (lock.value?.types ?? FORM_QUESTION_TYPES).filter(
    kind => kind !== 'file' || !fileQuestionProblem(props.formKey, props.reserved),
  ),
)
const typeItems = computed(() =>
  enums.options(
    'formQuestionType',
    FORM_QUESTION_TYPES.filter(
      kind => kinds.value.includes(kind) || (kind === 'dropdown' && kinds.value.includes('multiselect')),
    ),
  ),
)
const documentItems = enums.options('personalDocumentCategory', FORM_FILE_CATEGORIES)
/** What a file is taken as: PDF only from staff and v-team, like their other documents. */
const fileHelp = computed(() => {
  const formats = isFamilyForm(props.formKey) ? 'un PDF, un JPG o un PNG' : 'un PDF'
  return `Si carica ${formats} fino a 15 MB, che finisce tra i Documenti della persona con questo tipo e con la domanda come titolo.`
})
const typeHelp = computed(() => {
  const help = enums.meta('formQuestionType', state.type).description
  const fewer = props.saved?.type === 'multiselect' && withOptions.value && !several.value
  return fewer ? `${help} Chi aveva scelto più risposte risponde di nuovo.` : help
})
/** A multiple choice put in a menu goes on taking several answers, a single one one; a menu left and back as it was. */
function setType(next: FormQuestionType) {
  if (next === 'dropdown') {
    if (state.type === 'multiselect') state.many = true
    else if (state.type === 'select') state.many = false
    if (!kinds.value.includes('dropdown')) state.many = true
    else if (!kinds.value.includes('multiselect')) state.many = false
  }
  state.type = next
}
const manyItems = computed(() => [
  { value: 'one', label: 'Unica risposta', disabled: !kinds.value.includes('dropdown') },
  { value: 'many', label: 'Più risposte', disabled: !kinds.value.includes('multiselect') },
])
const many = computed({
  get: () => (state.many ? 'many' : 'one'),
  set: value => {
    state.many = value === 'many'
  },
})
const withOptions = computed(() => hasOptions(state.type))
const takesAnswers = computed(() => state.type !== 'info')
/** The answers given do not fit the new kind: they stay in the records, and the question starts again. */
const startsAgain = computed(
  () =>
    !!props.saved &&
    !keepsAnswers(props.saved, { type: type.value, scale: { min: state.scaleMin, max: state.scaleMax } }),
)
/** The canteen lists these options with words of its own. */
const withCanteen = computed(() => !!lock.value?.canteen)
const people = computed(() => FORMS[props.formKey].people)
const requiredHelp = computed(() =>
  props.reserved
    ? 'Le domande sulla salute sono sempre facoltative.'
    : `Senza risposta ${people.value.one} non può ${FORMS[props.formKey].once ? 'inviare' : 'salvare'}.`,
)
/** The two limits in words: how many options a family can pick, or which numbers it can write. */
const limitsHelp = computed(() => {
  const min = (several.value ? state.fewest : state.lowest) ?? null
  const max = (several.value ? state.most : state.highest) ?? null
  if (state.type === 'number') {
    if (min !== null && max !== null) return `Accetta i numeri da ${min} a ${max}.`
    if (min !== null) return `Accetta i numeri da ${min} in su.`
    return max === null ? 'Vuoti: accetta qualsiasi numero.' : `Accetta i numeri fino a ${max}.`
  }
  // A minimum does not make the question required: an empty answer is still fine.
  const optional =
    state.required || props.reserved ? '' : ' Si può anche non rispondere, se non spunti «Risposta obbligatoria».'
  if (min !== null && max !== null) {
    return `${min === max ? `Esattamente ${plural(min, 'scelta', 'scelte')}.` : `Da ${min} a ${plural(max, 'scelta', 'scelte')}.`}${optional}`
  }
  if (min !== null) return `Almeno ${plural(min, 'scelta', 'scelte')}.${optional}`
  return max === null ? 'Vuoti: nessun limite.' : `Al massimo ${plural(max, 'scelta', 'scelte')}.`
})
const scaleStarts = [
  { value: 0, label: 'Da 0' },
  { value: 1, label: 'Da 1' },
]
const scaleEnds = Array.from({ length: SCALE_MAX - 1 }, (_, i) => ({ value: i + 2, label: `a ${i + 2}` }))

// ─── Options ───────────────────────────────────────────────────────────────────────────────────────

const optionInputs = useTemplateRef<HTMLElement>('optionInputs')
function focusOption(index: number) {
  nextTick(() => optionInputs.value?.querySelectorAll<HTMLInputElement>('input[data-option]')[index]?.focus())
}
function addOption(index = state.options.length) {
  if (state.options.length >= MAX_QUESTION_OPTIONS || lock.value?.closed) return
  state.options.splice(index, 0, row())
  focusOption(index)
}
/** Several lines pasted in an option become one option each. */
function pasteOptions(event: ClipboardEvent, index: number) {
  const lines = (event.clipboardData?.getData('text') ?? '')
    .split(/\r?\n/)
    .map(line => line.trim().slice(0, OPTION_MAX))
    .filter(Boolean)
  if (lines.length < 2 || lock.value?.closed) return
  event.preventDefault()
  const current = state.options[index]!
  const rest = current.label.trim() ? lines : lines.slice(1)
  if (!current.label.trim()) current.label = lines[0]!
  const room = MAX_QUESTION_OPTIONS - state.options.length
  state.options.splice(index + 1, 0, ...rest.slice(0, room).map(label => row({ id: newId('o'), label })))
}

const fixedOption = (option: OptionRow) => !!lock.value?.options?.includes(option.id)

function optionItems(option: OptionRow, index: number): DropdownMenuItem[][] {
  return [
    [
      {
        label: 'Sposta su',
        icon: 'i-lucide-arrow-up',
        disabled: index === 0,
        onSelect: () => moveAt(state.options, index, -1),
      },
      {
        label: 'Sposta giù',
        icon: 'i-lucide-arrow-down',
        disabled: index === state.options.length - 1,
        onSelect: () => moveAt(state.options, index, 1),
      },
    ],
    [
      ...(option.description === undefined
        ? [
            {
              label: 'Aggiungi una spiegazione',
              icon: 'i-lucide-text',
              onSelect: () => {
                option.description = ''
              },
            },
          ]
        : []),
      {
        label: 'Se la scelgono, chiedi altro',
        icon: 'i-lucide-corner-down-right',
        onSelect: () => submitWith(option.id),
      },
      ...(option.showIf || !props.sources.length || lock.value?.always
        ? []
        : [
            {
              label: 'Mostra solo in certi casi',
              icon: 'i-lucide-split',
              onSelect: () => {
                const last = props.sources.at(-1)!
                option.showIf = { match: 'all', rules: [{ question: last.id, op: 'answered' }] }
              },
            },
          ]),
      ...(several.value
        ? [
            {
              label: option.alone ? 'Si può scegliere con altre' : 'Va scelta da sola',
              icon: option.alone ? 'i-lucide-list-checks' : 'i-lucide-circle-dot',
              onSelect: () => {
                option.alone = !option.alone
              },
            },
          ]
        : []),
    ],
    [
      {
        label: fixedOption(option) ? 'Togli (il gestionale la usa)' : 'Togli',
        icon: 'i-lucide-trash-2',
        color: 'error',
        disabled: fixedOption(option),
        onSelect: () => {
          state.options.splice(index, 1)
        },
      },
    ],
  ]
}

// ─── Submit ────────────────────────────────────────────────────────────────────────────────────────

function draft() {
  const [min, max] = several.value ? [state.fewest, state.most] : [state.lowest, state.highest]
  const limited = state.type === 'number' || several.value
  return {
    id: state.id,
    label: state.label,
    short: state.short,
    help: state.help,
    link: state.linkLabel.trim() || state.linkUrl.trim() ? { label: state.linkLabel, url: state.linkUrl } : undefined,
    type: type.value,
    menu: state.type === 'dropdown' && several.value,
    required: state.required,
    options: withOptions.value ? state.options.map(({ key: _, ...option }) => option) : undefined,
    other: state.other,
    min: limited ? (min ?? undefined) : undefined,
    max: limited ? (max ?? undefined) : undefined,
    scale:
      state.type === 'scale'
        ? { min: state.scaleMin, max: state.scaleMax, minLabel: state.minLabel, maxLabel: state.maxLabel }
        : undefined,
    document: state.type === 'file' ? state.document : undefined,
    showIf: state.showIf,
  }
}

function validate(): FormError[] {
  const result = formQuestionSchema.safeParse(copyOf(draft()))
  if (!result.success) {
    followUp.value = undefined
    return result.error.issues.map(issue => {
      const option = issue.path[0] === 'options' && typeof issue.path[1] === 'number' ? issue.path[1] + 1 : null
      if (issue.path[0] === 'link') {
        return issue.path[1] === 'label'
          ? { name: 'linkLabel', message: 'Scrivi il testo del link' }
          : { name: 'linkUrl', message: issue.message }
      }
      return {
        name: String(issue.path[0] ?? 'label'),
        message: option ? `Opzione ${option}: ${issue.message.toLocaleLowerCase('it')}` : issue.message,
      }
    })
  }
  // The rules say what is missing under themselves: here the save waits for them.
  const section = { id: 's', title: '', questions: [result.data] }
  const problems = conditionProblems([section], props.sources)
  if (problems.length) followUp.value = undefined
  return problems.map(message => ({ name: 'showIf', message }))
}

/** To what is wrong, which in a long question is out of sight: a condition, an option, or a field. */
function onError(event: FormErrorEvent) {
  const name = event.errors[0]?.name
  if (name === 'showIf') document.querySelector('[data-problem]')?.scrollIntoView({ block: 'center' })
  else if (name === 'options') {
    const empty = state.options.findIndex(option => !option.label.trim())
    focusOption(Math.max(empty, 0))
  } else focusFirstError(event)
}

const followUp = ref<string>()
function submitWith(optionId: string) {
  followUp.value = optionId
  nextTick(() => formRef.value?.submit())
}

function onSubmit() {
  const question = formQuestionSchema.parse(copyOf(draft()))
  const id = answersId()
  emit('submit', {
    question: { ...question, id },
    replaces: id === question.id ? undefined : question.id,
    followUp: followUp.value,
  })
  open.value = false
}

/** What its answers go by: the id it was saved with while they fit, otherwise one of its own. */
function answersId(): string {
  if (!props.saved) return state.id
  if (!startsAgain.value) return props.saved.id
  return state.id === props.saved.id ? newId('q') : state.id
}
</script>

<template>
  <IcScreen v-model:open="open" :values="state" :title="question ? 'Modifica la domanda' : 'Nuova domanda'">
    <template #body>
      <UForm
        :id="formId"
        ref="formRef"
        :state="state"
        :validate="validate"
        class="space-y-5"
        @submit="onSubmit"
        @error="onError"
      >
        <UAlert
          v-if="lock"
          color="neutral"
          variant="subtle"
          icon="i-lucide-lock"
          title="Il gestionale usa questa domanda"
          :description="lockNote"
        />
        <UFormField :label="takesAnswers ? 'Domanda' : 'Titolo'" name="label" required>
          <UTextarea v-model="state.label" :rows="2" :maxlength="500" autoresize class="w-full" />
        </UFormField>
        <UFormField
          :label="takesAnswers ? 'Aiuto' : 'Testo'"
          name="help"
          hint="Facoltativo"
          :help="
            takesAnswers ? 'Si legge sotto la domanda, prima delle risposte. Vanno bene anche più righe.' : undefined
          "
        >
          <UTextarea v-model="state.help" :rows="2" :maxlength="1000" autoresize class="w-full" />
        </UFormField>
        <fieldset class="space-y-3">
          <legend class="mb-1 flex w-full justify-between text-sm font-semibold text-default">
            Link sotto la domanda <span class="font-normal text-muted">Facoltativo</span>
          </legend>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Testo del link" name="linkLabel">
              <UInput
                v-model="state.linkLabel"
                :maxlength="160"
                placeholder="Per maggiori info, clicca qui"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Indirizzo" name="linkUrl" help="/privacy apre l’informativa del gestionale.">
              <UInput v-model="state.linkUrl" inputmode="url" placeholder="https:// oppure /privacy" class="w-full" />
            </UFormField>
          </div>
        </fieldset>
        <UFormField label="Tipo di risposta" name="type" :help="typeHelp">
          <USelect
            :model-value="state.type"
            :items="typeItems"
            :disabled="typeItems.length < 2"
            class="w-full"
            @update:model-value="value => setType(value as FormQuestionType)"
          />
        </UFormField>
        <UFormField v-if="state.type === 'dropdown'" name="menu">
          <URadioGroup
            v-model="many"
            :items="manyItems"
            orientation="horizontal"
            legend="Quante risposte"
            :ui="{ legend: 'mb-1 font-semibold', fieldset: 'flex-wrap gap-x-4 gap-y-2' }"
          />
        </UFormField>
        <UFormField v-if="state.type === 'file'" label="Tipo di documento" name="document" :help="fileHelp">
          <USelect v-model="state.document" :items="documentItems" class="w-full sm:w-72" />
        </UFormField>
        <UAlert
          v-if="startsAgain"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="La domanda riparte da capo"
          :description="`Le risposte già date non si possono leggere così: restano ${FORMS[formKey].keptIn}.`"
        />

        <fieldset v-if="withOptions" class="space-y-3">
          <legend class="mb-1 text-sm font-semibold text-default">Opzioni</legend>
          <!-- Every input has a field of its own, or they would share the id of one. -->
          <ol ref="optionInputs" class="space-y-2">
            <li v-for="(option, index) in state.options" :key="option.key" class="space-y-2">
              <div class="flex items-center gap-1">
                <UFormField class="min-w-0 flex-1">
                  <UInput
                    v-model="option.label"
                    data-option
                    :maxlength="OPTION_MAX"
                    :aria-label="`Opzione ${index + 1}`"
                    :placeholder="`Opzione ${index + 1}`"
                    class="w-full"
                    @keydown.enter.prevent="addOption(index + 1)"
                    @paste="pasteOptions($event, index)"
                  />
                </UFormField>
                <UDropdownMenu :items="optionItems(option, index)" :content="{ align: 'end' }">
                  <UButton
                    icon="i-lucide-ellipsis-vertical"
                    color="neutral"
                    variant="ghost"
                    :aria-label="`Azioni per l’opzione ${index + 1}`"
                    class="pointer-coarse:size-11 pointer-coarse:justify-center"
                  />
                </UDropdownMenu>
                <UButton
                  icon="i-lucide-x"
                  color="neutral"
                  variant="ghost"
                  :disabled="fixedOption(option)"
                  :aria-label="`Togli l’opzione ${index + 1}`"
                  class="pointer-coarse:size-11 pointer-coarse:justify-center"
                  @click="state.options.splice(index, 1)"
                />
              </div>
              <UFormField v-if="option.description !== undefined" class="ps-4">
                <UTextarea
                  v-model="option.description"
                  :rows="2"
                  :maxlength="500"
                  autoresize
                  placeholder="Spiegazione, sotto l’opzione"
                  :aria-label="`Opzione ${index + 1}: spiegazione`"
                  class="w-full"
                />
              </UFormField>
              <p v-if="option.alone && several" class="text-sm text-muted">Va scelta da sola: toglie le altre.</p>
              <UFormField v-if="withCanteen" class="ps-4">
                <UInput
                  :model-value="option.canteen ?? ''"
                  :maxlength="80"
                  placeholder="Come la legge la mensa, per esempio «senza glutine»"
                  :aria-label="`Opzione ${index + 1}: come la legge la mensa`"
                  class="w-full"
                  @update:model-value="option.canteen = String($event) || undefined"
                />
              </UFormField>
              <FamiliesFormConditionEditor
                v-if="option.showIf"
                v-model="option.showIf"
                :sources="sources"
                label="Mostra l’opzione solo in certi casi"
                class="ps-4"
              />
            </li>
          </ol>
          <UButton
            v-if="state.options.length < MAX_QUESTION_OPTIONS && !lock?.closed"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            label="Aggiungi un’opzione"
            class="pointer-coarse:min-h-11"
            @click="addOption()"
          />
          <UFormField
            v-if="!lock?.closed"
            name="options"
            help="Invio aggiunge un’opzione; puoi anche incollarne un elenco, una per riga. Se ne rinomini una, vale anche per chi l’aveva scelta; se la togli, chi l’aveva scelta risponde di nuovo."
          />
          <UCheckbox
            v-if="!lock?.closed"
            v-model="state.other"
            label="Aggiungi «Altro»"
            description="Con una riga per scrivere una risposta che non è nell’elenco."
          />
        </fieldset>
        <p v-if="saved?.retiredOptions?.length" class="text-sm text-muted">
          Opzioni tolte: {{ saved.retiredOptions.map(option => optionLabel(saved!, option.id)).join(', ') }}.
        </p>

        <div v-if="state.type === 'scale'" class="space-y-4">
          <div class="flex flex-wrap gap-3">
            <UFormField label="Inizio" name="scaleMin">
              <USelect v-model="state.scaleMin" :items="scaleStarts" class="w-28" />
            </UFormField>
            <UFormField label="Fine" name="scaleMax">
              <USelect v-model="state.scaleMax" :items="scaleEnds" class="w-28" />
            </UFormField>
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="`Cosa vuol dire ${state.scaleMin}`" name="minLabel" hint="Facoltativo">
              <UInput v-model="state.minLabel" :maxlength="60" placeholder="Per niente" class="w-full" />
            </UFormField>
            <UFormField :label="`Cosa vuol dire ${state.scaleMax}`" name="maxLabel" hint="Facoltativo">
              <UInput v-model="state.maxLabel" :maxlength="60" placeholder="Moltissimo" class="w-full" />
            </UFormField>
          </div>
        </div>
        <fieldset v-if="state.type === 'number' || several" class="space-y-3">
          <legend class="mb-1 text-sm font-semibold text-default">
            {{ state.type === 'number' ? 'Quali numeri accettare' : 'Quante opzioni si possono scegliere' }}
          </legend>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Minimo" name="min" hint="Facoltativo">
              <UInputNumber v-if="several" v-model="state.fewest" :min="1" class="w-40" />
              <UInputNumber v-else v-model="state.lowest" class="w-40" />
            </UFormField>
            <UFormField label="Massimo" name="max" hint="Facoltativo">
              <UInputNumber v-if="several" v-model="state.most" :min="1" class="w-40" />
              <UInputNumber v-else v-model="state.highest" class="w-40" />
            </UFormField>
          </div>
          <p class="max-w-prose text-sm text-muted" aria-live="polite">{{ limitsHelp }}</p>
        </fieldset>

        <UFormField v-if="!lock?.always" name="showIf">
          <FamiliesFormConditionEditor
            v-model="state.showIf"
            :sources="sources"
            label="Mostra la domanda solo in certi casi"
          />
        </UFormField>
        <UFormField
          v-if="takesAnswers"
          label="Nome breve"
          name="short"
          hint="Facoltativo"
          :help="`Come la chiama il gestionale, quando la domanda è lunga. Non lo vedono ${people.many}.`"
        >
          <UInput v-model="state.short" :maxlength="120" class="w-full" />
        </UFormField>
      </UForm>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <!-- Always in sight, as it is for a question of any length. -->
        <UCheckbox
          v-if="takesAnswers"
          v-model="required"
          :disabled="reserved || lock?.required !== undefined"
          :label="requiredLabel"
          :description="requiredHelp"
        />
        <div class="ms-auto flex flex-wrap justify-end gap-2">
          <IcScreenCancel />
          <UButton
            type="submit"
            :form="formId"
            :label="question ? 'Applica' : 'Aggiungi la domanda'"
            class="pointer-coarse:min-h-11"
          />
        </div>
      </div>
    </template>
  </IcScreen>
</template>
