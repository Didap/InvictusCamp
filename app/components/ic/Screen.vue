<script setup lang="ts">
// A form or a detail over the whole window, opened from a page (DESIGN.md, 5): never a popup. «Indietro», Esc
// and the back button of the browser or the phone all return to the page as it was. `beforeBack` can refuse,
// for example after asking about what is written and not saved.
const props = defineProps<{
  title: string
  description?: string
  beforeBack?: () => boolean | Promise<boolean>
}>()
const open = defineModel<boolean>('open', { default: false })

let asking = false
async function back() {
  if (asking) return
  asking = true
  try {
    if (!props.beforeBack || (await props.beforeBack())) open.value = false
  } finally {
    asking = false
  }
}

// Going through the history moves the address before the guards run: that closes the screen instead. A link
// inside the screen goes where it says.
const router = useRouter()
watch(
  open,
  (value, _, onCleanup) => {
    if (!value) return
    const stop = router.beforeEach(to => {
      if (router.options.history.location !== to.fullPath) return
      back()
      return false
    })
    onCleanup(stop)
  },
  { immediate: true },
)

const content = {
  onEscapeKeyDown(event: Event) {
    event.preventDefault()
    back()
  },
  // Only a toast is outside of it.
  onInteractOutside(event: Event) {
    event.preventDefault()
  },
}
</script>

<template>
  <UModal
    v-model:open="open"
    fullscreen
    :title="title"
    :close="false"
    :content="content"
    :ui="{
      header: 'gap-3',
      title: 'text-xl font-bold',
      description: 'sr-only',
      body: 'sm:py-8',
    }"
  >
    <template v-if="description || $slots.description" #description>
      <slot name="description">{{ description }}</slot>
    </template>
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
      <div class="mx-auto w-full max-w-3xl">
        <!-- The same words as the description, which is in the header for the screen readers. -->
        <p v-if="description || $slots.description" class="mb-6 max-w-prose text-muted" aria-hidden="true">
          <slot name="description">{{ description }}</slot>
        </p>
        <slot name="body" />
      </div>
    </template>
    <template v-if="$slots.footer" #footer>
      <div class="mx-auto w-full max-w-3xl"><slot name="footer" /></div>
    </template>
  </UModal>
</template>
