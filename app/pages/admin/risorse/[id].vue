<script setup lang="ts">
import type { ButtonProps, DropdownMenuItem } from '@nuxt/ui'
import type { DocumentDetail, RemindResult, ResourceViews } from '#shared/types/documents'
import { enumLabel } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { formatDateTime, formatDay } from '#shared/utils/format'
import { VISIBILITY_TEXT, askOf } from '#shared/utils/resources'
import { teamPath } from '#shared/utils/routes'

// One resource, a PDF or a link. At the top who sees it, what it asks and the one measure of where it is; then who
// must sign or read it and where each person is (reminders, cancellations, signed copies), who opened it and when,
// its details and a preview. "Assegna" is the primary action; archive and edit sit in the menu, who sees it behind
// «Cambia». A family's release or a staff sheet (`generated`) is a document of the gestionale: no visibility, assign,
// edit, replace or restore, and its page goes back to «Liberatorie e schede personali».
const route = useRoute()
const api = useApi()
const confirm = useConfirm()
const documentId = computed(() => String(route.params.id))
const {
  data: doc,
  error,
  refresh,
} = await useApiFetch<DocumentDetail>(() => `/api/admin/documents/${documentId.value}`)
// Who opened it: the measure of a resource to consult, and the log further down. One request for both.
const {
  data: views,
  error: viewsError,
  refresh: refreshViews,
} = useApiFetch<ResourceViews>(() => `/api/admin/documents/${documentId.value}/views`, {
  key: computed(() => `document-views-${documentId.value}`),
  lazy: true,
})

const assignOpen = ref(false)
const visibilityOpen = ref(false)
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
  { label: doc.value?.requiresSignature ? 'Firmate' : 'Lette', value: 'signed' },
  { label: 'Annullate', value: 'cancelled' },
])

const details = computed(() => {
  const d = doc.value
  if (!d) return []
  return [
    { label: 'Categoria', value: enumLabel('documentCategory', d.category) },
    { label: 'Sessione', value: d.session?.title ?? 'Nessuna: vale per tutto il camp' },
    {
      label: d.generated ? 'Preparato' : 'Aggiunta',
      value: `${formatDateTime(d.createdAt)}${d.createdBy ? `, da ${d.createdBy}` : d.generated ? ', dal gestionale' : ''}`,
    },
    ...(d.description ? [{ label: 'Descrizione', value: d.description }] : []),
  ]
})

const ASKS = {
  sign: 'La firma, con un codice inviato via email',
  read: 'La conferma di lettura',
  consult: 'Niente: resta da consultare',
}
/** Who sees it and what they do with it: «Solo famiglie, da consultare». */
const seenBy = computed(() => {
  const d = doc.value
  if (!d?.visibility) return 'Solo chi la riceve con «Assegna»'
  const mode = d.staffResource ? `, ${enumLabel('staffResourceMode', d.staffResource).toLocaleLowerCase('it')}` : ''
  return `${enumLabel('resourceVisibility', d.visibility)}${mode}`
})
/** Whose document the gestionale prepared: the family or the person of its request, with their page. */
const holder = computed(() => {
  const d = doc.value
  const person = d?.generated && d.requests[0]?.person
  if (!person) return null
  const to = d.familyId ? `/admin/famiglie/${d.familyId}` : person.team ? teamPath(person.team, person.id) : null
  return { name: person.familyName ?? person.name, to }
})
/** A document of one person: its request's status says more than a bar «0 su 1». */
const onlyRequest = computed(() =>
  doc.value?.generated && doc.value.requests.length === 1 ? doc.value.requests[0] : null,
)
/** The list it is in: the resources or «Liberatorie e schede personali», their archive when it is archived. */
const back = computed(() => {
  const d = doc.value
  const query = new URLSearchParams()
  if (d?.owner === 'staff') query.set('tipo', 'schede')
  if (d?.archivedAt) query.set('vista', 'archiviati')
  return `/admin/risorse${d?.owner ? '/personali' : ''}${query.toString() ? `?${query}` : ''}`
})

async function reload() {
  await Promise.all([refresh(), refreshNuxtData('admin-documents'), refreshViews()])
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
        : `${doc.value?.visibility ? `${VISIBILITY_TEXT[doc.value.visibility].archiving} ` : ''}${cancelled || 'Non comparirà più tra le risorse da assegnare. '}Firme e visualizzazioni restano qui.`,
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
          ? VISIBILITY_TEXT[doc.value.visibility].restored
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
    actions: doc.value?.owned
      ? [{ label: 'Ripristina', color: 'neutral', variant: 'outline', onClick: () => setArchived(false) }]
      : [],
  }
})

