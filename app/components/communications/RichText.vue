<script setup lang="ts">
import { cleanRichText } from '#shared/utils/rich-text'

// The formatted text of a message, as it was written. Cleaned again here, so nothing but its short list of tags shows.
const props = defineProps<{ html: string }>()
const safe = computed(() => cleanRichText(props.html))
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div class="rich-text break-words" v-html="safe" />
</template>
