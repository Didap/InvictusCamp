<script setup lang="ts">
import type { ScreenContext } from '~/composables/useScreen'

// A form or a detail over the whole window, opened from a page (DESIGN.md, 5): never a popup. «Indietro», Esc
// and the back button of the browser or the phone ($screens) return to the page as it was, asking first when
// something is not saved.
const props = defineProps<{
  title: string
  description?: string
  /**
   * What is filled in: leaving asks when it is not as it was when the screen opened. A form inside may say it
   * instead (useScreen). With neither, it asks when something was typed.
   */
  values?: unknown
}>()
const open = defineModel<boolean>('open', { default: false })
const slots = defineSlots<{
  description?(): unknown
  body?(): unknown
  footer?(): unknown
}>()

const typed = ref(false)
/** The values of the form inside, while it is there. */
const filled = shallowRef<() => unknown>()
const values = () => (filled.value ? filled.value() : props.values)
/** An emptied field is as one never filled in. */
const snapshot = () => JSON.stringify(values(), (_, value) => (value === '' || value === null ? undefined : value))
const opened = ref<string>()
const dirty = computed(() => open.value && (values() === undefined ? typed.value : snapshot() !== opened.value))
const canLeave = useLeaveGuard(dirty)

async function back() {
  // A name saved when its field is left is saved by leaving the screen too.
  if (!dirty.value && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  if (await canLeave()) open.value = false
}
/** The form comes after the screen opened: what it starts with is how the screen opened. */
function fills(form: () => unknown) {
  filled.value = form
  opened.value = snapshot()
  onScopeDispose(() => {
    filled.value = undefined
  })
}
provide<ScreenContext>('ic-screen', { back, fills })

const { $screens } = useNuxtApp()
watch(
  open,
  (value, _, onCleanup) => {
    if (!value) return
    typed.value = false
    opened.value = snapshot()
    onCleanup($screens.open({ back, asks: () => dirty.value }))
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
        <slot name="body" />
      </div>
    </template>
    <template v-if="$slots.footer" #footer>
      <div class="mx-auto flex w-full max-w-3xl flex-wrap justify-end gap-2"><slot name="footer" /></div>
    </template>
  </UModal>
</template>
