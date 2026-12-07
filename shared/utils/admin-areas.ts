// The areas of the administration (docs/spec.md 3.18), the rules both sides share: who passes, which set of areas is
// valid, which area a person belongs to. The rules on records and lists live in server/domain/admin-areas.ts.
import {
  ADMIN_AREAS,
  DOCUMENT_AREAS,
  type AdminArea,
  type DocumentArea,
  type ResourceVisibility,
  STAFF_TEAMS,
  type SessionStatus,
  type StaffTeam,
} from './constants'
import { FORM_KEYS, type FormKey } from '../types/forms'
import type { IsoDay } from './dates'

/** The refusal of a part outside the areas of who asks (R8). */
export const AREA_REFUSAL = 'Questa parte non è tra le tue aree'

/** Whether `areas` let in one of `wanted`: `general` always does, and holds the others (R2). */
export function hasArea(areas: readonly AdminArea[] | null | undefined, ...wanted: AdminArea[]): boolean {
  if (!areas?.length) return false
  return areas.includes('general') || wanted.some(area => areas.includes(area))
}

/** The areas of people an admin sees (R3): null for `general` (everyone), otherwise families and v-team by area. */
export function personAreasOf(areas: readonly AdminArea[]): DocumentArea[] | null {
  if (isGeneral(areas)) return null
  return (['family', 'volunteer'] as const).filter(area => areas.includes(area))
}

/** The teams whose people the areas work on (approvals, convocations, roles): both for general, the v-team for V. */
export function teamsOfAreas(areas: readonly AdminArea[] | null | undefined): StaffTeam[] {
  if (isGeneral(areas)) return [...STAFF_TEAMS]
  return areas?.includes('volunteer') ? ['volunteer'] : []
}

/** Only `general`, or more areas without it. */
export function isGeneral(areas: readonly AdminArea[] | null | undefined): boolean {
  return Boolean(areas?.includes('general'))
}

/**
 * The areas as they are saved: in the order of ADMIN_AREAS, each once, `general` alone when it is there (it holds the
 * others). Empty stays empty: the caller refuses it.
 */
export function savedAdminAreas(areas: readonly AdminArea[]): AdminArea[] {
  if (areas.includes('general')) return ['general']
  return ADMIN_AREAS.filter(area => areas.includes(area))
}

/**
 * The area that changes a form (docs/spec.md 3.18, §11): the staff's sheet the general area, the v-team's V-team, the
 * forms of the families Famiglie. Formazione reads the two sheets (for «Risposta della scheda»), never changes them.
 */
export function formArea(key: FormKey): 'general' | 'family' | 'volunteer' {
  if (key === 'staff') return 'general'
  if (key === 'volunteer') return 'volunteer'
  return 'family'
}

/** Who reads a form: the area that changes it, and Formazione the two sheets (for «Risposta della scheda»). */
export function formReadAreas(key: FormKey): AdminArea[] {
  return key === 'staff' || key === 'volunteer' ? [formArea(key), 'training'] : [formArea(key)]
}

/** The fields of a session the Famiglie area changes (docs/spec.md 3.18, §4); the others are the general area's. */
export const FAMILY_SESSION_FIELDS = ['familySlots', 'responseDeadline', 'notes'] as const

/**
 * Whether the areas move a session to `to` (docs/spec.md 3.18, §4): the general area any valid move; Famiglie opens the
 * invitations and confirms, and concludes only once the last day is over (concluding freezes the programme and closes
 * the staff's side); cancelling stays the general area's. V-team none.
 */
export function sessionMoveAllowed(
  areas: readonly AdminArea[] | null | undefined,
  to: SessionStatus,
  endDate: IsoDay,
  today: IsoDay,
): boolean {
  if (isGeneral(areas)) return true
  if (!areas?.includes('family')) return false
  if (to === 'completed') return today > endDate
  return to === 'inviting' || to === 'confirmed'
}

/**
 * The personal documents of staff and v-team the training area opens (William, 07/12/2026): the identity document, to
 * enrol people in a course, and the certificates. Never a health one, never `other`.
 */
export const TRAINING_DOCUMENTS = ['id_document', 'certification'] as const

/** The area of a resource seen by these people in «Risorse» (R4): theirs, the general one for staff or both teams. */
export const VISIBILITY_AREA: Record<ResourceVisibility, DocumentArea> = {
  both: 'general',
  staff: 'general',
  volunteer: 'volunteer',
  family: 'family',
}

