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
  footer?(): unknown
}>()

const typed = ref(false)
const dirty = computed(() => open.value && (props.unsaved ?? typed.value))
const canLeave = useLeaveGuard(dirty)

async function back() {
  if (await canLeave()) open.value = false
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
      <div class="mx-auto flex w-full max-w-3xl flex-wrap justify-end gap-2"><slot name="footer" /></div>
    </template>
  </UModal>
</template>
