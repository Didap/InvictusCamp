<script setup lang="ts">
import type { FamilyLodging } from '#shared/types/lodgings'
import { enumLabel } from '#shared/utils/constants'
import { bedKindsLabel, bedsLabel, featureLabels, lodgingName } from '#shared/utils/lodgings'

// «Il tuo alloggio» in a session of the family (docs/spec.md 3.11), once the layout is shown to the families: where
// it is, how it is made and its photos, which open big over the page.
const props = defineProps<{ lodging: FamilyLodging }>()

const titleId = useId()
const name = computed(() => lodgingName(props.lodging))
const details = computed(() => {
  const { lodging } = props
  const kinds = bedKindsLabel(lodging)
  return [
    { label: 'Dove', value: enumLabel('lodgingLocation', lodging.location) },
    { label: 'Letti', value: kinds ? `${bedsLabel(lodging.beds)} (${kinds})` : bedsLabel(lodging.beds) },
    { label: 'Accessibile', value: lodging.accessible ? 'Sì, senza barriere architettoniche' : 'No' },
    ...(lodging.features.length ? [{ label: 'Dotazioni', value: featureLabels(lodging.features) }] : []),
    ...(lodging.description ? [{ label: 'Da sapere', value: lodging.description }] : []),
  ]
})

const viewerOpen = ref(false)
const viewerIndex = ref(0)
function view(index: number) {
  viewerIndex.value = index
  viewerOpen.value = true
}
</script>

<template>
  <section :aria-labelledby="titleId" class="mt-5 border-t border-default pt-5">
    <h4 :id="titleId" class="flex items-center gap-2 font-bold text-highlighted">
      <UIcon name="i-lucide-bed-double" class="size-5 shrink-0 text-muted" aria-hidden="true" />
      Il tuo alloggio: {{ lodging.name }}
    </h4>
    <IcDataList :items="details" :columns="2" class="mt-4" />
    <ul v-if="lodging.photos.length" class="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Foto dell’alloggio">
      <li v-for="(photo, index) in lodging.photos" :key="photo.id">
        <button
          type="button"
          class="block w-full overflow-hidden rounded-lg border border-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          @click="view(index)"
        >
          <img
            :src="`/api/files/${photo.fileId}`"
            :alt="photoAlt(photo, index, name)"
            loading="lazy"
            class="aspect-square w-full object-cover"
          />
        </button>
      </li>
    </ul>
    <LodgingsPhotoViewer v-model:open="viewerOpen" v-model:index="viewerIndex" :photos="lodging.photos" :name="name" />
  </section>
</template>
