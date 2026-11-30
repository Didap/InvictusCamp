<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { FORMS, changedFields, changedTexts, fieldMode, formSources, formText, lockOf } from '#shared/content/forms'
import { formSaveSchema, MAX_FORM_SECTIONS, type FormSaveInput } from '#shared/schemas/questionnaires'
import {
  isMemberForm,
  type FieldMode,
  type FormAnswers,
  type FormCondition,
  type FormDto,
  type FormQuestion,
  type FormRule,
  type FormSection,
} from '#shared/types/forms'
import { enumLabel } from '#shared/utils/constants'
import {
  conditionProblems,
  conditionText,
  dependantsOf,
  formQuestions,
  hasOptions,
  isAnswered,
  opsFor,
  pruneConditions,
  renameSource,
  restoreConditions,
  takesAnswer,
} from '#shared/utils/forms'
import { andList, plural } from '#shared/utils/format'
import { copyOf, moveAt, newId, sameContent } from '#shared/utils/plain'
import { focusFirstError } from '~/utils/errors'
import { answerFields, emptyFields, fieldAnswers, type AnswerFields } from '~/utils/form-answers'
import type { EditedQuestion } from './FormQuestionModal.vue'

// The editor of a form the administration builds (docs/spec.md 3.8, 3.4). Changes stay on this page until Salva, which sends
// the whole form with the revision it was loaded at: if someone saved in between, the server refuses (409).
// Leaving with unsaved changes asks first. `saved` hands the new form to the page.
const props = defineProps<{ form: FormDto }>()
const emit = defineEmits<{ saved: [form: FormDto] }>()

const api = useApi()
const confirm = useConfirm()
const toast = useToast()

const definition = computed(() => FORMS[props.form.key])
/** The questions as they are saved, by id. */
const saved = computed(
  () => new Map(formQuestions(props.form.content.sections).map(question => [question.id, question])),
)

/** The questions that start again, their kind of answer being another: the id of now, then the saved one. */
const restarted = shallowReactive(new Map<string, string>())
/** A question of the draft as it is saved. */
const savedOf = (id: string) => saved.value.get(restarted.get(id) ?? id) ?? null

const draft = ref<FormSection[]>([])
const texts = ref<Record<string, { label: string; help: string }>>({})
/** How the fields the administration chooses about are asked. */
const fields = ref<Record<string, FieldMode>>({})
/** The «Rimetti» on screen: they act on the form they came from, not on one loaded again. */
let undoToasts: (string | number)[] = []
function reset() {
  for (const id of undoToasts) toast.remove(id)
  undoToasts = []
  restarted.clear()
  draft.value = copyOf(props.form.content.sections)
  texts.value = Object.fromEntries(
    definition.value.texts.map(({ id }) => {
      const { label, help } = formText(props.form.key, props.form.content.texts, id)
      return [id, { label, help: help ?? '' }]
    }),
  )
  fields.value = Object.fromEntries(
    definition.value.texts
      .filter(text => text.mode)
      .map(({ id }) => [id, fieldMode(props.form.key, props.form.content.fields, id)]),
  )
}
reset()
watch(() => props.form, reset)

/** The draft as the server stores it: an empty description is no description. */
const cleaned = (sections: FormSection[]) =>
  sections.map(({ description, showIf, ...section }) => ({
    ...section,
    ...(description?.trim() ? { description } : {}),
    ...(showIf?.rules.length ? { showIf } : {}),
  }))
const dirty = computed(
  () =>
    !sameContent(cleaned(draft.value), props.form.content.sections) ||
    !sameContent(changedTexts(props.form.key, texts.value), props.form.content.texts) ||
    !sameContent(changedFields(props.form.key, fields.value), props.form.content.fields),
)
const people = computed(() => definition.value.people)
const capital = (text: string) => text.charAt(0).toLocaleUpperCase('it') + text.slice(1)

/** The section of health data: the last one, where nothing is required and no question goes in or out. */
const isReserved = (section: FormSection | undefined) => !!section && section.id === definition.value.reserved
/** Stays in the form: the code reads it. */
const staysIn = (question: FormQuestion) => {
  const lock = lockOf(props.form.key, question.id)
  return !!lock && !lock.free
}

