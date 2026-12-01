<script setup lang="ts">
import { linkAddresses, parseRichText, richTextHtml } from '#shared/utils/rich-text'

// A formatted text, as it was written: the message of a convocation, one already sent. Read again here, so nothing but
// its short list of tags shows (shared/utils/rich-text.ts); its links leave the page where it is.
const props = defineProps<{ html: string }>()
const safe = computed(() =>
  // Only a link starts so: what is written is escaped.
  richTextHtml(linkAddresses(parseRichText(props.html))).replaceAll('<a ', '<a target="_blank" rel="noopener" '),
)
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div class="rich-text break-words" v-html="safe" />
</template>
