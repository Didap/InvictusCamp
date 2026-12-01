<script setup lang="ts">
import { shownRichText } from '#shared/utils/rich-text'

// A formatted text, as it was written: the message of a convocation, one already sent. Read again here, so nothing but
// its short list of tags shows.
const props = defineProps<{ html: string }>()
const shown = computed(() => shownRichText(props.html))
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div class="rich-text break-words" v-html="shown" />
</template>
