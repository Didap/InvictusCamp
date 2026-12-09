// Italian formatting shared by the interface (useFormat) and the email templates, so a date reads
// the same on screen and in the inbox. Days are formatted as calendar days (no time zone shift);
// instants are shown in Italian time.
import {
  ADULT_AGE,
  enumLabel,
  GUEST_AGE,
  LINK_VALIDITY_HOURS,
  LOCALE,
  TIME_ZONE,
  type GuestAgeStatus,
  type MemberKind,
  type MemberGender,
  type MemberRelationship,
  type TokenPurpose,
} from './constants'
import { ageOn, daysBetween, todayIso, type IsoDay } from './dates'

type DayStyle = 'long' | 'short' | 'numeric'

const DAY_OPTIONS: Record<DayStyle, Intl.DateTimeFormatOptions> = {
  long: { day: 'numeric', month: 'long', year: 'numeric' },
  short: { day: 'numeric', month: 'short', year: 'numeric' },
  numeric: { day: '2-digit', month: '2-digit', year: 'numeric' },
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>()
function dayFormatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options)
  let formatter = dayFormatters.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: 'UTC' })
    dayFormatters.set(key, formatter)
  }
  return formatter
}

function dayToDate(day: IsoDay): Date {
  return new Date(`${day}T00:00:00Z`)
}

/** "12 lug 2027" (short), "12 luglio 2027" (long), "12/07/2027" (numeric). Empty for no day. */
export function formatDay(day: IsoDay | null | undefined, style: DayStyle = 'short'): string {
  if (!day) return ''
  return dayFormatter(DAY_OPTIONS[style]).format(dayToDate(day))
}

/** "12–18 lug 2027", "30 giu – 5 lug 2027": the shared parts are written once. */
export function formatDayRange(start: IsoDay, end: IsoDay, style: Exclude<DayStyle, 'numeric'> = 'short'): string {
  if (start === end) return formatDay(start, style)
  // ICU's Italian range patterns pad the day ("06–12 set"): the parts let us write it as formatDay does.
  return dayFormatter(DAY_OPTIONS[style])
    .formatRangeToParts(dayToDate(start), dayToDate(end))
    .map(part => (part.type === 'day' ? String(Number(part.value)) : part.value))
    .join('')
}

/** "sabato 12 luglio". */
export function formatWeekday(day: IsoDay): string {
  return dayFormatter({ weekday: 'long', day: 'numeric', month: 'long' }).format(dayToDate(day))
}

/** "luglio 2027". */
export function formatMonth(day: IsoDay): string {
  return dayFormatter({ month: 'long', year: 'numeric' }).format(dayToDate(day))
}

const dateTimeFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

/** An instant in Italian time: "12 lug 2027, 14:05". */
export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return ''
  const date = typeof value === 'string' ? new Date(value) : value
  return Number.isNaN(date.getTime()) ? '' : dateTimeFormatter.format(date)
}

/** "oggi", "domani", "ieri", "tra 5 giorni", "3 giorni fa". */
export function relativeDay(day: IsoDay, today: IsoDay = todayIso()): string {
  const diff = daysBetween(today, day)
  if (diff === 0) return 'oggi'
  if (diff === 1) return 'domani'
  if (diff === -1) return 'ieri'
  return diff > 0 ? `tra ${diff} giorni` : `${-diff} giorni fa`
}

