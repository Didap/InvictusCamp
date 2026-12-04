<script setup lang="ts">
import type { RadioGroupItem } from '@nuxt/ui'
import { formText, memberContext } from '#shared/content/forms'
import { joinMemberAnswers, splitMemberAnswers } from '#shared/content/member-form'
import { COMPOSITION_GROUPS, compositionGroupOf, memberSchemaFor } from '#shared/schemas/families'
import type { OwnFamilyMember } from '#shared/types/families'
import {
  MEMBER_FORMS,
  type AnswerFiles,
  type FormAnswers,
  type FormView,
  type MemberFormKey,
} from '#shared/types/forms'
import type { MemberGender, MemberKind, MemberRelationship } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { asksGuardianship, cardSigner, fullName, isEmptyCard } from '#shared/utils/format'
import { focusFirstError } from '~/utils/errors'
import type { FormFiles } from '~/utils/form-answers'

// Adds or edits a member of the signed-in family. It starts from who the card is about, which picks one of the
// three forms the administration built (docs/spec.md, 3.8). Its questions, after the fixed fields, are health
// data: they appear only with the consent; without it the request carries no health data at all.
const props = defineProps<{
  member: OwnFamilyMember | null
  consent: boolean
  /** The first names of the young people with a condition, «Luca e Sara»: the relationship is to them. */
  reference: string
  /** The forms of the cards, each with its revision. */
  forms: Record<MemberFormKey, FormView>
  /** The files of the answers of the cards. */
  files: AnswerFiles
}>()
const open = defineModel<boolean>('open', { default: false })
/** `stale`: a form changed meanwhile, the page loads the new ones. */
const emit = defineEmits<{ saved: []; stale: [] }>()

interface State {
  firstName: string
  lastName: string
  birthDate: string
  gender: MemberGender | undefined
  relationship: MemberRelationship | undefined
  kind: MemberKind | undefined
  isReferent: boolean
  birthPlace: string
  fiscalCode: string
  email: string
  phone: string
  underGuardianship: boolean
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
    birthPlace: member?.birthPlace ?? '',
    fiscalCode: member?.fiscalCode ?? '',
    email: member?.email ?? '',
    phone: member?.phone ?? '',
    underGuardianship: member?.underGuardianship ?? false,
    health: { hasDisability: member?.health?.hasDisability ?? false },
  }
}

const state = reactive<State>(initialState(null))
/** Who the card is about; undefined until a new card says it. */
const group = computed<MemberFormKey | undefined>(() =>
  state.kind ? compositionGroupOf({ kind: state.kind, hasDisability: state.health.hasDisability }) : undefined,
)
/** Only a young person can be the one with a condition, whom the others' relationship refers to: none of their own. */
const withCondition = computed(() => group.value === 'youngWithCondition')
const form = computed(() => (group.value ? props.forms[group.value] : null))

/** The holder's card asks no email nor phone: theirs are the account's and the family's. */
const holder = computed(() => Boolean(props.member?.isHolder))
const schema = computed(() => memberSchemaFor(holder.value))
/** The guardianship is asked of an adult young person with a condition; email and phone of who signs alone. */
const signer = computed(() => {
  const card = { holder: holder.value, birthDate: state.birthDate, hasDisability: withCondition.value }
  return {
    asksGuardianship: asksGuardianship(card),
    alone: cardSigner({ ...card, underGuardianship: state.underGuardianship }) === 'self',
  }
})
const { fields, typed, visible, load, answers, problems } = useFormAnswers({
  sections: () => form.value?.sections ?? [],
  context: () =>
    memberContext({
      birthDate: state.birthDate,
      gender: state.gender,
      relationship: withCondition.value ? null : state.relationship,
      isReferent: state.isReferent,
    }),
})
/** Everything typed in the forms picked so far: changing who the card is about and back loses nothing. */
let written: FormAnswers = {}
function choose(key: MemberFormKey) {
  written = { ...written, ...typed.value }
  const { kind, hasDisability } = COMPOSITION_GROUPS.find(item => item.key === key)!
  state.kind = kind
  state.health.hasDisability = hasDisability
  load(written)
}
/** The file questions: a file goes to the documents of the family, of this card (or of the one being added). */
const known = reactive<AnswerFiles>({})
const files = computed<FormFiles>(() => ({
  endpoint: '/api/family/members/file',
  fields: { form: group.value, memberId: props.member?.id, name: state.firstName.trim() },
  known,
}))
watch(open, value => {
  if (!value) return
  Object.assign(state, initialState(props.member))
  written = joinMemberAnswers(props.member?.health ?? {})
  load(written)
  Object.assign(known, props.files)
})

