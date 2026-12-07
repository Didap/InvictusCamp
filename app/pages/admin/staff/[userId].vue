<script setup lang="ts">
import { teamOfSlug } from '#shared/utils/routes'

// The page of a person of staff or v-team (docs/spec.md 3.4): whole for who works on the team, the view of the
// training area for Formazione (docs/spec.md 3.18, §8).
definePageMeta({ path: '/admin/:team(staff|v-team)/:userId', key: route => String(route.params.userId) })
const route = useRoute()
const { worksOn } = useAdminAreas()
const team = computed(() => teamOfSlug(route.params.team))
</script>

<template>
  <StaffPersonPage v-if="worksOn(team)" />
  <StaffTrainingPerson v-else :team="team" :user-id="String(route.params.userId)" />
</template>
