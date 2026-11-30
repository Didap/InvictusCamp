// The canteen summary of a session (docs/spec.md 3.14): how many eat at each meal and who needs what, with
// names, as the camp sends it to the supplier. Pure functions, shared by the Mensa tab, its CSV and its PDF.
import { ALLERGIES, DIETS, HEALTH_LABELS } from '../content/member-form'
import type { CanteenDto } from '../types/canteen'
import type { UsefulInfo } from '../types/domain'
import type { FormOption, FormSection } from '../types/forms'
import { OF_TEAM } from './constants'
import { andList, formatDayRange, plural } from './format'
import { OTHER, formQuestions } from './forms'

/** Someone who eats at the camp in the session: a member of a family holding a place, or of the staff. */
export interface CanteenPerson {
  name: string
  info: UsefulInfo | null
  /** «Selettività alimentare» of a young person with a condition. */
  foodSelectivity: string | null
  /** The lists of the form they filled in; those of the code when absent. */
  lists?: CanteenLists
}

export interface CanteenSummary {
  /** People at each meal. */
  total: number
  /** «senza lattosio», «vegetariana»: in the order of the lists, only those someone needs. */
  needs: { label: string; people: string[] }[]
  /** Food selectivity and other notes, one per person and kind. */
  notes: { name: string; text: string }[]
}

/** What the canteen lists: the allergies and the diets, by option id, with how it names each. */
export interface CanteenLists {
  allergies: CanteenNeed[]
  diets: CanteenNeed[]
  /** How the form of the cards calls the food selectivity. */
  foodSelectivity: string
}
interface CanteenNeed {
  value: string
  canteen: string
}

const need = (option: FormOption): CanteenNeed => ({ value: option.id, canteen: option.canteen ?? option.label })
const merged = (first: CanteenNeed[], then: CanteenNeed[]) => [
  ...first,
  ...then.filter(item => !first.some(other => other.value === item.value)),
]

/**
 * The lists of the canteen for a form, of the cards or of the sheets: its options (also those taken out, which an answer
 * may still hold), then those of the code.
 */
export function canteenLists(sections: readonly FormSection[] = []): CanteenLists {
  const questions = formQuestions(sections)
  const ofForm = (id: string): CanteenNeed[] => {
    const question = questions.find(item => item.id === id)
    return [...(question?.options ?? []), ...(question?.retiredOptions ?? [])].filter(option => !option.alone).map(need)
  }
  return {
    allergies: merged(ofForm('allergies'), ALLERGIES),
    diets: merged(ofForm('diet'), DIETS),
    foodSelectivity: questions.find(item => item.id === 'foodSelectivity')?.label ?? HEALTH_LABELS.foodSelectivity,
  }
}

/** What was written in «Altro»: the canteen reads it with the notes. */
const otherText = (value: string | undefined) => (value?.startsWith(OTHER) ? value.slice(OTHER.length) : null)

const CODE_LISTS = canteenLists()

export function canteenSummary(people: CanteenPerson[]): CanteenSummary {
  const sorted = [...people].sort((a, b) => a.name.localeCompare(b.name, 'it'))
  const listsOf = (person: CanteenPerson) => person.lists ?? CODE_LISTS
  /** One line per need, by its place in the lists: the same words in two forms are the same need. */
  const needs = (list: 'allergies' | 'diets', chosen: (info: UsefulInfo) => readonly (string | undefined)[]) => {
    const places = [...new Set(people.map(listsOf))]
      .flatMap(lists => lists[list].map(({ canteen }, place) => ({ canteen, place })))
      .sort((a, b) => a.place - b.place || a.canteen.localeCompare(b.canteen, 'it'))
    const labels = new Set(places.map(item => item.canteen))
    return [...labels].map(label => ({
      label,
      people: sorted
        .filter(person =>
          listsOf(person)[list].some(
            item => item.canteen === label && !!person.info && chosen(person.info).includes(item.value),
          ),
        )
        .map(person => person.name),
    }))
  }
  return {
    total: people.length,
    needs: [...needs('allergies', info => info.allergies ?? []), ...needs('diets', info => [info.diet])].filter(
      need => need.people.length,
    ),
    notes: sorted.flatMap(person => [
      ...(person.foodSelectivity
        ? [{ name: person.name, text: `${listsOf(person).foodSelectivity}: ${person.foodSelectivity}` }]
        : []),
      ...[...(person.info?.allergies ?? []), person.info?.diet].flatMap(value => {
        const text = otherText(value)
        return text ? [{ name: person.name, text }] : []
      }),
      ...(person.info?.notes ? [{ name: person.name, text: person.info.notes }] : []),
    ]),
  }
}

/** Who eats, by group: everyone in the session, families, staff and v-team. */
export interface CanteenGroups {
  /** Families holding a place with their members indicated, and those members. */
  families: number
  familyPeople: number
  /** The staff and the v-team still in play. */
  staff: number
  volunteers: number
  /** Families holding a place without cards: their people are not counted yet. */
  withoutCards: string[]
}

/** «60 di 12 famiglie, 10 dello staff e 2 del v-team»: only the groups with someone. */
export function canteenWho(groups: CanteenGroups): string {
  const parts = [
    ...(groups.families ? [`${groups.familyPeople} di ${plural(groups.families, 'famiglia', 'famiglie')}`] : []),
    ...(groups.staff ? [`${groups.staff} ${OF_TEAM.staff}`] : []),
    ...(groups.volunteers ? [`${groups.volunteers} ${OF_TEAM.volunteer}`] : []),
  ]
  return parts.length ? andList(parts) : 'nessuno'
}

/** For the supplier, how many families are not in the total yet (not who), or null. */
export function canteenNotCounted(groups: CanteenGroups): string | null {
  const count = groups.withoutCards.length
  if (!count) return null
  return count === 1
    ? '1 famiglia non ha ancora indicato i componenti e non è nel totale.'
    : `${count} famiglie non hanno ancora indicato i componenti e non sono nel totale.`
}

/** The text for the supplier: «Totale pasti 72 di cui: 5 senza lattosio (…)». */
export function canteenText(summary: CanteenDto): string {
  const { session } = summary
  const notCounted = canteenNotCounted(summary)
  return [
    `${session.title}, ${formatDayRange(session.startDate, session.endDate)}`,
    '',
    `Totale pasti ${summary.total} (persone a ogni pasto: ${canteenWho(summary)})${summary.needs.length ? ' di cui:' : ''}`,
    ...summary.needs.map(need => `${need.people.length} ${need.label} (${need.people.join(', ')})`),
    ...(notCounted ? ['', notCounted] : []),
    ...(summary.notes.length ? ['', 'Da sapere:', ...summary.notes.map(note => `${note.name}: ${note.text}`)] : []),
  ].join('\n')
}
