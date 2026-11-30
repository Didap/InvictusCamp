// How a resource of the administration reads (docs/spec.md 3.6). Pure functions, shared by its pages.
import { VISIBLE_TO, enumLabel, type DocumentAudience, type DocumentFormat, type ResourceVisibility } from './constants'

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
  const others = audiences.filter(audience => !VISIBLE_TO[visibility].includes(audience))
  return [
    enumLabel('resourceVisibility', visibility),
    ...others.map(audience => enumLabel('documentAudience', audience)),
  ]
}

/** The sentences about who sees a resource: one team is singular, both and the families are plural. */
export const VISIBILITY_TEXT: Record<
  ResourceVisibility,
  Record<'changed' | 'added' | 'archiving' | 'restored', string>
> = {
  both: {
    changed: 'Ora la vedono staff e v-team',
    added: 'Staff e v-team la trovano già tra le loro risorse',
    archiving: 'Staff e v-team non la troveranno più nelle loro risorse.',
    restored: 'Staff e v-team la ritrovano subito nelle loro risorse.',
  },
  staff: {
    changed: 'Ora la vede solo lo staff',
    added: 'Lo staff la trova già tra le sue risorse',
    archiving: 'Lo staff non la troverà più nelle sue risorse.',
    restored: 'Lo staff la ritrova subito nelle sue risorse.',
  },
  volunteer: {
    changed: 'Ora la vede solo il v-team',
    added: 'Il v-team la trova già tra le sue risorse',
    archiving: 'Il v-team non la troverà più nelle sue risorse.',
    restored: 'Il v-team la ritrova subito nelle sue risorse.',
  },
  family: {
    changed: 'Ora la vedono solo le famiglie',
    added: 'Le famiglie la trovano già tra le loro risorse',
    archiving: 'Le famiglie non la troveranno più nelle loro risorse.',
    restored: 'Le famiglie la ritrovano subito nelle loro risorse.',
  },
}
