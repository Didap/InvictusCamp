// The lodgings of the camp and the families placed in them (docs/spec.md 3.11). Pure functions, shared
// by the Alloggi page, the Alloggi tab of a session and the CSV and PDF of its layout.
import { ACCOMMODATION_NEED_LABELS } from '../content/family-form'
import type { FormAnswers } from '../types/domain'
import type { FormQuestion } from '../types/forms'
import { LODGING_FEATURES, LODGING_LOCATIONS, enumLabel, type LodgingFeature, type LodgingLocation } from './constants'
import { plural } from './format'
import { everyOption, optionLabel } from './forms'
import type { FamilyStay } from './stay'

const byName = new Intl.Collator('it', { numeric: true, sensitivity: 'base' })

/** The features asked for in the answer "Esigenze per l'alloggio" (option ids, ACCOMMODATION_NEED_LABELS). */
export function accommodationNeeds(answer: FormAnswers[string] | undefined): LodgingFeature[] {
  const labels = Array.isArray(answer) ? answer : []
  return LODGING_FEATURES.filter(feature => labels.includes(ACCOMMODATION_NEED_LABELS[feature]))
}

/**
 * What else the same answer asks for, in words: «Altro» and the options the administration added to `question`
 * («Piano terra»), which no lodging says it has. Not «Nessuna» (an answer that stands alone).
 */
export function otherNeeds(answer: FormAnswers[string] | undefined, question: FormQuestion | undefined): string[] {
  const known = new Set(Object.values(ACCOMMODATION_NEED_LABELS))
  const alone = new Set(everyOption(question).flatMap(option => (option.alone ? [option.id] : [])))
  return (Array.isArray(answer) ? answer : [])
    .filter(id => !known.has(id) && !alone.has(id))
    .map(id => optionLabel(question ?? {}, id))
}

/** All a family asks of its lodging: «Cucina, Piano terra». */
export const needsLabel = (family: { needs: readonly LodgingFeature[]; otherNeeds: readonly string[] }): string =>
  [featureLabels(family.needs), ...family.otherNeeds].filter(Boolean).join(', ')

/** "Cucina, Microonde". */
export function featureLabels(features: readonly LodgingFeature[]): string {
  return features.map(feature => enumLabel('lodgingFeature', feature)).join(', ')
}

/** "1 posto letto", "4 posti letto". */
export function bedsLabel(beds: number): string {
  return plural(beds, 'posto letto', 'posti letto')
}

/** «Camera 1 (B&B Melina)»: told apart from a lodging with the same name in another location. */
export function lodgingName(lodging: { name: string; location: LodgingLocation }): string {
  return `${lodging.name} (${enumLabel('lodgingLocation', lodging.location)})`
}

/** The kinds of bed a lodging counts, in the order they are told; `many` is also the label of the field. */
export const BED_KINDS = [
  { key: 'doubleBeds', one: 'letto matrimoniale', many: 'letti matrimoniali' },
  { key: 'singleBeds', one: 'letto singolo', many: 'letti singoli' },
  { key: 'sofaBeds', one: 'divano letto', many: 'divani letto' },
] as const
export type BedKind = (typeof BED_KINDS)[number]['key']

/** "1 letto matrimoniale, 2 letti singoli, 1 divano letto": only the kinds there are. */
export function bedKindsLabel(lodging: Record<BedKind, number>): string {
  return BED_KINDS.filter(kind => lodging[kind.key])
    .map(kind => plural(lodging[kind.key], kind.one, kind.many))
    .join(', ')
}

/** "4 posti letto (1 letto matrimoniale, 2 letti singoli)", or only "4 posti letto". */
export function bedsLine(lodging: Record<BedKind, number> & { beds: number }): string {
  const kinds = bedKindsLabel(lodging)
  return kinds ? `${bedsLabel(lodging.beds)} (${kinds})` : bedsLabel(lodging.beds)
}

/** "4 posti letto (1 letto matrimoniale, 2 letti singoli) · Accessibile · Cucina, Microonde". */
export function lodgingLine(
  lodging: Record<BedKind, number> & { beds: number; accessible: boolean; features: readonly LodgingFeature[] },
): string {
  return [bedsLine(lodging), lodging.accessible && 'Accessibile', featureLabels(lodging.features)]
    .filter(Boolean)
    .join(' · ')
}

/** Lodgings in the order of the layout: by location, in the order of the list, then by name, "Casa 2" before "Casa 10". */
export function sortLodgings<T extends { name: string; location: LodgingLocation }>(lodgings: T[]): T[] {
  return [...lodgings].sort(
    (a, b) =>
      LODGING_LOCATIONS.indexOf(a.location) - LODGING_LOCATIONS.indexOf(b.location) || byName.compare(a.name, b.name),
  )
}

/** Sorted lodgings under their location, in order; locations without lodgings are left out. */
export function groupByLocation<T extends { location: LodgingLocation }>(
  lodgings: T[],
): { location: LodgingLocation; label: string; items: T[] }[] {
  return LODGING_LOCATIONS.map(location => ({
    location,
    label: enumLabel('lodgingLocation', location),
    items: lodgings.filter(lodging => lodging.location === location),
  })).filter(group => group.items.length)
}