// ─── Conditions ────────────────────────────────────────────────────────────────────────────────────

/** What the app knows besides the answers: not what comes from a field that is not asked. */
const sources = computed(() => formSources(props.form.key, fields.value))

const allQuestions = computed(
  () => new Map([...definition.value.sources, ...formQuestions(draft.value)].map(question => [question.id, question])),
)
const saysWhen = (condition: FormCondition) => `Solo se ${conditionText(condition, id => allQuestions.value.get(id))}`
/** A question moved above the one it depends on, a rule left without answers. */
const problems = computed(() => conditionProblems(draft.value, sources.value))

/** What the conditions of a section can read: what the app knows and the questions of the sections before. */
const sectionSources = (sectionIndex: number) => [
  ...sources.value,
  ...formQuestions(draft.value.slice(0, sectionIndex)).filter(takesAnswer),
]
/** The same for the question at `index` of a section, or for a new one there. */
const questionSources = (sectionIndex: number, index: number) => [
  ...sectionSources(sectionIndex),
  ...(draft.value[sectionIndex]?.questions.slice(0, index) ?? []).filter(takesAnswer),
]

/** Takes out the rules that no longer work after a change, and says so. */
function prune() {
  const { sections, pruned } = pruneConditions(draft.value, definition.value.sources)
  if (!pruned) return
  draft.value = sections
  toast.add({
    title: pruned === 1 ? 'Una condizione è cambiata' : `${pruned} condizioni sono cambiate`,
    description: `${pruned === 1 ? 'Dipendeva' : 'Dipendevano'} da una risposta che non c’è più.`,
    color: 'warning',
    icon: 'i-lucide-split',
  })
}

const alwaysShown = (section: FormSection) =>
  section.questions.some(question => lockOf(props.form.key, question.id)?.always)

// ─── Save ──────────────────────────────────────────────────────────────────────────────────────────

/** «Una», «due» e altre 3: questions by name. */
function named(questions: FormQuestion[]): string {
  const names = questions.slice(0, 3).map(({ short, label }) => {
    const name = short ?? label
    return `«${name.length > 80 ? `${name.slice(0, 80).trimEnd()}…` : name}»`
  })
  const more = questions.length - names.length
  return andList(more ? [...names, more === 1 ? 'un’altra' : `altre ${more}`] : names)
}

/**
 * What the families will notice, said before saving: questions taken out, questions that start again, new required
 * ones.
 */
function consequences(): string[] {
  const next = formQuestions(draft.value)
  const ids = new Set(next.map(question => question.id))
  const changed = next.filter(question => restarted.has(question.id))
  const kept = new Set(changed.map(question => restarted.get(question.id)))
  const again = changed.filter(takesAnswer)
  const toRead = changed.filter(question => !takesAnswer(question))
  const removed = [...saved.value.values()].filter(question => !ids.has(question.id) && !kept.has(question.id))
  const required = next.filter(question => question.required && !savedOf(question.id)?.required)
  const answersStay = `le risposte già date restano ${definition.value.keptIn}`
  const lines: string[] = []
  if (removed.length) {
    const unseen = `${people.value.many} non ${removed.length === 1 ? 'la' : 'le'} vedono più`
    lines.push(`Hai tolto ${named(removed)}: ${unseen}${removed.some(takesAnswer) ? `, ${answersStay}` : ''}.`)
  }
  if (again.length) {
    const starts =
      again.length === 1 ? 'ha un altro tipo di risposta e riparte' : 'hanno un altro tipo di risposta e ripartono'
    lines.push(
      `${named(again)} ${starts} da capo: ${props.form.key === 'feedback' ? '' : `${people.value.many} rispondono di nuovo, `}${answersStay}.`,
    )
  }
  if (toRead.length) {
    const become = toRead.length === 1 ? 'diventa un testo' : 'diventano testi'
    lines.push(`${named(toRead)} ${become} da leggere: ${people.value.many} non rispondono più, ${answersStay}.`)
  }
  if (required.length && props.form.key !== 'feedback') {
    const are = required.length === 1 ? 'ora è obbligatoria' : 'ora sono obbligatorie'
    lines.push(`${named(required)} ${are}: chi ha già compilato vede un avviso e risponde la prossima volta che salva.`)
  }
  const asked = definition.value.texts.filter(
    ({ id }) => fields.value[id] && fields.value[id] !== fieldMode(props.form.key, props.form.content.fields, id),
  )
  for (const { id, name, label } of asked) {
    const what = `«${name === 'Titolo' ? label : (name ?? texts.value[id]!.label)}»`
    if (fields.value[id] === 'off')
      lines.push(`${what} non si chiede più: quello che hanno già scritto resta, ma fuori dalla scheda.`)
    else if (fields.value[id] === 'optional') lines.push(`${what} diventa facoltativo.`)
    else lines.push(`${what} diventa obbligatorio: chi non l’ha indicato trova la scheda da completare.`)
  }
  return lines
}