/**
 * The areas a resource only for who it is assigned to may be of, for who makes it: theirs among Famiglie and V-team,
 * all three for the general area. With more than one, the form asks.
 */
export function documentAreasOf(areas: readonly AdminArea[]): DocumentArea[] {
  return personAreasOf(areas) ?? [...DOCUMENT_AREAS]
}

/**
 * Who changes an automatic email (its texts, on or off, a test, a manual sending; docs/spec.md 3.18, §9.4): those of
 * the sessions and of the families the Famiglie area too, the others (staff, resources and signatures, access) only the
 * general area. Every area that has the page reads them all.
 */
export function automaticEmailArea(key: string): 'family' | 'general' {
  return key.startsWith('session.') || key.startsWith('family.') ? 'family' : 'general'
}

// ─── Pages (docs/spec.md 3.18, §2 and §3) ──────────────────────────────────────────────────────────

/**
 * The pages of the administration and the areas each is for besides the general one, by prefix (the longest wins).
 * A page not listed is the general area's. The menu, the route middleware and the guide read it.
 */
const ADMIN_PAGES: [prefix: string, areas: readonly AdminArea[]][] = [
  ['/admin/sessioni/nuova', []],
  ['/admin/sessioni', ['family', 'volunteer']],
  ['/admin/famiglie', ['family']],
  ['/admin/staff/modulo', []],
  ['/admin/staff', ['training']],
  ['/admin/v-team/modulo', ['volunteer']],
  ['/admin/v-team', ['volunteer', 'training']],
  ['/admin/moduli', ['family', 'volunteer']],
  ['/admin/formazione', ['training']],
  ['/admin/risorse', ['family', 'volunteer']],
  ['/admin/documenti', ['family', 'volunteer']],
  ['/admin/comunicazioni/automatiche', ['family', 'volunteer']],
  ['/admin/comunicazioni', ['family', 'volunteer', 'training']],
  ['/admin/feedback', ['family']],
]
const BY_LENGTH = [...ADMIN_PAGES].sort((a, b) => b[0].length - a[0].length)

/** The areas a page of the administration is for besides the general one. */
function adminPageAreas(path: string): readonly AdminArea[] {
  if (path === '/admin') return ['family', 'volunteer']
  const form = /^\/admin\/moduli\/([^/]+)$/.exec(path)?.[1]
  if (form && (FORM_KEYS as readonly string[]).includes(form)) return [formArea(form as FormKey)]
  return BY_LENGTH.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1] ?? []
}

/**
 * The tabs of a session page and the areas each is for besides the general one (§4): the session is of three areas,
 * each sees its part. The Panoramica is everyone's who opens the session.
 */
const SESSION_TAB_AREAS: Record<string, readonly AdminArea[]> = {
  panoramica: ['family', 'volunteer'],
  famiglie: ['family'],
  alloggi: ['family', 'volunteer'],
  gruppi: ['family'],
  mensa: ['family'],
  'v-team': ['volunteer'],
  programma: ['family', 'volunteer'],
  risorse: ['family', 'volunteer'],
  comunicazioni: ['family', 'volunteer'],
}

/** Whether the areas see a tab of the session page (`staff` and any other the general area alone). */
export function sessionTabAllowed(areas: readonly AdminArea[] | null | undefined, tab: string): boolean {
  return hasArea(areas, ...(SESSION_TAB_AREAS[tab] ?? []))
}

/**
 * Whether the areas open a link of the administration (any page outside it, as the guide, is everyone's): its page,
 * and on a session page its `?tab=`.
 */
export function adminPageAllowed(areas: readonly AdminArea[] | null | undefined, link: string): boolean {
  const [path = '', query = ''] = link.split('?')
  if (path !== '/admin' && !path.startsWith('/admin/')) return true
  const tab = /^\/admin\/sessioni\/[^/]+$/.test(path) ? new URLSearchParams(query).get('tab') : null
  return hasArea(areas, ...adminPageAreas(path)) && (!tab || sessionTabAllowed(areas, tab))
}

/** The first page of an admin: the Panoramica, or Formazione for who has only that area. */
export function adminHome(areas: readonly AdminArea[] | null | undefined): string {
  return hasArea(areas, 'family', 'volunteer') ? '/admin' : '/admin/formazione'
}
