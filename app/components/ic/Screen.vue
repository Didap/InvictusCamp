<script setup lang="ts">
// A form or a detail over the whole window, opened from a page (DESIGN.md, 5): never a popup. «Indietro», Esc
// and the back button of the browser or the phone ($screens) return to the page as it was, asking first when
// something is not saved.
const props = withDefaults(
  defineProps<{
    title: string
    description?: string
    /** What is filled in: leaving asks when it is not as it was when the screen opened. Left out: when something was typed. */
    values?: unknown
    /** Whether leaving loses something, from a screen that knows it. */
    unsaved?: boolean
  }>(),
  { unsaved: undefined },
)
const open = defineModel<boolean>('open', { default: false })
const slots = defineSlots<{
  description?(): unknown
  body?(props: { back: () => void }): unknown
  footer?(props: { back: () => void }): unknown
}>()

const typed = ref(false)
/** An emptied field is as one never filled in; of a file, only which one. */
const snapshot = () =>
  JSON.stringify(props.values, (_, value) =>
    value instanceof File ? value.name : value === '' || value === null ? undefined : value,
  )
const opened = ref<string>()
const changed = computed(() => (props.values === undefined ? typed.value : snapshot() !== opened.value))
const dirty = computed(() => open.value && (props.unsaved ?? changed.value))
const canLeave = useLeaveGuard(dirty)

async function back() {
  // A name saved when its field is left is saved by leaving the screen too.
  if (!dirty.value && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  if (await canLeave()) open.value = false
}

const { $screens } = useNuxtApp()
watch(
  open,
  (value, _, onCleanup) => {
    typed.value = false
    opened.value = snapshot()
    if (value) onCleanup($screens.open({ back, asks: () => dirty.value }))
  },
  { immediate: true },
)

const descriptionId = useId()
const content = computed(() => ({
  ...(props.description || slots.description ? { 'aria-describedby': descriptionId } : {}),
  onEscapeKeyDown: back,
}))
</script>

<template>
  <UModal
    v-model:open="open"
    fullscreen
    :title="title"
    :close="false"
    :dismissible="false"
    :content="content"
    :ui="{ header: 'gap-3', title: 'text-xl font-bold', body: 'sm:py-8' }"
  >
    <!-- Not the built-in close, Esc or click outside (a toast): they would close at once, without asking. -->
    <template #actions>
      <UButton
        icon="i-lucide-arrow-left"
        label="Indietro"
        color="neutral"
        variant="ghost"
        class="order-first self-start"
        @click="back"
      />
    </template>
    <template #body>
      <div class="mx-auto w-full max-w-3xl" @input="typed = true">
        <p v-if="description || $slots.description" :id="descriptionId" class="mb-6 max-w-prose text-muted">
          <slot name="description">{{ description }}</slot>
        </p>
        <slot name="body" :back="back" />
      </div>
    </template>
    <template v-if="$slots.footer" #footer>
      <div class="mx-auto flex w-full max-w-3xl flex-wrap justify-end gap-2"><slot name="footer" :back="back" /></div>
    </template>
  </UModal>
</template>
