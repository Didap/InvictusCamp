<script setup lang="ts">
import { teamOfSlug } from '#shared/utils/routes'

// The list of a team (/admin/staff, /admin/v-team; docs/spec.md 3.4): whole for who works on the team, the view of
// the training area for Formazione (docs/spec.md 3.18, §8), which asks nothing it would be refused.
definePageMeta({ path: '/admin/:team(staff|v-team)' })
const route = useRoute()
const { worksOn } = useAdminAreas()
const team = computed(() => teamOfSlug(route.params.team))
</script>

<template>
  <StaffListPage v-if="worksOn(team)" />
  <StaffTrainingList v-else :team="team" />
</template>