const saving = ref(false)
async function onSave() {
  const body: FormSaveInput = {
    key: props.form.key,
    revision: props.form.revision,
    sections: cleaned(draft.value),
    texts: texts.value,
    fields: fields.value,
  }
  const check = formSaveSchema.safeParse(body)
  if (!check.success) {
    const issue = check.error.issues[0]!
    const section = issue.path[0] === 'sections' && typeof issue.path[1] === 'number' ? issue.path[1] + 1 : null
    const text = issue.path[0] === 'texts' ? definition.value.texts.find(item => item.id === issue.path[1]) : null
    const where = section ? `Sezione ${section}: ` : text ? `${text.group}: ` : ''
    toast.add({
      title: 'Modulo non salvato',
      description: `${where}${issue.message}`,
      color: 'error',
      icon: 'i-lucide-circle-alert',
    })
    return
  }
  const lines = consequences()
  if (
    lines.length &&
    !(await confirm({
      title: 'Salvare il modulo?',
      description: [`${capital(people.value.many)} vedono subito il modulo nuovo.`, ...lines].join('\n\n'),
      confirmLabel: 'Salva il modulo',
      cancelLabel: 'Continua a modificare',
    }))
  ) {
    return
  }
  saving.value = true
  try {
    const url: string = `/api/admin/forms/${props.form.key}`
    emit('saved', await api<FormDto>(url, { method: 'PUT', body }))
    notifySuccess('Modulo salvato', `${capital(people.value.many)} lo vedono già.`)
  } catch (error) {
    notifyError(error, 'Modulo non salvato')
  } finally {
    saving.value = false
  }
}

useLeaveGuard(dirty, 'al modulo')

// ─── Sections ──────────────────────────────────────────────────────────────────────────────────────

function addSection() {
  // The one of health data stays the last.
  const at = isReserved(draft.value.at(-1)) ? draft.value.length - 1 : draft.value.length
  draft.value.splice(at, 0, { id: newId('s'), title: '', questions: [] })
}

function moveSection(index: number, by: number) {
  moveAt(draft.value, index, by)
}

const hasLocked = (section: FormSection) => section.questions.some(staysIn)

async function removeSection(index: number) {
  const section = draft.value[index]!
  const count = section.questions.length
  if (
    count &&
    !(await confirm({
      title: `Togliere la sezione${section.title ? ` «${section.title}»` : ''}?`,
      description: `Togli anche ${count === 1 ? 'la sua domanda' : `le sue ${count} domande`}: ${people.value.many} non ${count === 1 ? 'la' : 'le'} vedono più, le risposte già date restano. La modifica vale quando salvi.`,
      confirmLabel: 'Togli la sezione',
      danger: true,
    }))
  ) {
    return
  }
  draft.value.splice(index, 1)
  prune()
}

