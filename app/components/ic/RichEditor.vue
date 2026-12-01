<script setup lang="ts">
import type { EditorToolbarItem, EditorToolbarProps } from '@nuxt/ui'
import { cleanRichText, safeHref } from '#shared/utils/rich-text'

// The editor of a formatted text (docs/spec.md, 3.7): its HTML as shared/utils/rich-text.ts keeps it. The toolbar
// offers only that; a paste from Word or Gmail loses the rest. Use it lazily (<LazyIcRichEditor>): it is heavy.
type Editor = EditorToolbarProps['editor']

const model = defineModel<string>({ required: true })
/** `fields`: the ones a text can hold, offered in a menu; `short`: for a few lines. */
withDefaults(defineProps<{ label: string; fields?: readonly string[]; short?: boolean; placeholder?: string }>(), {
  fields: () => [],
})

// What the editor holds may differ from what is kept (a blank line it adds at the end, to write on): the model
// changes only when what is kept does, so a click is not a change.
const html = ref(model.value)
const kept = computed(() => cleanRichText(html.value))
watch(kept, value => {
  model.value = value
})
// Changed from outside: a template, the starting text.
watch(model, value => {
  if (value !== kept.value) html.value = value
})

// The field around it checks the text when it is left, and again at every change once it has an error.
const { emitFormBlur, emitFormInput, ariaAttrs } = useFormField()
watch(model, () => emitFormInput())

const starterKit = {
  heading: { levels: [2, 3] as (2 | 3)[] },
  codeBlock: false as const,
  link: {
    openOnClick: false,
    autolink: true,
    linkOnPaste: true,
    defaultProtocol: 'https',
    isAllowedUri: (url: string) => safeHref(url) !== null,
    HTMLAttributes: { target: null, rel: null },
  },
}

const button = (label: string, icon: string, item: object, shortcut: string[] = []) =>
  ({ ...item, icon, 'aria-label': label, tooltip: { text: label, kbds: shortcut } }) as EditorToolbarItem
const items: EditorToolbarItem[][] = [
  [
    button('Annulla', 'i-lucide-undo-2', { kind: 'undo' }, ['meta', 'z']),
    button('Ripeti', 'i-lucide-redo-2', { kind: 'redo' }, ['meta', 'shift', 'z']),
  ],
  [
    button('Titolo', 'i-lucide-heading-2', { kind: 'heading', level: 2 }),
    button('Titolo piccolo', 'i-lucide-heading-3', { kind: 'heading', level: 3 }),
  ],
  [
    button('Grassetto', 'i-lucide-bold', { kind: 'mark', mark: 'bold' }, ['meta', 'b']),
    button('Corsivo', 'i-lucide-italic', { kind: 'mark', mark: 'italic' }, ['meta', 'i']),
    button('Sottolineato', 'i-lucide-underline', { kind: 'mark', mark: 'underline' }, ['meta', 'u']),
    button('Barrato', 'i-lucide-strikethrough', { kind: 'mark', mark: 'strike' }),
  ],
  [
    { slot: 'link' as const },
    button('Elenco puntato', 'i-lucide-list', { kind: 'bulletList' }),
    button('Elenco numerato', 'i-lucide-list-ordered', { kind: 'orderedList' }),
    button('Citazione', 'i-lucide-text-quote', { kind: 'blockquote' }),
    button('Linea', 'i-lucide-minus', { kind: 'horizontalRule' }),
  ],
  [
    button('Togli la formattazione', 'i-lucide-remove-formatting', { kind: 'clearFormatting' }),
    { slot: 'field' as const },
  ],
]

const root = useTemplateRef<{ editor?: Editor }>('root')
const fieldItems = (names: readonly string[]) =>
  names.map(name => ({
    label: `{${name}}`,
    onSelect: () => root.value?.editor?.chain().focus().insertContent(`{${name}}`).run(),
  }))

// ─── Link ───
const linkOpen = ref(false)
const address = ref('')
const words = ref('')
const needsWords = ref(false)
const refused = ref(false)

