import { TIME_ZONE } from './constants'

/** A day in Italy, 'YYYY-MM-DD'. ISO days compare correctly as strings. */
export type IsoDay = string

/** An inclusive range of days (sessions, availability periods). */
export interface DayRange {
  startDate: IsoDay
  endDate: IsoDay
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

export function isIsoDay(value: unknown): value is IsoDay {
  if (typeof value !== 'string' || !DAY_RE.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** The calendar day in Italy, as YYYY-MM-DD: built once, card checks call it for every card. */
const ITALIAN_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Today in Italy. */
export function todayIso(now: Date = new Date()): IsoDay {
  return ITALIAN_DAY.format(now)
}

function toUtc(day: IsoDay): number {
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))
}

function fromUtc(ms: number): IsoDay {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(day: IsoDay, days: number): IsoDay {
  return fromUtc(toUtc(day) + days * DAY_MS)
}

/** Whole days from `from` to `to` (negative when `to` comes first). */
export function daysBetween(from: IsoDay, to: IsoDay): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS)
}

/** Days in an inclusive range: 12 to 18 July is 7 days. */
export function dayCount(range: DayRange): number {
  return daysBetween(range.startDate, range.endDate) + 1
}

/** Whole years from `birthDate` to `today`: 9 the day before the tenth birthday. */
export function ageOn(birthDate: IsoDay, today: IsoDay = todayIso()): number {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4))
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years
}

/** Every day of an inclusive range, first to last. */
export function rangeDays(range: DayRange): IsoDay[] {
  return Array.from({ length: dayCount(range) }, (_, i) => addDays(range.startDate, i))
}

/** True when two inclusive ranges share at least one day. */
export function rangesOverlap(a: DayRange, b: DayRange): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate
}

/** The first and last day of the month that contains `day`. */
export function monthBounds(day: IsoDay): DayRange {
  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7))
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const mm = String(month).padStart(2, '0')
  return { startDate: `${year}-${mm}-01`, endDate: `${year}-${mm}-${String(last).padStart(2, '0')}` }
}

/** The names of the week's days, Monday first, as weekdayIndex counts them. */
export const WEEKDAY_NAMES = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica']

/** Day of the week, Monday = 0 … Sunday = 6. */
export function weekdayIndex(day: IsoDay): number {
  return (new Date(toUtc(day)).getUTCDay() + 6) % 7
}