function sectionItems(index: number): DropdownMenuItem[][] {
  const section = draft.value[index]!
  return [
    [
      {
        label: 'Sposta su',
        icon: 'i-lucide-arrow-up',
        disabled: index === 0 || isReserved(section),
        onSelect: () => moveSection(index, -1),
      },
      {
        label: 'Sposta giù',
        icon: 'i-lucide-arrow-down',
        disabled: index === draft.value.length - 1 || isReserved(draft.value[index + 1]),
        onSelect: () => moveSection(index, 1),
      },
    ],
    [
      {
        label: hasLocked(section) ? 'Togli la sezione (ha domande che il gestionale usa)' : 'Togli la sezione',
        icon: 'i-lucide-trash-2',
        color: 'error',
        disabled: hasLocked(section) || isReserved(section),
        onSelect: () => removeSection(index),
      },
    ],
  ]
}

// ─── Questions ─────────────────────────────────────────────────────────────────────────────────────

const modalOpen = ref(false)
/** Where the modal's question is, or goes when it is new. */
const editing = ref<{ sectionIndex: number; index: number; question: FormQuestion | null; preset?: FormCondition }>({
  sectionIndex: 0,
  index: 0,
  question: null,
})
const modalSources = computed(() => questionSources(editing.value.sectionIndex, editing.value.index))

function editQuestion(sectionIndex: number, index: number) {
  editing.value = { sectionIndex, index, question: draft.value[sectionIndex]!.questions[index]! }
  modalOpen.value = true
}
function newQuestion(sectionIndex: number, index: number, preset?: FormCondition) {
  editing.value = { sectionIndex, index, question: null, preset }
  modalOpen.value = true
}

async function applyQuestion({ question, replaces, followUp }: EditedQuestion) {
  const { sectionIndex, index, question: before } = editing.value
  const section = draft.value[sectionIndex]
  if (!section) return
  const retiredOptions = replaces ? undefined : before?.retiredOptions
  section.questions.splice(index, before ? 1 : 0, retiredOptions ? { ...question, retiredOptions } : question)
  if (replaces) {
    // Back to the id it was saved with, or under one of its own; the conditions that read it follow.
    if (restarted.get(replaces) === question.id) restarted.delete(replaces)
    else restarted.set(question.id, restarted.get(replaces) ?? replaces)
    draft.value = renameSource(draft.value, replaces, question.id)
  }
  if (before) prune()
  if (!followUp) return
  // The modal closes first: the same one opens again on the new question.
  await nextTick()
  addFollowUp(sectionIndex, index, { question: question.id, op: 'is', values: [followUp] })
}

/** A new question after the one at `index` (and after those that already depend on it), shown for `rule`. */
function addFollowUp(sectionIndex: number, index: number, rule: FormRule) {
  const { questions } = draft.value[sectionIndex]!
  let at = index + 1
  while (questions[at]?.showIf?.rules.some(item => item.question === rule.question)) at++
  newQuestion(sectionIndex, at, { match: 'all', rules: [rule] })
}

/** The rule a linked question starts with: «Sì», a number, an answer whatever it is. */
function firstRule(question: FormQuestion): FormRule {
  if (question.type === 'boolean') return { question: question.id, op: 'is', values: ['true'] }
  const op = opsFor(question.type)[0]!
  return op === 'is' ? { question: question.id, op, values: [] } : { question: question.id, op }
}

/** As the box of the question does; a question with conditions is required only when it shows. */
function toggleRequired(sectionIndex: number, index: number) {
  const { questions } = draft.value[sectionIndex]!
  const { required, ...question } = questions[index]!
  questions[index] = required ? question : { ...question, required: true }
}

function duplicate(sectionIndex: number, index: number) {
  const { questions } = draft.value[sectionIndex]!
  const { retiredOptions: _, ...copy } = copyOf(questions[index]!)
  questions.splice(index + 1, 0, { ...copy, id: newId('q'), label: `${copy.label} (copia)` })
}

/** Up from the first place goes to the end of the section above; down from the last, to the top of the next. */
function moveQuestion(sectionIndex: number, index: number, by: -1 | 1) {
  const section = draft.value[sectionIndex]!
  const [question] = section.questions.splice(index, 1)
  const target = index + by
  if (target >= 0 && target <= section.questions.length) section.questions.splice(target, 0, question!)
  else if (by < 0) draft.value[sectionIndex - 1]!.questions.push(question!)
  else draft.value[sectionIndex + 1]!.questions.unshift(question!)
}

