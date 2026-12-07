<script setup lang="ts">
import type { DocumentListItem } from '#shared/types/documents'
import { enumLabel, enumMeta } from '#shared/utils/constants'
import { ASK_META, askOf } from '#shared/utils/resources'

// CONTRACT (docs/BUILD.md): owned by A4 Risorse. Admin session page, tab "Risorse": the resources of
// the session (its own, and those asked to its families or staff) with the progress of this session's
// requests; upload one for the session, assign to its families or its staff. Props are final.
const props = defineProps<{ sessionId: string }>()

const { data, status, error, refresh } = useApiFetch<DocumentListItem[]>('/api/admin/documents', {
  query: computed(() => ({ sessionId: props.sessionId })),
  lazy: true,
})
const rows = computed(() => data.value ?? [])
const uploadOpen = ref(false)
const assignOpen = ref(false)
const assignDocumentId = ref<string>()

function assign(documentId?: string) {
  assignDocumentId.value = documentId
  assignOpen.value = true
}

async function onCreated(id: string) {
  await refresh()
  assign(id)
}

async function onAssigned() {
  await Promise.all([refresh(), refreshNuxtData('admin-documents')])
}
</script>

<template>
  <div>
    <div class="mb-5 flex flex-wrap items-start justify-between gap-3">
      <p class="max-w-prose text-sm text-muted">
        Le risorse della sessione e quelle chieste alle sue famiglie o al suo staff. L’avanzamento conta le richieste di
        questa sessione.
      </p>
      <!-- Two different things, with a different weight: assigning one already there, or adding a new one. -->
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-user-plus"
          label="Assegna una risorsa"
          @click="assign()"
        />
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-lucide-plus"
          label="Aggiungi una nuova risorsa"
          @click="uploadOpen = true"
        />
      </div>
    </div>

    <div v-if="status === 'pending' && !data" class="space-y-2" aria-busy="true" aria-label="Caricamento delle risorse">
      <USkeleton v-for="i in 2" :key="i" class="h-16 w-full" />
    </div>
    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      icon="i-lucide-circle-alert"
      title="Non riesco a caricare le risorse della sessione"
      :description="apiErrorMessage(error)"
      :actions="[{ label: 'Riprova', color: 'error', variant: 'outline', onClick: () => refresh() }]"
    />
    <UEmpty
      v-else-if="!rows.length"
      icon="i-lucide-library"
      title="Nessuna risorsa per questa sessione"
      description="Aggiungi il contratto dello staff o il regolamento, poi chiedine la firma alle famiglie o allo staff della sessione."
    />
    <ul v-else class="divide-y divide-default rounded-lg border border-default bg-elevated">
      <li
        v-for="doc in rows"
        :key="doc.id"
        class="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-center sm:gap-6"
      >
        <div class="min-w-0">
          <div class="flex items-start gap-2">
            <UIcon
              :name="enumMeta('documentFormat', doc.format).icon"
              :aria-label="enumLabel('documentFormat', doc.format)"
              class="mt-1 size-4 shrink-0 text-muted"
            />
            <ULink :to="`/admin/risorse/${doc.id}`" class="font-semibold break-words text-primary hover:underline">
              {{ doc.title }}
            </ULink>
          </div>
          <p class="mt-0.5 text-sm text-muted">
            {{ enumLabel('documentCategory', doc.category) }} · {{ ASK_META[askOf(doc)].label }} ·
            {{ doc.session?.id === sessionId ? 'Della sessione' : 'Per tutto il camp' }}
            <template v-if="doc.archivedAt"> · Archiviata</template>
          </p>
        </div>
        <!-- One to consult has nothing to confirm: «Da consultare» above says it. -->
        <DocumentsSignatureProgress
          v-if="askOf(doc) !== 'consult'"
          :signed="doc.progress.signed"
          :assigned="doc.progress.assigned"
          :requires-signature="doc.requiresSignature"
        />
        <!-- Only who owns it assigns it; a resource with only their people in it they read (docs/spec.md 3.18). -->
        <UButton
          v-if="!doc.archivedAt && doc.owned"
          color="neutral"
          variant="outline"
          icon="i-lucide-user-plus"
          label="Assegna"
          class="justify-self-start sm:col-start-3"
          :aria-label="`Assegna «${doc.title}» alla sessione`"
          @click="assign(doc.id)"
        />
      </li>
    </ul>

    <DocumentsDocumentFormScreen v-model:open="uploadOpen" :session-id="sessionId" @saved="onCreated" />
    <DocumentsAssignScreen
      v-model:open="assignOpen"
      :document-id="assignDocumentId"
      :session-id="sessionId"
      @assigned="onAssigned"
    />
  </div>
</template>
