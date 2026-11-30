<script setup lang="ts">
import type { ButtonProps, DropdownMenuItem } from '@nuxt/ui'
import type { DocumentDetail, RemindResult } from '#shared/types/documents'
import { enumLabel, enumMeta } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { formatDateTime, formatDay } from '#shared/utils/format'
import { ASK_META, askOf } from '#shared/utils/resources'

// One resource, a PDF or a link: who sees it in «Risorse», who must sign or read it and where each person is
// (reminders, cancellations, signed copies), who opened it and when, its details and a preview. "Assegna" is the
// primary action; archive and edit sit in the menu. A family's release or a staff sheet (`generated`) is a document
// of the gestionale: no visibility, assign, edit, replace or restore.
const route = useRoute()
const api = useApi()
const confirm = useConfirm()
const documentId = computed(() => String(route.params.id))
const {
  data: doc,
  error,
  refresh,
} = await useApiFetch<DocumentDetail>(() => `/api/admin/documents/${documentId.value}`)

const assignOpen = ref(false)
const editOpen = ref(false)
const replaceOpen = ref(false)
const search = ref('')
const statusFilter = ref('all')

const ask = computed(() => (doc.value ? askOf(doc.value) : 'read'))
const verb = computed(() => (doc.value?.requiresSignature ? 'firmare' : 'leggere'))
const pendingCount = computed(() => doc.value?.requests.filter(r => r.status === 'pending').length ?? 0)
const copiesOpen = ref(false)
const signedCopies = computed(() => doc.value?.requests.filter(r => r.hasSignedCopy) ?? [])
const copyUrl = (requestId: string, download = false) =>
  `/api/signatures/${requestId}/copy${download ? '?download' : ''}`
const rows = computed(() => {
  const q = search.value.trim().toLowerCase()
  return (doc.value?.requests ?? []).filter(
    r =>
      (statusFilter.value === 'all' || r.status === statusFilter.value) &&
      (!q ||
        r.person.name.toLowerCase().includes(q) ||
        r.person.email.includes(q) ||
        r.person.familyName?.toLowerCase().includes(q)),
  )
})
const statusItems = computed(() => [
  { label: 'Tutti gli stati', value: 'all' },
  { label: doc.value?.requiresSignature ? 'Da firmare' : 'Da leggere', value: 'pending' },
  { label: doc.value?.requiresSignature ? 'Firmati' : 'Letti', value: 'signed' },
  { label: 'Annullati', value: 'cancelled' },
])

const details = computed(() => {
  const d = doc.value
  if (!d) return []
  return [
    { label: 'Categoria', value: enumLabel('documentCategory', d.category) },
    { label: 'Cosa chiede', value: ASKS[ask.value] },
    { label: 'Sessione', value: d.session?.title ?? 'Nessuna: vale per tutto il camp' },
    {
      label: d.generated ? 'Preparato' : 'Aggiunta',
      value: `${formatDateTime(d.createdAt)}${d.createdBy ? `, da ${d.createdBy}` : ''}`,
    },
    { label: 'Descrizione', value: d.description },
  ]
})

const ASKS = {
  sign: 'La firma, con un codice inviato via email',
  read: 'La conferma di lettura',
  consult: 'Niente: resta da consultare',
}

async function reload() {
  await Promise.all([
    refresh(),
    refreshNuxtData('admin-documents'),
    refreshNuxtData(`document-views-${documentId.value}`),
  ])
}

async function remindAll() {
  const count = pendingCount.value
  if (!count || !doc.value) return
  const ok = await confirm({
    title: 'Sollecitare tutti?',
    description: `${count === 1 ? 'Partirà 1 email' : `Partiranno ${count} email`}: un promemoria a chi deve ancora ${verb.value} «${doc.value.title}».`,
    confirmLabel: count === 1 ? 'Invia 1 email' : `Invia ${count} email`,
  })
  if (!ok) return
  try {
    const result = await api<RemindResult>(`/api/admin/documents/${documentId.value}/remind`, { method: 'POST' })
    notifySuccess(
      'Promemoria inviati',
      result.emails === 1 ? 'È partita 1 email.' : `Sono partite ${result.emails} email.`,
    )
    await reload()
  } catch (error) {
    notifyError(error)
  }
}