/** The toast puts the question back where it was, if its section is still there. */
async function removeQuestion(sectionIndex: number, index: number) {
  const section = draft.value[sectionIndex]!
  const question = section.questions[index]!
  const dependants = dependantsOf(question.id, draft.value)
  if (
    dependants &&
    !(await confirm({
      title: `Togliere «${question.label}»?`,
      description: `${plural(dependants, 'condizione dipende', 'condizioni dipendono')} da questa domanda: senza, quello che ${dependants === 1 ? 'mostra' : 'mostrano'} si vedrà sempre. La modifica vale quando salvi.`,
      confirmLabel: 'Togli la domanda',
      danger: true,
    }))
  ) {
    return
  }
  const before = copyOf(draft.value)
  section.questions.splice(index, 1)
  const sectionId = section.id
  if (dependants) prune()
  const after = copyOf(draft.value)
  const undo = toast.add({
    title: `${named([question])} tolta dal modulo`,
    description: 'La modifica vale quando salvi.',
    color: 'neutral',
    actions: [
      {
        label: 'Rimetti',
        color: 'neutral',
        variant: 'outline',
        onClick: () => {
          const target = draft.value.find(item => item.id === sectionId)
          if (!target || formQuestions(draft.value).some(item => item.id === question.id)) return
          target.questions.splice(Math.min(index, target.questions.length), 0, question)
          draft.value = restoreConditions(draft.value, before, after)
        },
      },
    ],
  })
  undoToasts.push(undo.id)
}

function questionItems(sectionIndex: number, index: number): DropdownMenuItem[][] {
  const section = draft.value[sectionIndex]!
  const question = section.questions[index]!
  const locked = staysIn(question)
  const reserved = isReserved(section)
  return [
    [
      { label: 'Modifica', icon: 'i-lucide-pencil', onSelect: () => editQuestion(sectionIndex, index) },
      ...(takesAnswer(question)
        ? [
            {
              label: 'Aggiungi una domanda collegata',
              icon: 'i-lucide-corner-down-right',
              onSelect: () => addFollowUp(sectionIndex, index, firstRule(question)),
            },
          ]
        : []),
      ...(takesAnswer(question)
        ? [
            {
              label: question.required ? 'Rendi facoltativa' : 'Rendi obbligatoria',
              icon: 'i-lucide-asterisk',
              disabled: reserved || lockOf(props.form.key, question.id)?.required !== undefined,
              onSelect: () => toggleRequired(sectionIndex, index),
            },
          ]
        : []),
      { label: 'Duplica', icon: 'i-lucide-copy', onSelect: () => duplicate(sectionIndex, index) },
    ],
    [
      {
        label: 'Sposta su',
        icon: 'i-lucide-arrow-up',
        disabled: index === 0 && (sectionIndex === 0 || reserved),
        onSelect: () => moveQuestion(sectionIndex, index, -1),
      },
      {
        label: 'Sposta giù',
        icon: 'i-lucide-arrow-down',
        disabled:
          index === section.questions.length - 1 &&
          (sectionIndex === draft.value.length - 1 || isReserved(draft.value[sectionIndex + 1])),
        onSelect: () => moveQuestion(sectionIndex, index, 1),
      },
    ],
    [
      {
        label: locked ? 'Togli (il gestionale la usa)' : 'Togli dal modulo',
        icon: 'i-lucide-trash-2',
        color: 'error',
        disabled: locked,
        onSelect: () => removeQuestion(sectionIndex, index),
      },
    ],
  ]
}

function summary(question: FormQuestion): string {
  const parts = [question.menu ? 'Menu a tendina, più risposte' : enumLabel('formQuestionType', question.type)]
  if (takesAnswer(question)) {
    const required = question.showIf ? 'obbligatoria quando compare' : 'obbligatoria'
    parts.push(question.required ? required : 'facoltativa')
  }
  if (hasOptions(question.type)) {
    const labels = question.options!.map(option => option.label)
    parts.push([...labels, ...(question.other ? ['Altro'] : [])].join(', '))
  }
  return parts.join(' · ')
}
const conditionalOptions = (question: FormQuestion) => question.options?.filter(option => option.showIf) ?? []

