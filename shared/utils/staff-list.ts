// The list of a team in /admin/staff and /admin/v-team (docs/spec.md 3.4) as the page shows it: tab, search and
// filters. The page and its export narrow it here, so the file holds the people the page shows.
import { STAFF_AGE_FILTERS, type StaffListFilters } from '../schemas/staff'
import type { StaffListItem } from '../types/staff'
import { ageOn, type IsoDay } from './dates'

/** Lowercase and without accents: «Niccolò» is found as «niccolo». */
const plain = (value: string) => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/** The session whose availability narrows the list, when one is chosen. */
export const availabilitySessionId = (availability: StaffListFilters['availability']): string | undefined =>
  availability === 'any' || availability === 'none' ? undefined : availability

/** The availability filter that applies: applications to review have no availability yet, so on their tab none. */
export const appliedAvailability = (filters: Pick<StaffListFilters, 'tab' | 'availability'>) =>
  filters.tab === 'review' ? undefined : filters.availability

/** A person's age today, null without a birth date. */
export const staffAge = (person: Pick<StaffListItem, 'birthDate'>, today: IsoDay): number | null =>
  person.birthDate ? ageOn(person.birthDate, today) : null

/**
 * The people the filters leave, in the order of the list; applications to review in the order they arrived. A
 * session's availability is in `available`, which the list has when asked with the session's id.
 */
/**
 * The training area's view of a list (docs/spec.md 3.18, §8): the tab «Approvato» or all of its people (approved and
 * inactive), searched by name, email and phone only.
 */
export function trainingListRows<
  T extends Pick<StaffListItem, 'firstName' | 'lastName' | 'email' | 'phone' | 'status'>,
>(list: T[], filters: Pick<StaffListFilters, 'tab' | 'q'>): T[] {
  const term = plain(filters.q ?? '')
  return list.filter(
    person =>
      (filters.tab !== 'approved' || person.status === 'approved') &&
      (!term || plain(`${person.firstName} ${person.lastName} ${person.email} ${person.phone ?? ''}`).includes(term)),
  )
}

export function staffListRows(list: StaffListItem[], filters: StaffListFilters, today: IsoDay): StaffListItem[] {
  const term = plain(filters.q ?? '')
  const range = STAFF_AGE_FILTERS.find(filter => filter.value === filters.age)
  const availability = appliedAvailability(filters)
  const rows = list.filter(person => {
    if (filters.tab === 'review' && person.status !== 'applied') return false
    if (filters.tab === 'approved' && person.status !== 'approved') return false
    if (filters.role && !person.roles.includes(filters.role)) return false
    if (range) {
      const years = staffAge(person, today)
      if (years === null || years < range.min || years > range.max) return false
    }
    if (availability === 'any' && !person.availableSessions) return false
    if (availability === 'none' && person.availableSessions) return false
    if (availabilitySessionId(availability) && !person.available) return false
    return !term || plain(`${person.firstName} ${person.lastName} ${person.email} ${person.city ?? ''}`).includes(term)
  })
  return filters.tab === 'review' ? rows.sort((a, b) => (a.appliedAt ?? '').localeCompare(b.appliedAt ?? '')) : rows
}
