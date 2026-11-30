<script setup lang="ts">
import { PRIVACY_INTRO, PRIVACY_SECTIONS, PRIVACY_SUMMARY, PRIVACY_UPDATED } from '#shared/content/privacy'
import { formatDay } from '#shared/utils/format'

// The text of the privacy notice (shared/content/privacy.ts), the same on the public page and in the dashboard: the
// summary, the index, then the sections, each with its anchor.
const route = useRoute()

// Opened on a section (/privacy#foto): the text was not there yet when the browser looked for it.
onMounted(() => {
  if (route.hash) document.getElementById(route.hash.slice(1))?.scrollIntoView()
})
</script>

<template>
  <div>
    <p class="max-w-prose text-muted">{{ PRIVACY_INTRO }}</p>
    <p class="mt-3 text-sm text-muted">Ultimo aggiornamento: {{ formatDay(PRIVACY_UPDATED, 'long') }}</p>

    <IcSection title="In breve">
      <ul class="max-w-prose space-y-3">
        <li v-for="point in PRIVACY_SUMMARY" :key="point" class="flex items-start gap-3">
          <UIcon name="i-lucide-check" class="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>{{ point }}</span>
        </li>
      </ul>
    </IcSection>

    <IcSection title="Indice">
      <nav aria-label="Indice dell’informativa">
        <ul class="grid gap-x-8 sm:grid-cols-2">
          <li v-for="section in PRIVACY_SECTIONS" :key="section.id">
            <!-- A plain link: in the dashboard the text scrolls inside its panel, where the router does not scroll. -->
            <a
              :href="`#${section.id}`"
              class="inline-block rounded-sm py-1.5 font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary pointer-coarse:py-2.5"
              >{{ section.title }}</a
            >
          </li>
        </ul>
      </nav>
    </IcSection>

    <IcSection
      v-for="section in PRIVACY_SECTIONS"
      :id="section.id"
      :key="section.id"
      :title="section.title"
      class="scroll-mt-4"
    >
      <div class="space-y-4">
        <template v-for="(block, index) in section.blocks" :key="index">
          <h3 v-if="'heading' in block" class="pt-4 font-bold text-highlighted first:pt-0">{{ block.heading }}</h3>
          <p v-else-if="'text' in block" class="max-w-prose">{{ block.text }}</p>
          <ul v-else-if="'list' in block" class="max-w-prose list-disc space-y-2 ps-5 marker:text-dimmed">
            <li v-for="item in block.list" :key="item">{{ item }}</li>
          </ul>
          <dl v-else class="divide-y divide-default border-y border-default">
            <div
              v-for="detail in block.details"
              :key="detail.label"
              class="gap-x-6 py-3 sm:grid sm:grid-cols-[12rem_minmax(0,1fr)]"
            >
              <dt class="font-semibold text-highlighted">{{ detail.label }}</dt>
              <dd class="mt-1 max-w-prose sm:mt-0">
                <ULink
                  v-if="detail.href"
                  :to="detail.href"
                  class="font-semibold break-words text-primary underline-offset-2 hover:underline"
                  >{{ detail.text }}</ULink
                >
                <template v-else>{{ detail.text }}</template>
                <span v-if="detail.basis" class="mt-1 block text-sm text-muted">
                  Base giuridica: {{ detail.basis }}.
                </span>
              </dd>
            </div>
          </dl>
        </template>
      </div>
    </IcSection>
  </div>
</template>
