<script setup lang="ts">
import { z } from 'zod'
import { IcPage } from '#components'
import { zReadConsent, zSignedName } from '#shared/schemas/documents'
import type { MySignatureItem, SignatureCodeState, SignaturePage } from '#shared/types/documents'
import { LOCALE, RELEASE_APPROVALS, TIME_ZONE, enumLabel, type ReleaseApproval } from '#shared/utils/constants'
import { todayIso } from '#shared/utils/dates'
import { formatDateTime, formatDay } from '#shared/utils/format'
import { answerLabel } from '#shared/utils/resources'
import { isSignatureLink } from '#shared/utils/routes'

// Signing a document (docs/spec.md 3.6), only for the person it is assigned to: read it, tick the
// consent, type the full name, ask for the code (6 digits by email, 10 minutes, 5 attempts, a new one
// after 60 seconds), enter it and sign. A document to read, or a link, is confirmed with the tick alone.
// Who signs their release without an account (docs/spec.md 3.8) opens it by the link of their email, `?t=`: a page of
// its own, without the dashboard, that loads and signs with the token.
definePageMeta({
  middleware: to => {
    if (isSignatureLink(to.path, to.query)) to.meta.layout = 'link'
  },
})

const route = useRoute()
const api = useApi()
const { user } = useUserSession()
const requestId = computed(() => String(route.params.id))
const byLink = isSignatureLink(route.path, route.query)
/** The token of the link, when the page was opened by it. */
const token = byLink ? String(route.query.t) : ''

/** An address of the API of this request, with the token of the link when the page was opened by it. */
function requestUrl(path = '', download = false): string {
  const query = new URLSearchParams()
  if (token) query.set('t', token)
  if (download) query.set('download', '')
  const search = query.toString()
  return `/api/signatures/${requestId.value}${path}${search ? `?${search}` : ''}`
}

const { data: page, error, refresh } = await useApiFetch<SignaturePage>(() => requestUrl())

/** Where the documents of who is signed in are; by the link there is nowhere to go back to. */
const DOCUMENTS = { admin: '/admin/risorse', family: '/famiglia/documenti', staff: '/staff/documenti' } as const
const back = computed(() => (byLink ? undefined : DOCUMENTS[user.value?.role ?? 'family']))
const doc = computed(() => page.value?.document)
const fileUrl = computed(() =>
  doc.value?.file ? (byLink ? requestUrl('/file') : `/api/files/${doc.value.file.id}`) : '',
)
const isLink = computed(() => doc.value?.format === 'link')
/** What it is, in the sentences of the page. */
const noun = computed(() => (isLink.value ? 'il link' : 'il documento'))
const copyUrl = computed(() => requestUrl('/copy'))
const copyDownloadUrl = computed(() => requestUrl('/copy', true))
const title = computed(() => doc.value?.title ?? (byLink ? 'La tua liberatoria' : 'Documento'))
// Opened by the link there is no dashboard around the page, so no IcPage, which sets the title of the tab.
if (byLink) useHead({ title: () => `${title.value} · Invictus Camp` })

const form = reactive({
  consent: false,
  name: '',
  code: [] as (number | undefined)[],
  approvals: [] as ReleaseApproval[],
})
/** A release: each signature of the Fondazione's form is a box, all of them to tick in place of the consent. */
const approvalItems = RELEASE_APPROVALS.map(approval => ({ label: approval.label, value: approval.id }))
const codeState = ref<SignatureCodeState | null>(null)
watch(
  () => page.value?.code,
  value => {
    codeState.value = value ?? null
  },
  { immediate: true },
)
const codeError = ref('')
const sending = ref(false)
const working = ref(false)
/** Just confirmed: the document was read above, so the outcome does not load it again (it would count as opened). */
const justRead = ref(false)
const outcome = useTemplateRef<HTMLElement>('outcome')

/** After signing, the panel is still scrolled down at the form: bring the outcome into view and focus. */
async function showOutcome() {
  await nextTick()
  outcome.value?.scrollIntoView({ block: 'start' })
  outcome.value?.focus({ preventScroll: true })
}

const now = ref(Date.now())
useIntervalFn(() => {
  now.value = Date.now()
}, 1000)
const resendIn = computed(() =>
  codeState.value ? Math.max(0, Math.ceil((Date.parse(codeState.value.resendAt) - now.value) / 1000)) : 0,
)
const codeExpired = computed(() => !!codeState.value && Date.parse(codeState.value.expiresAt) <= now.value)
const codeString = computed(() => form.code.map(digit => (digit === undefined ? '' : String(digit))).join(''))
const expiresAtTime = computed(() =>
  codeState.value
    ? new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE }).format(
        new Date(codeState.value.expiresAt),
      )
    : '',
)

