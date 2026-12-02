<script setup lang="ts">
import { enumLabel, RELEASE_KINDS } from '#shared/utils/constants'

// The releases every person signs before taking part (docs/spec.md 3.8): the two texts of the Fondazione, for who
// signs their own and for the parent or guardian of a minor or of a person under guardianship. One editor each
// (FamiliesReleaseEditor), both kept mounted so a text not saved stays when the tab changes.
const tabs = RELEASE_KINDS.map(kind => ({ label: enumLabel('releaseKind', kind), value: kind, slot: kind }))
const tab = ref<string>(RELEASE_KINDS[0])
</script>

<template>
  <IcPage
    title="Liberatoria"
    description="I testi che si firmano per ogni persona prima di partecipare al camp."
    back="/admin/famiglie"
  >
    <UTabs v-model="tab" :items="tabs" :unmount-on-hide="false" variant="link" class="w-full">
      <template v-for="kind in RELEASE_KINDS" :key="kind" #[kind]>
        <div class="pt-6">
          <FamiliesReleaseEditor :kind="kind" />
        </div>
      </template>
    </UTabs>
  </IcPage>
</template>
