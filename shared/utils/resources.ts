// How a resource of the administration reads (docs/spec.md 3.6). Pure functions, shared by its pages.
import { enumLabel, type DocumentAudience, type DocumentFormat, type ResourceVisibility } from './constants'

/** What it asks of the people it is for: to sign, to read and confirm, or (only in «Risorse») nothing. */
export type ResourceAsk = 'sign' | 'read' | 'consult'

/** A resource only to consult asks nothing, unless somebody was also assigned it by hand. */
export function askOf(resource: {
  requiresSignature: boolean
  staffResource: string | null
  progress: { assigned: number }
}): ResourceAsk {
  if (resource.staffResource === 'consult' && !resource.progress.assigned) return 'consult'
  return resource.requiresSignature ? 'sign' : 'read'
}

export const ASK_META: Record<ResourceAsk, { label: string; icon: string }> = {
  sign: { label: 'Da firmare', icon: 'i-lucide-signature' },
  read: { label: 'Da leggere', icon: 'i-lucide-eye' },
  consult: { label: 'Da consultare', icon: 'i-lucide-library' },
}

/** The button that opens something to answer, for who has to. */
export function answerLabel(document: { format: DocumentFormat; requiresSignature: boolean }): string {
  if (document.requiresSignature) return 'Leggi e firma'
  return document.format === 'link' ? 'Apri e conferma' : 'Leggi il documento'
}

/**
 * Who sees a resource, one line each: its teams, then who else it is assigned to. None: nobody yet.
 */
export function whoSees(resource: { visibility: ResourceVisibility | null; audiences: DocumentAudience[] }): string[] {
  const { visibility, audiences } = resource
  if (!visibility) return audiences.map(audience => enumLabel('documentAudience', audience))
  const others = audiences.filter(
    audience => audience === 'family' || (visibility !== 'both' && audience !== visibility),
  )
  return [
    enumLabel('resourceVisibility', visibility),
    ...others.map(audience => enumLabel('documentAudience', audience)),
  ]
}

/** «Ora la vedono staff e v-team», after a change of visibility. */
export const VISIBILITY_DONE: Record<ResourceVisibility, string> = {
  both: 'Ora la vedono staff e v-team',
  staff: 'Ora la vede solo lo staff',
  volunteer: 'Ora la vede solo il v-team',
}