const { options } = useEnums()
const relationships = options('memberRelationship')
const genders = options('memberGender').map(({ value, label }) => ({ value, label }))
const today = todayIso()
/** The choice the card starts with. Saying that someone has a condition is health data: it takes the consent. */
const choices = computed(() =>
  MEMBER_FORMS.map((key): RadioGroupItem => {
    const { label, help } = formText(key, props.forms[key].texts, 'choice')
    const locked = key === 'youngWithCondition' && !props.consent
    const description = locked
      ? 'Per sceglierlo serve il tuo consenso ai dati sulla salute: lo trovi nella pagina Componenti, sotto l’elenco.'
      : help
    return { value: key, label, description, disabled: locked }
  }),
)
/** The words of a fixed field, in the form picked. */
const words = (id: string) => formText(group.value!, form.value!.texts, id)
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
    birthPlace: state.birthPlace,
    fiscalCode: state.fiscalCode,
    // The server keeps each only for whom it is asked.
    email: state.email,
    phone: state.phone,
    underGuardianship: state.underGuardianship,
    ...(props.consent
      ? {
          health: { hasDisability: withCondition.value, ...splitMemberAnswers(answers()) },
          formRevision: form.value?.revision,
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
      const before = { ...written, ...typed.value }
      watch(
        () => props.forms,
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
  <IcScreen
    v-model:open="open"
    :title="title"
    description="I campi con l’asterisco sono obbligatori."
    :values="[state, typed]"
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        :validate="() => (consent ? problems() : [])"
        class="space-y-5"
        @submit="save"
        @error="focusFirstError"
      >
        <UFormField name="kind" required>
          <URadioGroup
            :model-value="group"
            :items="choices"
            value-key="value"
            legend="Di chi è questa scheda?"
            variant="card"
            required
            @update:model-value="choose($event as MemberFormKey)"
          />
        </UFormField>
        <template v-if="group">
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
          <UFormField name="isReferent">
            <UCheckbox
              v-model="state.isReferent"
              :label="words('isReferent').label"
              :description="words('isReferent').help"
              :ui="{ description: 'whitespace-pre-wrap' }"
            />
          </UFormField>

          <div class="grid gap-5 sm:grid-cols-2">
            <UFormField :label="words('birthPlace').label" name="birthPlace" :help="words('birthPlace').help" required>
              <UInput v-model="state.birthPlace" autocomplete="off" class="w-full" />
            </UFormField>
            <UFormField :label="words('fiscalCode').label" name="fiscalCode" required>
              <UInput
                v-model="state.fiscalCode"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                maxlength="20"
                class="w-full uppercase"
              />
            </UFormField>
          </div>
          <UFormField v-if="signer.asksGuardianship" name="underGuardianship">
            <UCheckbox
              v-model="state.underGuardianship"
              :label="personal(words('underGuardianship').label)"
              :description="words('underGuardianship').help"
              :ui="{ description: 'whitespace-pre-wrap' }"
            />
          </UFormField>
          <div v-if="signer.alone" class="grid gap-5 sm:grid-cols-2">
            <UFormField :label="words('email').label" name="email" :help="words('email').help" required>
              <UInput v-model="state.email" type="email" autocomplete="off" class="w-full" />
            </UFormField>
            <UFormField :label="words('phone').label" name="phone" :help="words('phone').help" required>
              <UInput v-model="state.phone" type="tel" autocomplete="off" class="w-full" />
            </UFormField>
          </div>

          <FamiliesFormQuestions
            v-if="consent"
            layout="groups"
            :sections="visible"
            :fields="fields"
            :text="personal"
            :files="files"
          />
          <UAlert
            v-else
            color="neutral"
            variant="subtle"
            icon="i-lucide-lock"
            title="Dati sulla salute"
            description="Per indicare allergie, intolleranze e, per i ragazzi, patologie e disabilità serve prima il tuo consenso: lo trovi nella pagina Componenti, sotto l’elenco."
          />
        </template>

        <div class="flex flex-wrap justify-end gap-2 pt-2">
          <IcScreenCancel />
          <UButton
            type="submit"
            :loading="saving"
            :label="member ? 'Salva' : 'Aggiungi'"
            class="pointer-coarse:min-h-11"
          />
        </div>
      </UForm>
    </template>
  </IcScreen>
</template>