// ─── Fixed fields ──────────────────────────────────────────────────────────────────────────────────

const textGroups = computed(() => [...Map.groupBy(definition.value.texts, text => text.group)])
const textsOpen = ref(false)
const withModes = computed(() => definition.value.texts.some(text => text.mode))
const MODE_ITEMS: { value: FieldMode; label: string }[] = [
  { value: 'required', label: 'Obbligatorio' },
  { value: 'optional', label: 'Facoltativo' },
  { value: 'off', label: 'Non chiederlo' },
]
const textsChanged = computed(() => Object.keys(changedTexts(props.form.key, texts.value)).length)

// ─── Preview ───────────────────────────────────────────────────────────────────────────────────────

const TABS = [
  { label: 'Modifica', value: 'edit', icon: 'i-lucide-pencil' },
  { label: 'Anteprima', value: 'preview', icon: 'i-lucide-eye' },
]
const tab = ref('edit')

/** What the app would know, to try the conditions that read it. */
const TRY: FormAnswers = {
  '@age': 10,
  '@isReferent': false,
  '@adults': 2,
  '@youngWithCondition': 1,
  '@youngWithoutCondition': 0,
}
const trySources = computed(() => {
  return sources.value.filter(source => dependantsOf(source.id, draft.value) > 0)
})
const tryFields = ref<AnswerFields>(emptyFields())
const tryContext = computed(() =>
  Object.fromEntries(
    Object.entries(fieldAnswers(trySources.value, tryFields.value)).filter(([, value]) => isAnswered(value)),
  ),
)
const preview = useFormAnswers({
  sections: () => draft.value,
  context: () => tryContext.value,
})
watch(tab, value => {
  if (value !== 'preview') return
  tryFields.value = answerFields(trySources.value, TRY)
  preview.load()
})
const sample = (value: string) => value.replaceAll('{nome}', 'Matteo')
function tried() {
  toast.add({
    title: `Così ${people.value.one} può salvare`,
    description: 'Non manca nessuna risposta obbligatoria. Qui non è stato salvato niente.',
    color: 'success',
    icon: 'i-lucide-circle-check',
  })
}
</script>