const detailsSchema = computed(() =>
  page.value?.release
    ? z.object({
        approvals: z
          .array(z.string())
          .length(RELEASE_APPROVALS.length, { error: 'Spunta tutte le caselle per firmare' }),
        name: zSignedName,
      })
    : z.object({ consent: zReadConsent, name: zSignedName }),
)
const zCode = z
  .array(z.number().optional())
  .refine(digits => digits.filter(digit => digit !== undefined).length === 6, {
    error: 'Inserisci le 6 cifre del codice',
  })
const readSchema = z.object({ consent: zReadConsent })
const schema = computed(() => (codeState.value ? detailsSchema.value.extend({ code: zCode }) : detailsSchema.value))

const overdue = computed(() => !!page.value?.dueDate && page.value.dueDate < todayIso())

// After signing: what is still waiting, from the list of the Documenti pages (same key, refreshed below). Who signs by
// the link has nothing else to sign, and the page shows nothing of an account signed in on the same browser.
const mine = byLink
  ? ref<MySignatureItem[]>()
  : useApiFetch<MySignatureItem[]>('/api/signatures', { key: 'my-signatures', lazy: true }).data
const stillPending = computed(() =>
  (mine.value ?? []).filter(item => item.status === 'pending' && item.id !== requestId.value),
)
const next = computed(() => stillPending.value[0])

/** The request changed meanwhile (409), or by the link it no longer opens (404). */
function isGone(error: unknown): boolean {
  const status = (error as { statusCode?: number }).statusCode
  return status === 409 || (byLink && status === 404)
}

async function sendCode() {
  sending.value = true
  codeError.value = ''
  try {
    codeState.value = await api<SignatureCodeState>(requestUrl('/code'), { method: 'POST' })
    form.code = []
    notifySuccess('Codice inviato', `Controlla la casella di ${page.value?.email}, anche nella posta indesiderata.`)
  } catch (error) {
    notifyError(error, 'Codice non inviato')
    if (isGone(error)) await refresh()
  } finally {
    sending.value = false
  }
}

async function sign() {
  working.value = true
  codeError.value = ''
  try {
    page.value = await api<SignaturePage>(requestUrl('/sign'), {
      method: 'POST',
      body: {
        // A release is accepted with its boxes, all ticked: the form checked them.
        consent: page.value?.release || form.consent,
        name: form.name,
        code: codeString.value,
        ...(page.value?.release ? { approvals: form.approvals } : {}),
      },
    })
    notifySuccess('Documento firmato', 'Ti abbiamo inviato una email di conferma.')
    await showOutcome()
    if (!byLink) await refreshNuxtData('my-signatures')
  } catch (error) {
    const data = apiErrorData(error) as { reason?: string } | undefined
    if (data?.reason) {
      codeError.value = apiErrorMessage(error)
      form.code = []
    } else {
      notifyError(error, 'Firma non riuscita')
      // Signed or cancelled meanwhile (another tab, the administration; by the link a release made again is gone):
      // show the current state.
      if (isGone(error)) await refresh()
    }
  } finally {
    working.value = false
  }
}

function onSubmit() {
  return codeState.value ? sign() : sendCode()
}

async function confirmRead() {
  working.value = true
  try {
    const answered = await api<SignaturePage>(requestUrl('/read'), {
      method: 'POST',
      body: { consent: form.consent },
    })
    justRead.value = true
    page.value = answered
    notifySuccess('Lettura confermata')
    await showOutcome()
    if (!byLink) await refreshNuxtData('my-signatures')
  } catch (error) {
    notifyError(error, 'Conferma non riuscita')
    if (isGone(error)) await refresh()
  } finally {
    working.value = false
  }
}
</script>

