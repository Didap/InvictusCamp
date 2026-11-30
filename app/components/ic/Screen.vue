<script setup lang="ts">
// A form or a detail over the whole window, opened from a page (DESIGN.md, 5): never a popup. «Indietro», Esc
// and the back button of the browser or the phone ($screens) return to the page as it was, asking first when
// something is not saved.
const props = withDefaults(
  defineProps<{
    title: string
    description?: string
    /** Whether leaving loses something. Left out: whether something was typed since it opened. */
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
const dirty = computed(() => open.value && (props.unsaved ?? typed.value))
const canLeave = useLeaveGuard(dirty)

let asking = false
async function back() {
  if (asking) return
  asking = true
  try {
    if (await canLeave()) open.value = false
  } finally {
    asking = false
  }
}

const { $screens } = useNuxtApp()
watch(
  open,
  (value, _, onCleanup) => {
    typed.value = false
    if (value) onCleanup($screens.open({ back, asks: () => dirty.value }))
  },
  { immediate: true },
)

const descriptionId = useId()
const content = computed(() => ({
  ...(props.description || slots.description ? { 'aria-describedby': descriptionId } : {}),
  onEscapeKeyDown(event: Event) {
    event.preventDefault()
    back()
  },
  // Only a toast is outside of it.
  onInteractOutside(event: Event) {
    event.preventDefault()
  },
}))
</script>

<template>
  <UModal
    v-model:open="open"
    fullscreen
    :title="title"
    :close="false"
    :content="content"
    :ui="{ header: 'gap-3', title: 'text-xl font-bold', body: 'sm:py-8' }"
  >
    <!-- Not the built-in close: it would close at once, without asking. -->
    <template #actions>
      <UButton
        icon="i-lucide-arrow-left"
        label="Indietro"
        color="neutral"
        variant="ghost"
        class="order-first self-start pointer-coarse:min-h-11"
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
      <div class="mx-auto w-full max-w-3xl"><slot name="footer" :back="back" /></div>
    </template>
  </UModal>
</template>