/** Opens on the link under the cursor, whole, or on the selected words; without any it asks for them. */
function openLink(editor: Editor, open: boolean) {
  linkOpen.value = open
  if (!open) return
  if (editor.isActive('link')) editor.chain().extendMarkRange('link').run()
  address.value = editor.getAttributes('link').href ?? ''
  words.value = ''
  needsWords.value = editor.state.selection.empty
  refused.value = false
}
function applyLink(editor: Editor) {
  const href = safeHref(address.value)
  refused.value = !href
  if (!href) return
  const chain = editor.chain().focus()
  if (needsWords.value) {
    const text = words.value.trim() || address.value.trim()
    chain.insertContent([
      { type: 'text', text, marks: [{ type: 'link', attrs: { href } }] },
      { type: 'text', text: ' ' },
    ])
  } else chain.setLink({ href })
  chain.run()
  linkOpen.value = false
}
function removeLink(editor: Editor) {
  editor.chain().focus().extendMarkRange('link').unsetLink().run()
  linkOpen.value = false
}
</script>

<template>
  <UEditor
    ref="root"
    v-slot="{ editor }"
    v-model="html"
    content-type="html"
    :starter-kit="starterKit"
    :image="false"
    :mention="false"
    :placeholder="placeholder ? { placeholder, mode: 'firstLine' } : undefined"
    role="textbox"
    aria-multiline="true"
    :aria-label="label"
    v-bind="ariaAttrs"
    :on-blur="() => emitFormBlur()"
    class="rounded-md border border-accented bg-default focus-within:border-primary focus-within:ring focus-within:ring-primary"
    :ui="{ base: ['rich-text px-3 py-3 sm:px-3', short ? 'min-h-20' : 'min-h-56'] }"
  >
    <!-- A click on a button leaves the cursor in the text: the next key is not lost. -->
    <UEditorToolbar
      :editor="editor"
      :items="items"
      aria-label="Formattazione del testo"
      class="sticky top-0 z-10 flex-wrap rounded-t-md border-b border-accented bg-default px-2 py-1.5"
      @mousedown.prevent
    >
      <template #link>
        <UPopover :open="linkOpen" :content="{ align: 'start' }" @update:open="openLink(editor, $event)">
          <UTooltip text="Link">
            <UButton
              icon="i-lucide-link"
              aria-label="Link"
              size="sm"
              :color="editor.isActive('link') ? 'primary' : 'neutral'"
              :variant="editor.isActive('link') ? 'soft' : 'ghost'"
            />
          </UTooltip>
          <template #content>
            <div class="w-80 max-w-[calc(100vw-2rem)] space-y-3 p-4" @keydown.enter.prevent="applyLink(editor)">
              <UFormField v-if="needsWords" label="Testo del link">
                <UInput v-model="words" autocomplete="off" placeholder="Es. il nostro sito" class="w-full" />
              </UFormField>
              <UFormField
                label="Indirizzo"
                :error="refused ? 'Scrivi un indirizzo web o un’email, ad esempio invictuscamp.it' : undefined"
              >
                <UInput
                  v-model="address"
                  autofocus
                  autocomplete="off"
                  inputmode="url"
                  placeholder="https://…"
                  class="w-full"
                />
              </UFormField>
              <div class="flex flex-wrap justify-end gap-2">
                <UButton
                  v-if="editor.isActive('link')"
                  label="Togli il link"
                  color="neutral"
                  variant="ghost"
                  class="me-auto"
                  @click="removeLink(editor)"
                />
                <UButton label="Metti il link" icon="i-lucide-check" @click="applyLink(editor)" />
              </div>
            </div>
          </template>
        </UPopover>
      </template>
      <template #field>
        <UDropdownMenu v-if="fields.length" :items="fieldItems(fields)">
          <UButton
            label="Campo"
            icon="i-lucide-braces"
            trailing-icon="i-lucide-chevron-down"
            size="sm"
            color="neutral"
            variant="ghost"
            aria-label="Inserisci un campo che si compila da solo"
          />
        </UDropdownMenu>
      </template>
    </UEditorToolbar>
  </UEditor>
</template>
