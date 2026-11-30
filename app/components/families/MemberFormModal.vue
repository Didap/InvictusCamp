<script setup lang="ts">
import { formText, memberContext } from '#shared/content/forms'
import { joinMemberAnswers, splitMemberAnswers } from '#shared/content/member-form'
import { memberSchema } from '#shared/schemas/families'
import type { OwnFamilyMember } from '#shared/types/families'
import type { FormView } from '#shared/types/forms'
import { YES_NO_ITEMS, type MemberGender, type MemberKind, type MemberRelationship } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { fullName, isEmptyCard, isYoungWithCondition } from '#shared/utils/format'
import { focusFirstError } from '~/utils/errors'

// Adds or edits a member of the signed-in family. The questions after the fixed fields are the form of the
// cards, as the administration built it (docs/spec.md, 3.8): health data, so they appear only with the consent;
// without it the request carries no health data at all.
const props = defineProps<{
  member: OwnFamilyMember | null
  consent: boolean
  /** The first names of the young people with a condition, «Luca e Sara»: the relationship is to them. */
  reference: string
  /** The form of the cards, with its revision. */
  form: FormView
}>()
const open = defineModel<boolean>('open', { default: false })
/** `stale`: the form changed meanwhile, the page loads the new one. */
const emit = defineEmits<{ saved: []; stale: [] }>()

interface State {
  firstName: string
  lastName: string
  birthDate: string
  gender: MemberGender | undefined
  relationship: MemberRelationship | undefined
  kind: MemberKind | undefined
  isReferent: boolean
  health: { hasDisability: boolean }
}

function initialState(member: OwnFamilyMember | null): State {
  return {
    firstName: member?.firstName ?? '',
    lastName: member?.lastName ?? '',
    birthDate: member?.birthDate ?? '',
    gender: member?.gender ?? undefined,
    relationship: member?.relationship ?? undefined,
    kind: member?.kind,
    isReferent: member?.isReferent ?? false,
    health: { hasDisability: member?.health?.hasDisability ?? false },
  }
}

const state = reactive<State>(initialState(null))
const { fields, typed, visible, load, answers, problems } = useFormAnswers({
  key: 'member',
  sections: () => props.form.sections,
  context: () =>
    memberContext({
      kind: state.kind,
      hasDisability: state.health.hasDisability,
      birthDate: state.birthDate,
      gender: state.gender,
      relationship: withCondition.value ? null : state.relationship,
      isReferent: state.isReferent,
    }),
})
// What the form held when it opened: health details take time to write, so closing with changes asks first.
const opened = ref('')
const held = () => JSON.stringify([state, typed.value])
watch(open, value => {
  if (!value) return
  Object.assign(state, initialState(props.member))
  load(joinMemberAnswers(props.member?.health ?? {}))
  opened.value = held()
})
const dirty = computed(() => open.value && held() !== opened.value)
const confirm = useConfirm()

async function close() {
  if (dirty.value) {
    const ok = await confirm({
      title: 'Chiudi senza salvare?',
      description: 'Quello che hai scritto in questa scheda andrà perso.',
      confirmLabel: 'Chiudi senza salvare',
      cancelLabel: 'Continua a scrivere',
      danger: true,
    })
    if (!ok) return
  }
  open.value = false
}

const { options } = useEnums()
const relationships = options('memberRelationship')
const kinds = options('memberKind')
const genders = options('memberGender').map(({ value, label }) => ({ value, label }))
const today = todayIso()
/**
 * Only a young person can be the one with a condition (an adult's card asks none of it), and that is the
 * person the others' relationship refers to: no relationship of their own.
 */
const withCondition = computed(() =>
  isYoungWithCondition({ kind: state.kind ?? 'adult', hasDisability: state.health.hasDisability }),
)
/** The words of a fixed field. */
const words = (id: string) => formText('member', props.form.texts, id)
const relationshipLabel = computed(() => {
  const { label } = words('relationship')
  return props.reference
    ? label.replaceAll('{nome}', props.reference)
    : label
        .replaceAll('a {nome}', 'al ragazzo o alla ragazza con patologia o disabilità')
        .replaceAll('{nome}', 'il ragazzo o la ragazza con patologia o disabilità')
})
/** {nome} in the questions is who the card is about. */
const personal = (value: string) => value.replaceAll('{nome}', state.firstName.trim() || 'questa persona')
/** The young person's question comes before the form, which can depend on it. */
const asksCondition = computed(() => state.kind === 'young')
const api = useApi()
const saving = ref(false)

/** A card created from the family data and still empty: the family fills it in for the first time. */
const emptyCard = computed(() => Boolean(props.member && isEmptyCard(props.member)))
const title = computed(() => {
  if (!props.member) return 'Aggiungi un componente'
  return emptyCard.value ? 'Compila la scheda' : `Modifica ${fullName(props.member)}`
})