/** "Mario Rossi". */
export function fullName(person: { firstName: string | null; lastName: string | null } | null | undefined): string {
  if (!person) return ''
  return `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
}

/** "m•••@gmail.com": enough to recognise one's own address, not to learn someone else's. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  return `${email.slice(0, 1)}•••${email.slice(at)}`
}

type MemberRef = { id: string; firstName: string | null; lastName: string | null; kind: MemberKind }

/** Shown instead of the people of a family that has no cards yet (it has not confirmed its data). */
export const NO_CARDS = 'Componenti non ancora indicati'

/** The family as the lists show it, «Famiglia Rossi», from the surname the forms ask for. */
export function familyNameOf(surname: string): string {
  const value = surname.trim()
  return /^famiglia(\s|$)/i.test(value) ? value : `Famiglia ${value}`
}

/** The surname a form shows for the family: its name without «Famiglia». */
export function surnameOf(name: string): string {
  return name.replace(/^famiglia\s+/i, '')
}

/**
 * A card the family has not saved yet (`filledAt`): made by the family data form, empty or with only the name
 * it asked of a young person with a condition. The «-» of the form removes it.
 */
export function isEmptyCard(member: { filledAt: Date | string | null }): boolean {
  return member.filledAt === null
}

/** The young person with a condition, the one the camp is for: the others' relationship is to them. */
export function isYoungWithCondition(member: { kind: MemberKind; hasDisability: boolean }): boolean {
  return member.kind === 'young' && member.hasDisability
}

/** True when the member needs a relationship and has none: everyone but the young person with a condition. */
export function missingRelationship(member: {
  kind: MemberKind
  relationship?: string | null
  hasDisability: boolean
}): boolean {
  return !member.relationship && !isYoungWithCondition(member)
}

/**
 * Whether the young people with a condition fit the camp's ages today (GUEST_AGE, docs/spec.md 3.8): `in`
 * when one of them does (a brother or sister outside does not matter), `out` when none does, `unknown`
 * while there is none or a birth date is missing.
 */
export function guestAgeStatus(
  cards: { kind: MemberKind; birthDate: IsoDay | null; hasDisability: boolean }[],
  today: IsoDay = todayIso(),
): GuestAgeStatus {
  const guests = cards.filter(isYoungWithCondition)
  if (!guests.length || guests.some(card => !card.birthDate)) return 'unknown'
  const fits = guests.some(card => {
    const age = ageOn(card.birthDate!, today)
    return age >= GUEST_AGE.min && age <= GUEST_AGE.max
  })
  return fits ? 'in' : 'out'
}

/**
 * Who signs the release of a card (docs/spec.md 3.8): `holder` the account holder their own; `guardian` the holder
 * for a minor, or for an adult young person with a condition they represent; `self` anyone else of age, without an
 * account, by a code sent to their email.
 */
export type CardSigner = 'holder' | 'guardian' | 'self'
type SignerCard = { holder: boolean; birthDate: string | null; hasDisability: boolean; underGuardianship: boolean }
export function cardSigner(card: SignerCard, today: IsoDay = todayIso()): CardSigner {
  if (card.holder) return 'holder'
  if (!card.birthDate || ageOn(card.birthDate, today) < ADULT_AGE) return 'guardian'
  return card.underGuardianship && asksGuardianship(card, today) ? 'guardian' : 'self'
}

/** Whether the card asks about a guardian or support administrator: a young person with a condition, of age. */
export function asksGuardianship(
  card: { birthDate: string | null; hasDisability: boolean },
  today: IsoDay = todayIso(),
): boolean {
  return card.hasDisability && Boolean(card.birthDate) && ageOn(card.birthDate!, today) >= ADULT_AGE
}

/**
 * What the release still needs of a card filled in, in the words of the form: everyone's birthplace and codice
 * fiscale, and the email and phone of who signs their own without an account.
 */
export function releaseDataMissing(
  card: SignerCard & {
    birthPlace: string | null
    fiscalCode: string | null
    email: string | null
    phone: string | null
  },
): string[] {
  const alone = cardSigner(card) === 'self'
  return [
    !card.birthPlace && 'luogo di nascita',
    !card.fiscalCode && 'codice fiscale',
    alone && !card.email && 'email',
    alone && !card.phone && 'telefono',
  ].filter(missing => typeof missing === 'string')
}

/** A card without what everyone's says: empty, without the birth date or without a relationship. */
function isCardUnfilled(member: {
  firstName: string | null
  filledAt: Date | string | null
  kind: MemberKind
  birthDate: string | null
  relationship: string | null
  hasDisability: boolean
}): boolean {
  return isEmptyCard(member) || !member.birthDate || missingRelationship(member)
}

/** A card the family still has to fill in: unfilled, or without what the release needs. */
export function isCardToComplete(member: {
  firstName: string | null
  filledAt: Date | string | null
  kind: MemberKind
  birthDate: string | null
  relationship: string | null
  hasDisability: boolean
  userId: string | null
  birthPlace: string | null
  fiscalCode: string | null
  email: string | null
  phone: string | null
  underGuardianship: boolean
}) {
  return isCardUnfilled(member) || releaseDataMissing({ ...member, holder: member.userId !== null }).length > 0
}

/**
 * A card the family is asked to fill in, «Compila» rather than «Modifica»: still to complete, or with questions to
 * answer (the account holder's too, born filled at the registration). FamilyMemberCard says both.
 */
export function isCardToFill(card: { toComplete: boolean; questionsToAnswer: number }): boolean {
  return card.toComplete || card.questionsToAnswer > 0
}

/** Who the administration can make a referent of the family: an adult whose card the family filled in. */
export function canBeReferent(card: { kind: MemberKind; filledAt: Date | string | null }): boolean {
  return card.kind === 'adult' && !isEmptyCard(card)
}

/**
 * A member's name or, while the family has not filled in the card, what the card is: "Adulto 2",
 * numbered among the cards of its kind in `members` (the whole family, in its order).
 */
export function memberName(member: MemberRef, members: Pick<MemberRef, 'id' | 'kind'>[]): string {
  if (member.firstName) return fullName(member)
  const sameKind = members.filter(other => other.kind === member.kind)
  return `${enumLabel('memberKind', member.kind)} ${sameKind.findIndex(other => other.id === member.id) + 1}`
}

/** Initials for avatars: "MR". */
export function initials(person: { firstName: string; lastName: string } | null | undefined): string {
  if (!person) return ''
  return `${person.firstName.charAt(0)}${person.lastName.charAt(0)}`.toUpperCase()
}

/** "1 famiglia", "3 famiglie". */
/** "a, b o c". */
export function orList(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} o ${items.at(-1)}`
}

