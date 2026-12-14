<script setup lang="ts">
import type { FamilyTagDto } from '#shared/types/families'
import type { StaffTagColor } from '#shared/utils/constants'
import { plural } from '#shared/utils/format'

// The tags of the families (e.g. «Già venuta»): the administration creates, renames, recolours and deletes them here.
// A name is saved when the field is left; deleting takes the tag away from every family that has it.
const open = defineModel<boolean>('open', { default: false })
/** A tag was deleted: the families that had it changed. Names refresh by themselves (useFamilyTags). */
const emit = defineEmits<{ deleted: [id: string] }>()

const api = useApi()
const confirm = useConfirm()
const { options } = useEnums()
const { tags, refresh } = useFamilyTags()
const colorItems = options('staffTagColor').map(option => ({ label: option.label, value: option.value }))

/** The names being edited, by id: reset from the server after every change. */
const names = ref<Record<string, string>>({})
watch(
  tags,
  () => {
    names.value = Object.fromEntries(tags.value.map(tag => [tag.id, tag.name]))
  },
  { immediate: true },
)
watch(open, value => {
  if (!value) return
  fresh.name = ''
  refresh()
})

/** Changes on their way: the controls wait for all of them. */
const running = ref(0)
const busy = computed(() => running.value > 0)
/** Runs a change and reloads the tags; false when it failed (the error is shown). */
async function run(action: () => Promise<unknown>, success: string): Promise<boolean> {
  running.value++
  try {
    await action()
    notifySuccess(success)
    return true
  } catch (error) {
    notifyError(error)
    return false
  } finally {
    await refresh()
    running.value--
  }
}

function save(tag: FamilyTagDto, color = tag.color) {
  // An emptied name goes back to the saved one; a colour picked meanwhile is saved with it.
  let name = (names.value[tag.id] ?? '').trim()
  if (!name) {
    names.value[tag.id] = tag.name
    name = tag.name
  }
  if (name === tag.name && color === tag.color) return
  const url: string = `/api/admin/families/tags/${tag.id}`
  return run(() => api<{ ok: true }>(url, { method: 'PUT', body: { name, color } }), 'Modifica salvata')
}

const usage = (tag: FamilyTagDto) => (tag.families ? plural(tag.families, 'famiglia', 'famiglie') : 'Nessuna')

async function remove(tag: FamilyTagDto) {
  const ok = await confirm({
    title: `Elimini «${tag.name}»?`,
    description: tag.families
      ? `Ce l’hanno ${plural(tag.families, 'famiglia', 'famiglie')}: lo perdono. Nessuna email parte.`
      : 'Non ce l’ha ancora nessuna famiglia. Nessuna email parte.',
    confirmLabel: 'Elimina',
    danger: true,
  })
  if (!ok) return
  const url: string = `/api/admin/families/tags/${tag.id}`
  if (await run(() => api<{ ok: true }>(url, { method: 'DELETE' }), 'Tag eliminato')) emit('deleted', tag.id)
}

const fresh = reactive({ name: '', color: 'neutral' as StaffTagColor })
async function add() {
  const name = fresh.name.trim()
  if (!name) return
  const body = { name, color: fresh.color }
  const added = await run(
    () => api<{ id: string }>('/api/admin/families/tags', { method: 'POST', body }),
    'Tag aggiunto',
  )
  if (added) fresh.name = ''
}
</script>

<template>
  <!-- The names there are saved as soon as they are written. -->
  <IcScreen
    v-model:open="open"
    :values="fresh.name.trim()"
    title="Tag delle famiglie"
    description="Li vedi solo tu: le famiglie non li vedono mai. Un nome si salva quando esci dal campo."
  >
    <template #body>
      <ul class="divide-y divide-default rounded-lg border border-default">
        <li v-for="tag in tags" :key="tag.id" class="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
          <UInput
            v-model="names[tag.id]"
            :aria-label="`Nome del tag ${tag.name}`"
            :maxlength="40"
            :disabled="busy"
            class="min-w-0 flex-1 basis-48"
            @change="save(tag)"
          />
          <USelect
            :model-value="tag.color"
            :items="colorItems"
            :aria-label="`Colore del tag ${tag.name}`"
            :disabled="busy"
            class="w-32"
            @update:model-value="value => save(tag, value as StaffTagColor)"
          />
          <UBadge :label="usage(tag)" :color="tag.color" variant="subtle" class="tabular-nums" />
          <UButton
            icon="i-lucide-trash-2"
            color="neutral"
            variant="ghost"
            :aria-label="`Elimina il tag ${tag.name}`"
            :disabled="busy"
            @click="remove(tag)"
          />
        </li>
        <li v-if="!tags.length" class="p-4 text-muted">Nessun tag: aggiungi il primo qui sotto.</li>
      </ul>

      <form class="mt-4 flex flex-wrap items-end gap-3" @submit.prevent="add">
        <UFormField label="Nuovo tag" class="min-w-0 flex-1 basis-56">
          <UInput v-model="fresh.name" :maxlength="40" placeholder="Es. Già venuta" class="w-full" />
        </UFormField>
        <UFormField label="Colore" class="w-32">
          <USelect v-model="fresh.color" :items="colorItems" class="w-full" />
        </UFormField>
        <UButton type="submit" icon="i-lucide-plus" label="Aggiungi" :disabled="!fresh.name.trim()" :loading="busy" />
      </form>
    </template>
  </IcScreen>
</template>