async function save() {
  saving.value = true
  const body = {
    firstName: state.firstName,
    lastName: state.lastName,
    birthDate: state.birthDate,
    gender: state.gender,
    relationship: withCondition.value ? null : state.relationship,
    kind: state.kind,
    isReferent: state.isReferent,
    ...(props.consent
      ? {
          health: { hasDisability: withCondition.value, ...splitMemberAnswers(answers()) },
          formRevision: props.form.revision,
        }
      : {}),
  }
  try {
    if (props.member) {
      await api(`/api/family/members/${props.member.id}`, { method: 'PATCH', body })
      notifySuccess(emptyCard.value ? 'Scheda compilata' : 'Dati salvati', fullName(state))
    } else {
      await api('/api/family/members', { method: 'POST', body })
      notifySuccess('Componente aggiunto')
    }
    open.value = false
    emit('saved')
  } catch (error) {
    notifyError(error, 'Dati non salvati')
    if (apiErrorData(error)?.reason === 'form_changed') {
      const before = typed.value
      watch(
        () => props.form.revision,
        () => load(before),
        { once: true },
      )
      emit('stale')
    }
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    description="I campi con l’asterisco sono obbligatori."
    :dismissible="!dirty"
    :close="false"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <!-- Not the built-in close: it would close at once, without asking about the changes. -->
    <template #actions>
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        aria-label="Chiudi"
        class="self-start pointer-coarse:size-11 pointer-coarse:justify-center"
        @click="close"
      />
    </template>
    <template #body>
      <UForm
        :schema="memberSchema"
        :state="state"
        :validate="() => (consent ? problems() : [])"
        class="space-y-5"
        @submit="save"
        @error="focusFirstError"
      >
        <div class="grid gap-5 sm:grid-cols-2">
          <UFormField :label="words('firstName').label" name="firstName" required>
            <UInput v-model="state.firstName" autocomplete="off" class="w-full" />
          </UFormField>
          <UFormField :label="words('lastName').label" name="lastName" required>
            <UInput v-model="state.lastName" autocomplete="off" class="w-full" />
          </UFormField>
          <UFormField :label="words('birthDate').label" name="birthDate" required>
            <UInput v-model="state.birthDate" type="date" :max="today" min="1900-01-01" class="w-full" />
          </UFormField>
          <UFormField :label="words('gender').label" name="gender" :help="words('gender').help" required>
            <USelect v-model="state.gender" :items="genders" value-key="value" placeholder="Scegli" class="w-full" />
          </UFormField>
          <UFormField v-if="!withCondition" :label="relationshipLabel" name="relationship" required>
            <USelect
              v-model="state.relationship"
              :items="relationships"
              value-key="value"
              placeholder="Scegli"
              class="w-full"
            />
          </UFormField>
        </div>
        <UFormField name="kind" required>
          <URadioGroup
            v-model="state.kind"
            :items="kinds"
            value-key="value"
            :legend="words('kind').label"
            orientation="horizontal"
          />
        </UFormField>
        <UFormField name="isReferent">
          <UCheckbox
            v-model="state.isReferent"
            :label="words('isReferent').label"
            :description="words('isReferent').help"
            :ui="{ description: 'whitespace-pre-wrap' }"
          />
        </UFormField>

        <template v-if="consent">
          <!-- Only a young person can be the one with a condition: adults and siblings are not asked. -->
          <div v-if="asksCondition" class="rounded-lg border border-default p-4">
            <URadioGroup
              v-model="state.health.hasDisability"
              :items="YES_NO_ITEMS"
              value-key="value"
              orientation="horizontal"
            >
              <template #legend>
                <span class="block font-semibold whitespace-pre-wrap text-highlighted">{{
                  words('hasDisability').label
                }}</span>
                <span
                  v-if="words('hasDisability').help"
                  class="mt-1 block max-w-prose font-normal whitespace-pre-wrap text-muted"
                  >{{ words('hasDisability').help }}</span
                >
              </template>
            </URadioGroup>
          </div>
          <FamiliesFormQuestions layout="groups" :sections="visible" :fields="fields" :text="personal" />
        </template>
        <UAlert
          v-else
          color="neutral"
          variant="subtle"
          icon="i-lucide-lock"
          title="Dati sulla salute"
          description="Per indicare allergie, intolleranze e, per i ragazzi, patologie e disabilità serve prima il tuo consenso: lo trovi in questa pagina, sotto l’elenco dei componenti."
        />

        <div class="flex flex-wrap justify-end gap-2 pt-2">
          <UButton label="Annulla" color="neutral" variant="outline" class="pointer-coarse:min-h-11" @click="close" />
          <UButton
            type="submit"
            :loading="saving"
            :label="member ? 'Salva' : 'Aggiungi'"
            class="pointer-coarse:min-h-11"
          />
        </div>
      </UForm>
    </template>
  </UModal>
</template>