async function setArchived(archived: boolean) {
  if (archived) {
    const count = pendingCount.value
    const generated = Boolean(doc.value?.generated)
    const cancelled = count
      ? `${count === 1 ? 'La richiesta ancora aperta viene annullata' : `Le ${count} richieste ancora aperte vengono annullate`}, senza inviare email. `
      : ''
    const ok = await confirm({
      title: generated ? 'Archiviare il documento?' : 'Archiviare la risorsa?',
      description: generated
        ? `${cancelled}Non sarà più in vigore, anche se è già firmato, e non si potrà ripristinare: al prossimo salvataggio dei dati il gestionale ne prepara uno nuovo da firmare.`
        : `${doc.value?.visibility ? 'Staff e v-team non la troveranno più nelle loro risorse. ' : ''}${cancelled || 'Non comparirà più tra le risorse da assegnare. '}Firme e visualizzazioni restano qui.`,
      confirmLabel: 'Archivia',
      danger: generated || count > 0,
    })
    if (!ok) return
  }
  try {
    const result = await api<{ cancelled: number }>(`/api/admin/documents/${documentId.value}/archive`, {
      method: 'POST',
      body: { archived },
    })
    notifySuccess(
      archived ? (doc.value?.generated ? 'Documento archiviato' : 'Risorsa archiviata') : 'Risorsa ripristinata',
      result.cancelled
        ? `${result.cancelled === 1 ? 'Annullata 1 richiesta' : `Annullate ${result.cancelled} richieste`}.`
        : !archived && doc.value?.visibility
          ? `La ritrovano subito nelle loro risorse: ${enumLabel('resourceVisibility', doc.value.visibility).toLowerCase()}.`
          : undefined,
    )
    await reload()
  } catch (error) {
    notifyError(error)
  }
}

async function onReplaced() {
  replaceOpen.value = false
  await reload()
}

/** The banner of an archived document: one the gestionale prepared is never restored, a new one comes instead. */
const archivedNote = computed((): { description: string; actions: ButtonProps[] } | null => {
  const d = doc.value
  if (!d?.archivedAt) return null
  const since = `Dal ${formatDay(todayIso(new Date(d.archivedAt)), 'long')}.`
  if (d.generated) {
    return {
      description: `${since} Non è più in vigore e non si può ripristinare: il gestionale ne prepara uno nuovo quando i dati sono completi.`,
      actions: [],
    }
  }
  return {
    description: `${since} Nessuno la trova più nelle sue risorse, e non si può assegnare né firmare: ripristinala per usarla di nuovo.`,
    actions: [{ label: 'Ripristina', color: 'neutral', variant: 'outline', onClick: () => setArchived(false) }],
  }
})

const menuItems = computed<DropdownMenuItem[][]>(() => {
  const d = doc.value
  if (!d) return []
  const manual = !d.generated
  return [
    [
      ...(manual
        ? [{ label: 'Modifica i dettagli', icon: 'i-lucide-pencil', onSelect: () => (editOpen.value = true) }]
        : []),
      ...(manual && d.file && !d.locked
        ? [{ label: 'Sostituisci il file', icon: 'i-lucide-file-up', onSelect: () => (replaceOpen.value = true) }]
        : []),
      d.file
        ? {
            label: 'Scarica il PDF originale',
            icon: 'i-lucide-download',
            href: `/api/files/${d.file.id}?download`,
            external: true,
          }
        : {
            label: 'Apri il link',
            icon: 'i-lucide-external-link',
            href: d.url!,
            target: '_blank',
            external: true,
          },
    ],
    ...(!d.archivedAt
      ? [[{ label: 'Archivia', icon: 'i-lucide-archive', onSelect: () => setArchived(true) }]]
      : manual
        ? [[{ label: 'Ripristina', icon: 'i-lucide-archive-restore', onSelect: () => setArchived(false) }]]
        : []),
  ]
})
</script>

