import type { FormErrorEvent } from '@nuxt/ui'
import type { ApiIssue } from '#shared/types/api'

interface ApiErrorBody {
  message?: string
  statusMessage?: string
  data?: { issues?: ApiIssue[]; reason?: string; titles?: string[] }
}

interface FetchErrorLike {
  name?: string
  statusCode?: number
  data?: ApiErrorBody
}

/** The `data` the server attached to an error (createError({ data })), e.g. { reason } or { issues }. */
export function apiErrorData(error: unknown): ApiErrorBody['data'] | undefined {
  return (error as FetchErrorLike | null)?.data?.data
}

/** The Italian message of an API error, or a fallback. */
export function apiErrorMessage(error: unknown, fallback = 'Qualcosa non ha funzionato: riprova'): string {
  const e = error as FetchErrorLike | null
  if (e?.data?.message) return e.data.message
  if (e?.statusCode === 413) return 'Il file è troppo grande'
  if (e?.name === 'FetchError' && !e.statusCode) return 'Connessione assente: controlla la rete e riprova'
  return fallback
}

// Nuxt UI's useToast() calls inject(): after an `await` in an event handler there is no component
// instance, so it runs in the app context (no "inject() can only be used inside setup()" warning).
const toast = () => useNuxtApp().vueApp.runWithContext(() => useToast())

export function notifyError(error: unknown, title = 'Operazione non riuscita') {
  toast().add({ title, description: apiErrorMessage(error), color: 'error', icon: 'i-lucide-circle-alert' })
}

/** What every upload that succeeds says (DESIGN.md, Files), with what was uploaded. */
export function notifyUploaded(description?: string) {
  notifySuccess('Caricamento completato', description)
}

/** A success toast; `action` points to where the result went (e.g. «Vai a Sessioni»). */
export function notifySuccess(title: string, description?: string, action?: { label: string; to: string }) {
  toast().add({
    title,
    description,
    color: 'success',
    icon: 'i-lucide-circle-check',
    actions: action ? [{ ...action, color: 'neutral', variant: 'outline' }] : undefined,
  })
}

/** What to do instead, when an action cannot start. */
export function notifyInfo(title: string, description?: string) {
  toast().add({ title, description, color: 'info', icon: 'i-lucide-info' })
}

/** A form's `@error`: brings the first field with an error into view and puts the focus on its control. */
export async function focusFirstError(event: FormErrorEvent) {
  // While it checks, the form is disabled, and nothing of it takes the focus: by the next frame it is not, and its
  // fields say what is wrong (a group of choices has no id to be found by).
  await new Promise(resolve => requestAnimationFrame(resolve))
  const wrong = [...document.querySelectorAll<HTMLElement>('form [aria-invalid="true"]')]
  // With a screen open, its form is the last one of the page.
  const form = wrong.at(-1)?.closest('form')
  const id = event.errors[0]?.id
  const field = wrong.find(item => item.closest('form') === form) ?? (id ? document.getElementById(id) : null)
  if (!field) return
  const control = controlOf(field) ?? field
  control.scrollIntoView({ block: 'center' })
  control.focus({ preventScroll: true })
}

/**
 * What takes the focus of a field: itself, the first choice of a group, what an upload shows (its input is hidden):
 * the area, or the file chosen in its place.
 */
function controlOf(field: HTMLElement): HTMLElement | null | undefined {
  if (field.matches('input[type="file"]'))
    return [...(field.parentElement?.querySelectorAll<HTMLElement>('[role="button"], button') ?? [])].find(
      control => control.getClientRects().length > 0,
    )
  if (field.matches('input, textarea, button, select')) return field
  return field.querySelector<HTMLElement>('input, textarea, button')
}
