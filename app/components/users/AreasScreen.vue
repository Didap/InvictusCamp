<script setup lang="ts">
import { isGeneral, savedAdminAreas } from '#shared/utils/admin-areas'
import type { UserListItem } from '#shared/types/users'
import { andList, fullName } from '#shared/utils/format'
import { enumLabel, type AdminArea } from '#shared/utils/constants'

// «Cambia le aree» of an admin, and «Sposta nell’amministrazione» of a family account with the areas it gets
// (docs/spec.md 3.18, §12). The change counts from their next request; no email leaves. There must always be an active
// admin of the general area: the server refuses otherwise, and the screen warns who takes it away from themself.
const props = defineProps<{ user: UserListItem | null; mode: 'areas' | 'promote' }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ saved: [] }>()

const api = useApi()
const confirm = useConfirm()
const { user: me, fetch: refreshSession } = useUserSession()
const areas = ref<AdminArea[]>([])
const saving = ref(false)
watch(open, value => {
  if (value) areas.value = props.mode === 'areas' ? [...(props.user?.adminAreas ?? [])] : ['general']
})

const name = computed(() => (props.user ? fullName(props.user) : ''))
const ownGeneral = computed(
  () =>
    props.mode === 'areas' &&
    props.user?.id === me.value?.id &&
    isGeneral(props.user?.adminAreas) &&
    !isGeneral(areas.value),
)
const summary = computed(() => {
  const saved = savedAdminAreas(areas.value)
  if (!saved.length) return 'Scegli almeno un’area.'
  const sees = isGeneral(saved)
    ? 'vede e fa tutto'
    : `vede solo le pagine e le persone di ${andList(saved.map(area => enumLabel('adminArea', area)))}`
  // The server applies them at the next request; an open page shows them once it is loaded again.
  return `${name.value} ${sees}, dal prossimo caricamento del gestionale.`
})
const promoteText = computed(() => {
  const family = props.user?.familyName ? `La scheda «${props.user.familyName}»` : 'La scheda della famiglia'
  const next =
    props.user?.status === 'invited'
      ? 'L’invito ricevuto come famiglia smette di funzionare: dopo, invia di nuovo l’invito dal menu.'
      : 'Al prossimo accesso entra nell’area dell’amministrazione.'
  return `${family} si cancella con tutto quello che contiene: componenti, iscrizioni alle sessioni, questionari, documenti e firme. Non si può annullare. ${next} Non parte nessuna email.`
})

async function save() {
  if (!props.user || !areas.value.length) return
  // Moving deletes the family with everything in it: asked once more, as every destructive action.
  if (
    props.mode === 'promote' &&
    !(await confirm({
      title: `Sposti ${name.value} nell’amministrazione?`,
      description: promoteText.value,
      confirmLabel: 'Sposta nell’amministrazione',
      danger: true,
    }))
  ) {
    return
  }
  saving.value = true
  try {
    if (props.mode === 'areas') {
      const url: string = `/api/admin/users/${props.user.id}/areas`
      await api(url, { method: 'PUT', body: { adminAreas: areas.value } })
      // One's own areas count at once in this window too: menu, pages and buttons.
      if (props.user.id === me.value?.id) await refreshSession()
      notifySuccess('Aree salvate', summary.value)
    } else {
      const url: string = `/api/admin/users/${props.user.id}/make-admin`
      await api(url, { method: 'POST', body: { adminAreas: areas.value } })
      notifySuccess(
        'Account spostato nell’amministrazione',
        props.user.status === 'invited'
          ? `Invia di nuovo l’invito a ${name.value}: ora vale per l’amministrazione.`
          : `${name.value} entra nell’amministrazione al prossimo accesso.`,
      )
    }
    open.value = false
    emit('saved')
  } catch (error) {
    notifyError(error, props.mode === 'areas' ? 'Aree non salvate' : 'Account non spostato')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <IcScreen
    v-model:open="open"
    :values="areas"
    :title="mode === 'areas' ? `Le aree di ${name}` : `Sposti ${name} nell’amministrazione?`"
    :description="
      mode === 'areas'
        ? 'Cosa vede e cosa fa nel gestionale. Il Generale comprende tutte le altre. Non parte nessuna email.'
        : promoteText
    "
  >
    <template #body>
      <div class="space-y-5">
        <UsersAreasPicker v-model="areas" />
        <p class="text-sm text-muted" aria-live="polite">{{ summary }}</p>
        <UAlert
          v-if="ownGeneral"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          title="Stai togliendo l’area Generale a te"
          description="Non potrai più cambiare le aree né gestire gli utenti. Si può solo se resta un’altra persona attiva con l’area Generale."
        />
        <div class="flex flex-wrap justify-end gap-2 pt-2">
          <IcScreenCancel />
          <UButton
            :icon="mode === 'areas' ? 'i-lucide-check' : 'i-lucide-shield-check'"
            :label="mode === 'areas' ? 'Salva le aree' : 'Sposta nell’amministrazione'"
            :color="mode === 'areas' ? 'primary' : 'error'"
            :disabled="!areas.length"
            :loading="saving"
            @click="save"
          />
        </div>
      </div>
    </template>
  </IcScreen>
</template>