<template>
  <IcPage :title="doc?.title ?? 'Risorsa'" back="/admin/risorse" width="wide">
    <template v-if="doc" #actions>
      <UDropdownMenu :items="menuItems" :content="{ align: 'end' }">
        <UButton
          icon="i-lucide-ellipsis"
          color="neutral"
          variant="ghost"
          label="Altro"
          :ui="{ label: 'max-sm:sr-only' }"
        />
      </UDropdownMenu>
      <UButton
        v-if="!doc.generated"
        icon="i-lucide-user-plus"
        label="Assegna"
        :disabled="!!doc.archivedAt"
        :ui="{ label: 'max-sm:sr-only' }"
        @click="assignOpen = true"
      />
    </template>

    <UEmpty
      v-if="error || !doc"
      icon="i-lucide-file-x"
      title="Risorsa non trovata"
      description="Forse il link è sbagliato. Le trovi tutte nella pagina Risorse."
      :actions="[{ label: 'Vai alle risorse', to: '/admin/risorse', icon: 'i-lucide-library' }]"
    />

    <template v-else>
      <UAlert
        v-if="archivedNote"
        color="neutral"
        variant="subtle"
        icon="i-lucide-archive"
        :title="doc.generated ? 'Documento archiviato' : 'Risorsa archiviata'"
        :description="archivedNote.description"
        :actions="archivedNote.actions"
        class="mb-8"
      />

      <div class="mb-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
        <span class="inline-flex items-center gap-1.5">
          <UIcon :name="enumMeta('documentFormat', doc.format).icon" class="size-4" aria-hidden="true" />
          {{ enumLabel('documentFormat', doc.format) }}
        </span>
        <span class="inline-flex items-center gap-1.5">
          <UIcon :name="ASK_META[ask].icon" class="size-4" aria-hidden="true" />
          {{ ASK_META[ask].label }}
        </span>
        <span v-if="doc.visibility" class="inline-flex items-center gap-1.5">
          <UIcon :name="enumMeta('resourceVisibility', doc.visibility).icon" class="size-4" aria-hidden="true" />
          {{ enumLabel('resourceVisibility', doc.visibility) }}
        </span>
        <span>{{ enumLabel('documentCategory', doc.category) }}</span>
        <span v-if="doc.session">{{ doc.session.title }}</span>
        <span v-if="doc.generated" class="inline-flex items-center gap-1.5">
          <UIcon name="i-lucide-file-cog" class="size-4" aria-hidden="true" />
          Preparato e aggiornato dal gestionale
        </span>
      </div>

      <DocumentsVisibilityPanel v-if="!doc.generated" :document="doc" @changed="reload" />

      <IcSection
        v-if="ask !== 'consult'"
        :title="doc.requiresSignature ? 'Firme' : 'Letture'"
        :description="
          doc.requiresSignature
            ? 'Chi deve firmare e a che punto è. Ogni firma è confermata da un codice inviato via email.'
            : 'Chi deve leggere e chi ha confermato la lettura.'
        "
      >
        <template v-if="pendingCount || signedCopies.length" #actions>
          <UButton
            v-if="signedCopies.length"
            icon="i-lucide-file-check"
            color="neutral"
            variant="outline"
            :label="`Copie firmate (${signedCopies.length})`"
            @click="copiesOpen = true"
          />
          <UButton
            v-if="pendingCount"
            icon="i-lucide-bell-ring"
            color="neutral"
            variant="outline"
            :label="`Sollecita tutti (${pendingCount})`"
            @click="remindAll"
          />
        </template>

        <UEmpty
          v-if="!doc.requests.length"
          icon="i-lucide-user-plus"
          :title="`Ancora nessuno deve ${doc.requiresSignature ? 'firmarla' : 'leggerla'}`"
          description="Assegnala a persone scelte, a tutte le famiglie, allo staff o a una sessione: ognuno riceve un’email con il link."
          :actions="
            doc.archivedAt || doc.generated
              ? []
              : [
                  {
                    label: 'Assegna',
                    icon: 'i-lucide-user-plus',
                    color: 'neutral',
                    variant: 'outline',
                    onClick: () => (assignOpen = true),
                  },
                ]
          "
        />

        <template v-else>
          <DocumentsSignatureProgress
            :signed="doc.progress.signed"
            :assigned="doc.progress.assigned"
            :requires-signature="doc.requiresSignature"
            class="mb-6 max-w-sm"
          />
          <div v-if="doc.requests.length > 5" class="mb-4 flex flex-col gap-3 sm:flex-row">
            <UInput
              v-model="search"
              icon="i-lucide-search"
              placeholder="Cerca per nome, famiglia o email"
              aria-label="Cerca una persona"
              class="w-full sm:w-72"
            />
            <USelect v-model="statusFilter" :items="statusItems" aria-label="Stato" class="w-full sm:w-48" />
          </div>
          <p v-if="!rows.length" class="text-muted">Nessuna richiesta corrisponde alla ricerca.</p>
          <DocumentsSignatureRequestList v-else :rows="rows" show="person" @changed="reload" />
        </template>
      </IcSection>

      <DocumentsViewLog :document-id="doc.id" :requires-signature="doc.requiresSignature" />

      <IcSection title="Dettagli">
        <IcDataList :items="details" :columns="2" />
        <dl class="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
          <template v-if="doc.file">
            <div class="min-w-0">
              <dt class="text-sm font-semibold text-muted">File</dt>
              <dd class="mt-1"><IcFileLink :file="doc.file" /></dd>
            </div>
            <div class="min-w-0">
              <dt class="text-sm font-semibold text-muted">Impronta SHA-256 del file</dt>
              <dd class="mt-0.5 font-mono text-sm break-all">{{ doc.file.sha256 }}</dd>
            </div>
          </template>
          <div v-else class="min-w-0 sm:col-span-2">
            <dt class="text-sm font-semibold text-muted">Indirizzo del link</dt>
            <dd class="mt-0.5">
              <a
                :href="doc.url!"
                target="_blank"
                rel="noopener noreferrer"
                class="font-semibold break-all text-primary hover:underline"
                >{{ doc.url }}</a
              >
            </dd>
          </div>
        </dl>
      </IcSection>

      <IcSection v-if="doc.file" title="Anteprima">
        <IcPdfViewer :src="`/api/files/${doc.file.id}`" :title="doc.title" />
      </IcSection>

      <UModal
        v-model:open="copiesOpen"
        title="Copie firmate"
        description="Ogni copia è il documento originale con in fondo la pagina che certifica la firma."
      >
        <template #body>
          <ul class="divide-y divide-default">
            <li v-for="row in signedCopies" :key="row.id" class="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <div class="min-w-0 flex-1">
                <p class="font-semibold break-words text-highlighted">{{ row.person.familyName ?? row.person.name }}</p>
                <p class="text-sm text-muted">
                  <template v-if="row.person.familyName">{{ row.person.name }}, </template>firmato il
                  {{ formatDateTime(row.signedAt) }}
                </p>
              </div>
              <UButton
                :href="copyUrl(row.id)"
                external
                target="_blank"
                icon="i-lucide-external-link"
                color="neutral"
                variant="ghost"
                class="pointer-coarse:size-11 pointer-coarse:justify-center"
                :aria-label="`Apri la copia firmata da ${row.person.name}`"
              />
              <UButton
                :href="copyUrl(row.id, true)"
                external
                icon="i-lucide-download"
                color="neutral"
                variant="outline"
                class="pointer-coarse:size-11 pointer-coarse:justify-center"
                :aria-label="`Scarica la copia firmata da ${row.person.name}`"
              />
            </li>
          </ul>
        </template>
      </UModal>
      <template v-if="!doc.generated">
        <DocumentsAssignModal v-model:open="assignOpen" :document-id="doc.id" @assigned="reload" />
        <DocumentsDocumentFormModal v-model:open="editOpen" :document="doc" @saved="reload" />
        <UModal
          v-model:open="replaceOpen"
          title="Sostituisci il file"
          description="Nessuno lo ha ancora firmato: puoi caricare una versione corretta. I codici già inviati smettono di valere."
        >
          <template #body>
            <IcFileUpload
              :endpoint="`/api/admin/documents/${doc.id}/file`"
              accept="application/pdf"
              description="Solo PDF, fino a 15 MB"
              button-label="Sostituisci il file"
              @uploaded="onReplaced"
            />
          </template>
        </UModal>
      </template>
    </template>
  </IcPage>
</template>