<template>
  <component :is="byLink ? 'div' : IcPage" v-bind="byLink ? {} : { title, back, width: 'narrow' }">
    <h1 v-if="byLink" class="mb-6 text-2xl font-bold break-words text-highlighted">{{ title }}</h1>
    <UEmpty
      v-if="(error || !page || !doc) && byLink"
      icon="i-lucide-file-x"
      title="Il link non è più valido"
      description="La liberatoria è stata aggiornata, oppure non serve più firmarla. Se è stata aggiornata ti abbiamo mandato un’email con il link nuovo: usa quello."
    >
      <template #footer>
        <IcContactLine lead="Se hai dubbi" families class="text-sm text-muted" />
      </template>
    </UEmpty>
    <UEmpty
      v-else-if="error || !page || !doc"
      icon="i-lucide-file-x"
      title="Documento non trovato"
      description="Il link potrebbe non essere più valido, oppure il documento è assegnato a un’altra persona. Trovi i tuoi documenti nella pagina Documenti."
      :actions="[{ label: 'Vai ai tuoi documenti', to: back, icon: 'i-lucide-folder-open' }]"
    />

    <template v-else>
      <div class="mb-8 flex flex-wrap items-center gap-x-3 gap-y-2">
        <DocumentsSignatureStatusBadge :status="page.status" :requires-signature="doc.requiresSignature" />
        <span class="text-sm text-muted">{{ enumLabel('documentCategory', doc.category) }}</span>
        <span
          v-if="page.status === 'pending' && page.dueDate"
          class="text-sm"
          :class="overdue ? 'font-semibold text-warning' : 'text-muted'"
        >
          {{ overdue ? 'La scadenza era il' : 'Entro il' }} {{ formatDay(page.dueDate, 'long') }}
        </span>
      </div>

      <!-- Signed (or read): the outcome and the signed copy -->
      <div v-if="page.status === 'signed'" ref="outcome" tabindex="-1" class="scroll-mt-6 outline-none">
        <UAlert
          color="success"
          variant="subtle"
          icon="i-lucide-circle-check"
          :title="doc.requiresSignature ? 'Hai firmato il documento' : 'Hai confermato la lettura'"
          :description="
            doc.requiresSignature
              ? `Il ${formatDateTime(page.signedAt)}, con il nome «${page.signedName}». La copia firmata ha in fondo una pagina che certifica la firma.`
              : `Il ${formatDateTime(page.signedAt)}.`
          "
        />
        <div
          v-if="next"
          class="mt-6 flex flex-col gap-3 rounded-lg border border-default bg-elevated p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="min-w-0">
            <p class="break-words">
              Ti resta da {{ next.document.requiresSignature ? 'firmare' : 'leggere' }}:
              <span class="font-semibold text-highlighted">{{ next.document.title }}</span>
            </p>
            <p v-if="stillPending.length > 1" class="text-sm text-muted">
              In tutto te ne restano {{ stillPending.length }}: li trovi tra i tuoi documenti.
            </p>
          </div>
          <UButton
            :to="`/firma/${next.id}`"
            :label="answerLabel(next.document)"
            trailing-icon="i-lucide-arrow-right"
            size="lg"
            class="justify-center sm:shrink-0"
          />
        </div>
        <div v-if="doc.requiresSignature" class="mt-6 flex flex-wrap gap-3">
          <UButton
            :href="copyDownloadUrl"
            external
            icon="i-lucide-download"
            label="Scarica la copia firmata"
            :color="next ? 'neutral' : 'primary'"
            :variant="next ? 'outline' : 'solid'"
            class="pointer-coarse:min-h-11"
          />
          <UButton
            :href="copyUrl"
            external
            target="_blank"
            color="neutral"
            variant="outline"
            icon="i-lucide-external-link"
            label="Aprila in una nuova scheda"
            class="max-sm:hidden"
          />
        </div>
        <IcSection :title="isLink ? 'Il link' : 'Il documento'" class="mt-10">
          <DocumentsLinkCard v-if="isLink" :id="doc.id" :title="doc.title" :host="doc.linkHost" />
          <IcPdfViewer
            v-else
            :src="doc.requiresSignature ? copyUrl : fileUrl"
            :title="doc.requiresSignature ? `Copia firmata di ${doc.title}` : doc.title"
            :card="justRead"
          />
        </IcSection>
        <UButton
          v-if="back"
          :to="back"
          color="neutral"
          variant="link"
          icon="i-lucide-arrow-left"
          label="Torna ai tuoi documenti"
        />
      </div>

      <UAlert
        v-else-if="page.status === 'cancelled'"
        color="neutral"
        variant="subtle"
        icon="i-lucide-ban"
        :title="doc.requiresSignature ? 'Non serve più firmare questo documento' : `Non serve più leggere ${noun}`"
        :actions="back ? [{ label: 'Torna ai tuoi documenti', to: back, color: 'neutral', variant: 'outline' }] : []"
      >
        <template #description>
          La richiesta è stata annullata. <IcContactLine as="span" lead="Se hai dubbi" />
        </template>
      </UAlert>

      <!-- To sign or to read -->
      <template v-else>
        <p class="mb-8 max-w-prose text-muted">
          <template v-if="doc.requiresSignature">
            Leggi il documento fino in fondo. Poi, qui sotto, conferma di averlo letto, scrivi il tuo nome e cognome e
            chiedi il codice: te lo inviamo via email e vale come firma.
          </template>
          <template v-else-if="isLink">Apri il link e leggilo fino in fondo, poi conferma qui sotto.</template>
          <template v-else>Leggi il documento fino in fondo, poi conferma qui sotto di averlo letto.</template>
        </p>

        <IcSection :title="isLink ? 'Il link' : 'Il documento'" :description="doc.description ?? undefined">
          <DocumentsLinkCard v-if="isLink" :id="doc.id" :title="doc.title" :host="doc.linkHost" />
          <IcPdfViewer v-else :src="fileUrl" :title="doc.title" />
        </IcSection>

        <IcSection
          v-if="doc.requiresSignature"
          title="Firma"
          description="Firma elettronica semplice: il codice che ricevi via email conferma che sei proprio tu."
        >
          <UForm :schema="schema" :state="form" class="max-w-xl space-y-6" @submit="onSubmit">
            <UFormField
              v-if="page.release"
              name="approvals"
              label="Le firme del modulo"
              description="Come sulla carta, ogni parte del modulo ha la sua firma: spunta tutte le caselle."
            >
              <UCheckboxGroup
                v-model="form.approvals"
                :items="approvalItems"
                :ui="{ item: 'py-1', label: 'font-semibold', base: 'size-5', container: 'h-6' }"
              />
            </UFormField>
            <UFormField v-else name="consent">
              <UCheckbox
                v-model="form.consent"
                label="Ho letto il documento e lo accetto"
                required
                :ui="{ label: 'font-semibold', base: 'size-5', container: 'h-6' }"
              />
            </UFormField>
            <UFormField
              label="Il tuo nome e cognome"
              name="name"
              :help="`Scrivili per esteso: valgono come firma. ${byLink ? 'La liberatoria' : 'Il tuo account'} è a nome di ${page.accountName}.`"
              required
            >
              <UInput v-model="form.name" autocomplete="name" size="lg" class="w-full" />
            </UFormField>

            <template v-if="!codeState">
              <p class="text-sm text-muted">
                Ti invieremo un codice di 6 cifre a <strong class="text-highlighted">{{ page.email }}</strong
                >. Vale 10 minuti.
              </p>
              <UButton
                type="submit"
                size="lg"
                icon="i-lucide-mail"
                label="Invia il codice"
                :loading="sending"
                class="w-full justify-center sm:w-auto"
              />
            </template>

            <template v-else>
              <UFormField
                label="Il codice che hai ricevuto"
                name="code"
                :error="codeError || undefined"
                :help="
                  codeExpired
                    ? 'Il codice è scaduto: chiedine uno nuovo.'
                    : `Lo abbiamo inviato a ${page.email}. Vale fino alle ${expiresAtTime}.`
                "
                required
              >
                <UPinInput
                  v-model="form.code"
                  :length="6"
                  type="number"
                  otp
                  autofocus
                  size="xl"
                  :ui="{ root: 'gap-2', base: 'size-12 text-xl font-mono' }"
                />
              </UFormField>
              <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <UButton
                  type="submit"
                  size="lg"
                  icon="i-lucide-signature"
                  label="Firma il documento"
                  :loading="working"
                  :disabled="codeExpired"
                  class="justify-center"
                />
                <UButton
                  color="neutral"
                  variant="outline"
                  size="lg"
                  class="justify-center"
                  :disabled="resendIn > 0"
                  :loading="sending"
                  :label="resendIn > 0 ? `Nuovo codice tra ${resendIn} s` : 'Invia un nuovo codice'"
                  @click="sendCode"
                />
              </div>
            </template>
          </UForm>
        </IcSection>

        <IcSection v-else title="Conferma la lettura">
          <UForm :schema="readSchema" :state="form" class="max-w-xl space-y-6" @submit="confirmRead">
            <UFormField name="consent">
              <UCheckbox
                v-model="form.consent"
                :label="`Ho letto ${noun}`"
                required
                :ui="{ label: 'font-semibold', base: 'size-5', container: 'h-6' }"
              />
            </UFormField>
            <UButton
              type="submit"
              size="lg"
              icon="i-lucide-book-check"
              label="Conferma la lettura"
              :loading="working"
              class="w-full justify-center sm:w-auto"
            />
          </UForm>
        </IcSection>
      </template>
    </template>
  </component>
</template>