<template>
  <div>
    <IcSaveBar
      :dirty="dirty"
      :saving="saving"
      :updated-at="form.updatedAt"
      :updated-by-name="form.updatedByName"
      never-saved="Il modulo di partenza, mai modificato"
      discard-description="Il modulo torna com’era all’ultimo salvataggio."
      @save="onSave"
      @discard="reset"
    />

    <UAlert
      class="mb-6"
      color="warning"
      variant="subtle"
      :icon="definition.warning.icon"
      :title="definition.warning.title"
      :description="definition.warning.description"
    />

    <UTabs v-model="tab" :items="TABS" :content="false" variant="link" class="mb-6" />

    <div v-if="tab === 'edit'" class="space-y-6">
      <UAlert
        v-if="problems.length"
        color="error"
        variant="subtle"
        icon="i-lucide-split"
        title="Alcune condizioni non funzionano"
        :description="problems.join('. ') + '.'"
      />

      <UCollapsible v-if="textGroups.length" v-model:open="textsOpen" class="rounded-lg border border-default">
        <button type="button" class="flex w-full items-center gap-3 p-4 text-left sm:p-5" :aria-expanded="textsOpen">
          <UIcon name="i-lucide-type" class="size-5 shrink-0 text-muted" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="block font-semibold text-highlighted">
              {{ withModes ? 'Campi fissi' : 'Testi dei campi fissi' }}
            </span>
            <span class="block text-sm text-muted">
              Titoli, etichette e aiuti dei campi che il gestionale usa{{ withModes ? ', e quali chiedere' : '' }}.
              {{ textsChanged ? plural(textsChanged, 'testo cambiato.', 'testi cambiati.') : '' }}
            </span>
          </span>
          <UIcon
            name="i-lucide-chevron-down"
            class="size-5 shrink-0 text-muted transition-transform"
            :class="{ 'rotate-180': textsOpen }"
            aria-hidden="true"
          />
        </button>
        <template #content>
          <div class="space-y-6 border-t border-default p-4 sm:p-5">
            <fieldset v-for="[group, fixed] in textGroups" :key="group" class="space-y-4">
              <legend class="font-semibold text-highlighted">{{ group }}</legend>
              <div v-for="text in fixed" :key="text.id" class="grid gap-3" :class="{ 'sm:grid-cols-2': text.withHelp }">
                <UFormField
                  :label="text.name ?? text.label"
                  :name="`text-${text.id}`"
                  :hint="texts[text.id]!.label === text.label ? undefined : 'Cambiato'"
                >
                  <UTextarea
                    v-model="texts[text.id]!.label"
                    :rows="text.long ? 3 : 1"
                    :maxlength="1000"
                    autoresize
                    :aria-label="`${group}: ${text.name ?? text.label}`"
                    class="w-full"
                  />
                </UFormField>
                <UFormField v-if="text.withHelp" label="Aiuto" hint="Facoltativo" :name="`text-${text.id}-help`">
                  <UTextarea
                    v-model="texts[text.id]!.help"
                    :rows="1"
                    :maxlength="1000"
                    autoresize
                    :aria-label="`${group}: aiuto di ${text.name ?? text.label}`"
                    class="w-full"
                  />
                </UFormField>
                <URadioGroup
                  v-if="text.mode"
                  v-model="fields[text.id]"
                  :items="MODE_ITEMS"
                  orientation="horizontal"
                  :legend="`Come chiedere «${text.name === 'Titolo' ? text.label : (text.name ?? text.label)}»`"
                  :ui="{ legend: 'sr-only', fieldset: 'flex-wrap gap-x-4 gap-y-2' }"
                  class="sm:col-span-2"
                />
              </div>
            </fieldset>
          </div>
        </template>
      </UCollapsible>

      <p class="max-w-prose text-sm text-muted">
        {{ definition.intro }}
        <template v-if="isMemberForm(form.key)">Dove scrivi {nome}, la famiglia legge il nome della persona.</template>
      </p>
      <section
        v-for="(section, sectionIndex) in draft"
        :key="section.id"
        class="rounded-lg border border-default p-4 sm:p-5"
        :aria-label="section.title || `Sezione ${sectionIndex + 1}`"
      >
        <div class="flex items-start gap-2">
          <div class="min-w-0 flex-1 space-y-3">
            <UFormField label="Titolo della sezione" :name="`section-${section.id}`" required>
              <UInput v-model="section.title" :maxlength="160" class="w-full" />
            </UFormField>
            <UFormField label="Descrizione" hint="Facoltativo" :name="`section-${section.id}-description`">
              <UTextarea v-model="section.description" :rows="1" :maxlength="1000" autoresize class="w-full" />
            </UFormField>
            <p v-if="isReserved(section)" class="flex items-start gap-1.5 text-sm text-muted">
              <UIcon name="i-lucide-lock" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Dati sulla salute: dietro il consenso e sempre facoltativi. Questa sezione resta l’ultima, e le sue
              domande non si spostano nelle altre.
            </p>
            <FamiliesFormConditionEditor
              v-else-if="!alwaysShown(section) && (section.showIf || sectionSources(sectionIndex).length)"
              v-model="section.showIf"
              :sources="sectionSources(sectionIndex)"
              label="Mostra la sezione solo in certi casi"
            />
          </div>
          <UDropdownMenu :items="sectionItems(sectionIndex)" :content="{ align: 'end' }">
            <UButton
              icon="i-lucide-ellipsis-vertical"
              color="neutral"
              variant="ghost"
              :aria-label="`Azioni per la sezione ${section.title || sectionIndex + 1}`"
              class="pointer-coarse:size-11 pointer-coarse:justify-center"
            />
          </UDropdownMenu>
        </div>

        <ol v-if="section.questions.length" class="mt-5 divide-y divide-default border-y border-default">
          <li
            v-for="(question, index) in section.questions"
            :key="question.id"
            class="flex items-start gap-2 py-3"
            :class="{ 'ms-3 border-s-2 border-default ps-3 sm:ms-5': question.showIf }"
          >
            <div class="min-w-0 flex-1">
              <button
                type="button"
                class="text-left font-medium text-highlighted underline-offset-2 hover:underline"
                @click="editQuestion(sectionIndex, index)"
              >
                {{ question.label }}
              </button>
              <p class="mt-0.5 text-sm text-muted">{{ summary(question) }}</p>
              <p v-if="question.showIf" class="mt-1 flex items-start gap-1.5 text-sm text-muted">
                <UIcon name="i-lucide-split" class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {{ saysWhen(question.showIf) }}
              </p>
              <p
                v-for="option in conditionalOptions(question)"
                :key="option.id"
                class="mt-1 flex items-start gap-1.5 text-sm text-muted"
              >
                <UIcon name="i-lucide-split" class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                «{{ option.label }}»: {{ saysWhen(option.showIf!) }}
              </p>
              <p v-if="staysIn(question)" class="mt-1 flex items-center gap-1.5 text-sm text-muted">
                <UIcon name="i-lucide-lock" class="size-3.5 shrink-0" aria-hidden="true" />
                Il gestionale la usa: si cambiano testi e opzioni, non si toglie.
              </p>
            </div>
            <UDropdownMenu :items="questionItems(sectionIndex, index)" :content="{ align: 'end' }">
              <UButton
                icon="i-lucide-ellipsis-vertical"
                color="neutral"
                variant="ghost"
                size="sm"
                :aria-label="`Azioni per «${question.label}»`"
                class="pointer-coarse:size-11 pointer-coarse:justify-center"
              />
            </UDropdownMenu>
          </li>
        </ol>
        <p v-else class="mt-5 text-sm text-muted">Nessuna domanda: aggiungine una o togli la sezione.</p>

        <UButton
          icon="i-lucide-plus"
          color="neutral"
          variant="outline"
          label="Aggiungi una domanda"
          class="mt-4 pointer-coarse:min-h-11"
          @click="newQuestion(sectionIndex, section.questions.length)"
        />
      </section>

      <UButton
        v-if="draft.length < MAX_FORM_SECTIONS"
        icon="i-lucide-plus"
        color="neutral"
        variant="outline"
        label="Aggiungi una sezione"
        class="pointer-coarse:min-h-11"
        @click="addSection"
      />
    </div>

    <div v-else class="max-w-3xl">
      <UAlert
        class="mb-6"
        color="info"
        variant="subtle"
        icon="i-lucide-eye"
        :title="`Così la vede ${people.one}`"
        description="Puoi provare a rispondere, anche per vedere le domande condizionali e quelle obbligatorie: qui non si salva niente."
      />
      <div v-if="trySources.length" class="mb-8 space-y-4 rounded-lg border border-dashed border-default p-4">
        <p class="font-semibold text-highlighted">Per provare le condizioni</p>
        <FamiliesFormQuestionField
          v-for="source in trySources"
          :key="source.id"
          :question="source"
          :fields="tryFields"
        />
      </div>
      <UForm
        :key="form.revision"
        :state="preview.fields"
        :validate="preview.problems"
        @submit="tried"
        @error="focusFirstError"
      >
        <FamiliesFormQuestions :sections="preview.visible.value" :fields="preview.fields" :text="sample" />
        <UButton
          type="submit"
          color="neutral"
          variant="outline"
          icon="i-lucide-list-checks"
          label="Prova a salvare"
          class="mt-8 pointer-coarse:min-h-11"
        />
      </UForm>
    </div>

    <FamiliesFormQuestionModal
      v-model:open="modalOpen"
      :form-key="form.key"
      :question="editing.question"
      :saved="editing.question ? savedOf(editing.question.id) : null"
      :sources="modalSources"
      :preset="editing.preset"
      :reserved="isReserved(draft[editing.sectionIndex])"
      @submit="applyQuestion"
    />
  </div>
</template>