const menuItems = computed<DropdownMenuItem[][]>(() => {
  const d = doc.value
  if (!d) return []
  // Only its area changes it; an area with only its people in it reads and reminds (docs/spec.md 3.18, R4).
  const manual = !d.generated && d.owned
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
    ...(d.owned && !d.archivedAt
      ? [[{ label: 'Archivia', icon: 'i-lucide-archive', onSelect: () => setArchived(true) }]]
      : manual && d.archivedAt
        ? [[{ label: 'Ripristina', icon: 'i-lucide-archive-restore', onSelect: () => setArchived(false) }]]
        : []),
  ]
})
</script>

<template>
  <IcPage :title="doc?.title ?? 'Risorsa'" :back="back" width="wide">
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
        v-if="!doc.generated && doc.owned"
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
      <!-- On a phone the bar cuts the title: here it is whole. The heading is the bar's. -->
      <p class="mb-6 text-lg font-bold break-words text-highlighted sm:hidden" aria-hidden="true">{{ doc.title }}</p>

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

      <dl class="mb-8 grid gap-6 sm:grid-cols-3">
        <!-- Of a document of the gestionale with no request yet, the title says whose it is. -->
        <div v-if="holder" class="min-w-0">
          <dt class="text-sm font-semibold text-muted">Intestata a</dt>
          <dd class="mt-1">
            <ULink v-if="holder.to" :to="holder.to" class="font-semibold break-words text-primary hover:underline">
              {{ holder.name }}
            </ULink>
            <span v-else class="break-words">{{ holder.name }}</span>
          </dd>
        </div>
        <div v-else-if="!doc.generated" class="min-w-0">
          <dt class="text-sm font-semibold text-muted">Chi la vede</dt>
          <dd class="mt-1">
            {{ seenBy }}
            <UButton
              v-if="!doc.archivedAt && doc.owned"
              variant="link"
              icon="i-lucide-pencil"
              label="Cambia"
              aria-label="Cambia chi vede la risorsa"
              class="block px-0 pointer-coarse:min-h-11"
              @click="visibilityOpen = true"
            />
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-sm font-semibold text-muted">Cosa chiede</dt>
          <dd class="mt-1">{{ ASKS[ask] }}</dd>
        </div>
        <div class="min-w-0">
          <dt class="text-sm font-semibold text-muted">Avanzamento</dt>
          <dd class="mt-1.5 max-w-sm">
            <DocumentsSignatureStatusBadge
              v-if="onlyRequest"
              :status="onlyRequest.status"
              :requires-signature="doc.requiresSignature"
              resource
            />
            <template v-else-if="ask === 'consult'">
              <DocumentsViewProgress v-if="views" :views="views" />
              <USkeleton v-else-if="!viewsError" class="h-9 w-40" />
              <span v-else class="text-sm text-muted">Non disponibile, per ora</span>
            </template>
            <DocumentsSignatureProgress
              v-else
              :signed="doc.progress.signed"
              :assigned="doc.progress.assigned"
              :requires-signature="doc.requiresSignature"
            />
          </dd>
        </div>
      </dl>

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
          :description="`Assegnala a persone scelte, a tutte le famiglie${doc.visibility === 'family' ? ' o a quelle di una sessione' : ', allo staff o a una sessione'}: ognuno riceve un’email con il link.`"
          :actions="
            doc.archivedAt || doc.generated || !doc.owned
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

      <DocumentsViewLog :document="doc" :views="views" :error="viewsError" @retry="refreshViews" />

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

      <IcScreen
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
                  <template v-if="row.person.familyName">{{ row.person.name }}, </template>firmata il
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
      </IcScreen>
      <!-- Only who owns it changes it: the others never open these screens (docs/spec.md 3.18). -->
      <template v-if="!doc.generated && doc.owned">
        <DocumentsVisibilityScreen v-model:open="visibilityOpen" :document="doc" @changed="reload" />
        <DocumentsAssignScreen v-model:open="assignOpen" :document-id="doc.id" @assigned="reload" />
        <DocumentsDocumentFormScreen v-model:open="editOpen" :document="doc" @saved="reload" />
        <IcScreen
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
        </IcScreen>
      </template>
    </template>
  </IcPage>
</template>