/**
 * What does not fit when a family sleeps in a lodging: more people than beds, a need it lacks. A family
 * without cards cannot be checked against the beds: where its size is shown, NO_CARDS says so.
 */
export function lodgingWarnings(
  family: { people: number; needs: readonly LodgingFeature[] },
  lodging: { beds: number; features: readonly LodgingFeature[] },
): string[] {
  const warnings: string[] = []
  if (family.people > lodging.beds) warnings.push(`${family.people} persone e ${bedsLabel(lodging.beds)}`)
  const missing = family.needs.filter(need => !lodging.features.includes(need))
  if (missing.length) warnings.push(`Manca: ${featureLabels(missing)}`)
  return warnings
}

/**
 * Each lodging of the layout with who sleeps in it, the family or the staff members, and what does not fit:
 * a family's size and needs, more staff than beds.
 */
export function placeGuests<
  L extends { id: string; beds: number; features: readonly LodgingFeature[] },
  F extends { lodgingId: string | null; people: number; needs: readonly LodgingFeature[] },
  S extends { lodgingId: string | null },
>(lodgings: L[], families: F[], staff: S[]): (L & { family: F | undefined; staff: S[]; warnings: string[] })[] {
  const byLodging = new Map(families.flatMap(family => (family.lodgingId ? [[family.lodgingId, family] as const] : [])))
  const staffBy = new Map<string, S[]>()
  for (const person of staff) {
    if (!person.lodgingId) continue
    const people = staffBy.get(person.lodgingId)
    if (people) people.push(person)
    else staffBy.set(person.lodgingId, [person])
  }
  return lodgings.map(lodging => {
    const family = byLodging.get(lodging.id)
    const guests = staffBy.get(lodging.id) ?? []
    const warnings = family ? lodgingWarnings(family, lodging) : []
    if (guests.length) warnings.push(...lodgingWarnings({ people: guests.length, needs: [] }, lodging))
    return { ...lodging, family, staff: guests, warnings }
  })
}

/** What suggestLodgings needs of a lodging. */
type SuggestedLodging = { id: string; beds: number; accessible: boolean; features: readonly LodgingFeature[] }

/** Whether a lodging has the beds and all the needs of a family; without barriers for who needs that bathroom. */
export const lodgingFits = (
  family: { people: number; needs: readonly LodgingFeature[] },
  lodging: Omit<SuggestedLodging, 'id'>,
): boolean => !lodgingWarnings(family, lodging).length && (lodging.accessible || !needsAccessible(family))

const needsAccessible = (family: { needs: readonly LodgingFeature[] }): boolean =>
  family.needs.includes('accessible_bathroom')

/**
 * A free lodging for each family still without one, by the id of the family: enough beds, all it asked for, without
 * barriers for who needs the bathroom without barriers. Among those that fit, the one that wastes least: an accessible
 * lodging stays for who needs it, then the fewest beds left empty, then the fewest features not asked for. The families
 * hardest to place come first, and one moves to another lodging that fits it when that finds a place for one more. No
 * lodging for a family that comes for the day, nor for one without cards, whose size is not known.
 */
export function suggestLodgings<L extends SuggestedLodging>(
  free: readonly L[],
  families: readonly {
    id: string
    people: number
    needs: readonly LodgingFeature[]
    stay: FamilyStay | null
    lodgingId: string | null
  }[],
): Map<string, L> {
  type Family = (typeof families)[number]
  const waste = (lodging: L, family: Family) => [
    Number(lodging.accessible && !needsAccessible(family)),
    lodging.beds - family.people,
    lodging.features.filter(feature => !family.needs.includes(feature)).length,
  ]
  const fitting = (family: Family) =>
    free.filter(lodging => lodgingFits(family, lodging)).sort((a, b) => compareAll(waste(a, family), waste(b, family)))
  const waiting = families
    .filter(family => !family.lodgingId && family.people > 0 && family.stay !== 'day')
    .sort((a, b) => compareAll(hardship(b), hardship(a)))
  const choices = new Map(waiting.map(family => [family.id, fitting(family)]))
  const holders = new Map<string, Family>()
  /** Gives the family its best free lodging, or one whose holder can move; `tried` stops going round in circles. */
  const place = (family: Family, tried: Set<string>): boolean => {
    const options = choices.get(family.id)!
    const lodging =
      options.find(option => !holders.has(option.id)) ??
      options.find(option => {
        if (tried.has(option.id)) return false
        tried.add(option.id)
        return place(holders.get(option.id)!, tried)
      })
    if (lodging) holders.set(lodging.id, family)
    return Boolean(lodging)
  }
  for (const family of waiting) place(family, new Set())
  const lodgingOf = new Map(free.map(lodging => [lodging.id, lodging]))
  return new Map([...holders].map(([lodgingId, family]) => [family.id, lodgingOf.get(lodgingId)!]))
}

/** How hard a family is to place: a lodging without barriers, many people, many needs. */
const hardship = (family: { people: number; needs: readonly LodgingFeature[] }) => [
  Number(needsAccessible(family)),
  family.people,
  family.needs.length,
]

/** Compares two lists of numbers of the same length: the first that differs decides. */
const compareAll = (a: number[], b: number[]): number => a.map((value, i) => value - b[i]!).find(Boolean) ?? 0
