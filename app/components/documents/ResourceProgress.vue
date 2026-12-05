<script setup lang="ts">
import type { SignatureProgress, ViewSummary } from '#shared/types/documents'
import type { StaffResourceMode } from '#shared/utils/constants'
import { askOf } from '#shared/utils/resources'

// The one measure of a resource, in its list and at the top of its page: signatures for one to sign, readings for
// one to read, openings for one only to consult.
defineProps<{
  resource: {
    requiresSignature: boolean
    staffResource: StaffResourceMode | null
    progress: SignatureProgress
    views: ViewSummary
  }
}>()
</script>

<template>
  <DocumentsViewProgress v-if="askOf(resource) === 'consult'" :views="resource.views" />
  <DocumentsSignatureProgress
    v-else
    :signed="resource.progress.signed"
    :assigned="resource.progress.assigned"
    :requires-signature="resource.requiresSignature"
  />
</template>