/** "a, b e c". */
export function andList(items: string[]): string {
  return new Intl.ListFormat(LOCALE, { type: 'conjunction' }).format(items)
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** «7 giorni», «24 ore»: how long the link of an access email lasts (LINK_VALIDITY_HOURS), for the texts that say it. */
export function linkValidity(purpose: TokenPurpose): string {
  const hours = LINK_VALIDITY_HOURS[purpose]
  return hours < 48 ? `${hours} ore` : `${hours / 24} giorni`
}

/** The town of a residence: "74024 Maruggio (TA)", what is missing left out. */
export function formatTown(residence: {
  postalCode: string | null
  city: string | null
  province: string | null
}): string {
  const { postalCode, city, province } = residence
  return [postalCode, city, province ? `(${province})` : null].filter(Boolean).join(' ')
}

/** "1 anno", "9 anni". */
export function formatAge(age: number): string {
  return age === 1 ? '1 anno' : `${age} anni`
}

/**
 * A filled card in one line: relationship, gender and age, «Genitore · Femmina · 41 anni», or what is missing. The young
 * person with a condition has no relationship: only the others. `withDay` adds the birth date.
 */
export function memberLine(
  member: { relationship: MemberRelationship | null; gender: MemberGender | null; birthDate: IsoDay | null },
  withDay = false,
): string {
  const parts = member.relationship ? [enumLabel('memberRelationship', member.relationship)] : []
  if (member.gender) parts.push(enumLabel('memberGender', member.gender))
  if (member.birthDate) {
    const age = formatAge(ageOn(member.birthDate))
    parts.push(withDay ? `${age} (${formatDay(member.birthDate)})` : age)
  } else parts.push('manca la data di nascita')
  return parts.join(' · ')
}

/** "9 e 14 anni", "1 anno", "12 anni, un’età da indicare": ages, youngest first; '' for none. */
export function formatAges(ages: (number | null)[]): string {
  const known = ages.filter((age): age is number => age !== null).sort((a, b) => a - b)
  const unknown = ages.length - known.length
  const parts: string[] = []
  if (known.length) {
    const last = known.at(-1)!
    parts.push(known.length === 1 ? formatAge(last) : `${known.slice(0, -1).join(', ')} e ${last} anni`)
  }
  if (unknown) parts.push(unknown === 1 ? 'un’età da indicare' : `${unknown} età da indicare`)
  return parts.join(', ')
}

const numberFormatter = new Intl.NumberFormat(LOCALE)

export function formatNumber(value: number): string {
  return numberFormatter.format(value)
}

/** What every upload says of a file over its limit: «Il file supera 15 MB». */
export function fileTooBig(maxBytes: number): string {
  return `Il file supera ${formatBytes(maxBytes)}`
}

/** "1,2 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024)
    return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }).format(bytes / 1024)} KB`
  return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} MB`
}
