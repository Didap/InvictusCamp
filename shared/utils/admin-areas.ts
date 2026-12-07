// The areas of the administration (docs/spec.md 3.18), the rules both sides share: who passes, which set of areas is
// valid, which area a person belongs to. The rules on records and lists live in server/domain/admin-areas.ts.
import { ADMIN_AREAS, type AdminArea, type SessionStatus, type StaffTeam, type UserRole } from './constants'
import type { FormKey } from '../types/forms'
import type { IsoDay } from './dates'

/** The refusal of a part outside the areas of who asks (R8). */
export const AREA_REFUSAL = 'Questa parte non è tra le tue aree'

/** Whether `areas` let in one of `wanted`: `general` always does, and holds the others (R2). */
export function hasArea(areas: readonly AdminArea[] | null | undefined, ...wanted: AdminArea[]): boolean {
  if (!areas?.length) return false
  return areas.includes('general') || wanted.some(area => areas.includes(area))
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

/**
 * Who changes an automatic email (its texts, on or off, a test, a manual sending; docs/spec.md 3.18, §9.4): those of
 * the sessions and of the families the Famiglie area too, the others (staff, resources and signatures, access) only the
 * general area. Every area that has the page reads them all.
 */
export function automaticEmailArea(key: string): 'family' | 'general' {
  return key.startsWith('session.') || key.startsWith('family.') ? 'family' : 'general'
}

/**
 * The area a person belongs to (R3): a family's account to the families, a person of the v-team to the v-team, the
 * staff and the administration to the general area.
 */
export function areaOfPerson(person: { role: UserRole; team?: StaffTeam | null }): 'family' | 'volunteer' | 'general' {
  if (person.role === 'family') return 'family'
  if (person.role === 'staff' && person.team === 'volunteer') return 'volunteer'
  return 'general'
}
