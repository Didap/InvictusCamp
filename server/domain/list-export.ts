// The lists of the administration as files to keep or send (docs/spec.md 3.4, 5): the families of /admin/famiglie and
// the people of /admin/staff and /admin/v-team, with the filters of the page, as «Excel» (a CSV with semicolons and
// a BOM, which Excel in Italian opens as it is) or as a PDF on the Fondazione's paper, one block for each family or
// person. Contacts only: never health details, the «Valutazione» or internal notes. Explicit imports only.
import { eq } from 'drizzle-orm'
import type { ReleaseBlock, ReleaseRun } from '../../shared/content/release'
import { MEMBERS_FILTER_MAX, type AdminFamilyListQuery } from '../../shared/schemas/families'
import { STAFF_AGE_FILTERS, type StaffListFilters } from '../../shared/schemas/staff'
import { enumLabel, type StaffTeam } from '../../shared/utils/constants'
import { todayIso, type IsoDay } from '../../shared/utils/dates'
import { formatAge, formatDateTime, formatDay, formatDayRange, fullName, plural } from '../../shared/utils/format'
import { TEAM_SLUG } from '../../shared/utils/routes'
import { availabilitySession, staffAge, staffListRows } from '../../shared/utils/staff-list'
import { campSessions } from '../db/schema'
import { toCsv } from './csv'
import type { DbOrTx } from './db'
import { documentPdf } from './document-pdf'
import { familiesForExport } from './families'
import { staffList } from './staff'
import { staffRoleOptions } from './staff-labels'

/** Over the footer of every page of the PDF: whoever receives the list reads it. */
const NOTICE = 'Dati personali: usali solo per lo scopo per cui li hai ricevuti.'

const runs = (text: string): ReleaseRun[] => [{ text, bold: false }]

/** A PDF list: one block for each family or person, a title with the name over a table, or what to say when empty. */
async function listPdf(
  kicker: string,
  name: string,
  subtitle: string,
  items: { title: string; rows: { label: string; value: string }[] }[],
  empty: string,
): Promise<Uint8Array> {
  const blocks: ReleaseBlock[] = items.length
    ? items.flatMap((item): ReleaseBlock[] => [
        { type: 'heading', level: 3, runs: runs(item.title) },
        { type: 'table', rows: item.rows },
      ])
    : [{ type: 'paragraph', runs: runs(empty), depth: 0, quote: false }]
  return documentPdf(`${kicker} · ${name}`, { kicker, name, subtitle, blocks, notice: NOTICE })
}

/** «12 famiglie al 4 dicembre 2026». */
const howMany = (count: number, one: string, many: string, today: IsoDay) =>
  `${plural(count, one, many)} al ${formatDay(today, 'long')}`

// ─── Families ───

export type FamilyExportRow = Awaited<ReturnType<typeof familiesForExport>>[number]

/** The families as Excel: contacts and the status of their data, never health details. */
export function familiesCsv(rows: FamilyExportRow[], today: IsoDay = todayIso()): { filename: string; csv: string } {
  const header = [
    'Famiglia',
    'Nome referente famiglia',
    'Cognome referente famiglia',
    'Email',
    'Telefono',
    'Indirizzo',
    'CAP',
    'Città',
    'Provincia',
    'Regione',
    'Componenti',
    'Dati della famiglia',
    'Confermati il',
    'Registrata il',
  ]
  const lines = rows.map(row => [
    row.name,
    row.firstName,
    row.lastName,
    row.email,
    row.phone,
    row.address,
    row.postalCode,
    row.city,
    row.province,
    row.region,
    row.memberCount,
    enumLabel('familyFormStatus', row.formStatus),
    formatDateTime(row.formSubmittedAt),
    formatDateTime(row.createdAt),
  ])
  return { filename: `famiglie-${today}.csv`, csv: toCsv([header, ...lines]) }
}

/**
 * The filters of the list in words, the name of the PDF: «Toscana», «Tutte le famiglie». Those on health data (how
 * many young people with a condition, their ages, the type) narrow the list but are never written: the file goes to
 * whoever asked for it.
 */
export function familyListName(query: AdminFamilyListQuery): string {
  const words = [
    query.region,
    query.province && `Provincia ${query.province}`,
    query.formStatus && `Dati ${enumLabel('familyFormStatus', query.formStatus).toLowerCase()}`,
    query.members &&
      (query.members === MEMBERS_FILTER_MAX
        ? `${query.members} o più componenti`
        : plural(query.members, 'componente', 'componenti')),
    query.q && `Ricerca «${query.q}»`,
  ].filter(Boolean)
  if (words.length) return words.join(' · ')
  return query.disability || query.condition || query.ageRange ? 'Famiglie selezionate' : 'Tutte le famiglie'
}

/** The table of a family in the PDF: who to call and where the family lives. */
export function familyRows(row: FamilyExportRow): { label: string; value: string }[] {
  const place = [row.city, row.province && `(${row.province})`].filter(Boolean).join(' ')
  return [
    { label: 'Referente famiglia', value: fullName(row) },
    { label: 'Telefono', value: row.phone || 'Non indicato' },
    { label: 'Email', value: row.email },
    { label: 'Città', value: place || 'Non indicata' },
    { label: 'Regione', value: row.region || 'Non indicata' },
    { label: 'Componenti', value: row.memberCount ? String(row.memberCount) : 'Non ancora indicati' },
  ]
}

export async function familiesPdf(
  rows: FamilyExportRow[],
  query: AdminFamilyListQuery,
  today: IsoDay = todayIso(),
): Promise<{ filename: string; data: Uint8Array }> {
  return {
    filename: `famiglie-${today}.pdf`,
    data: await listPdf(
      'Elenco famiglie',
      familyListName(query),
      howMany(rows.length, 'famiglia', 'famiglie', today),
      rows.map(row => ({ title: row.name, rows: familyRows(row) })),
      'Nessuna famiglia con questi filtri.',
    ),
  }
}

// ─── Staff and v-team ───

/** A person of the list as the files show them: no «Valutazione», no notes. */
export interface StaffExportRow {
  firstName: string
  lastName: string
  email: string
  phone: string | null
  city: string | null
  age: number | null
  /** The names of their roles: «Educatore, Animatore». */
  roles: string
}

export interface StaffExport {
  team: StaffTeam
  /** The tab and the filters in words: «Staff approvato · Educatore». */
  name: string
  people: StaffExportRow[]
}

/** The people of a team the tab and the filters of the page leave (staffListRows), in its order. */
export async function staffForExport(
  db: DbOrTx,
  query: StaffListFilters & { team: StaffTeam },
  today: IsoDay = todayIso(),
): Promise<StaffExport> {
  const sessionId = query.tab === 'review' ? undefined : availabilitySession(query.availability)
  const [list, roles, [session]] = await Promise.all([
    staffList(db, { team: query.team, sessionId, today }),
    staffRoleOptions(db),
    sessionId
      ? db
          .select({ title: campSessions.title, startDate: campSessions.startDate, endDate: campSessions.endDate })
          .from(campSessions)
          .where(eq(campSessions.id, sessionId))
      : [],
  ])
  const roleName = new Map(roles.map(role => [role.id, role.name]))
  const tab = {
    review: 'Candidature da valutare',
    approved: `${enumLabel('staffTeam', query.team)} approvato`,
    all: 'Tutte le persone',
  }[query.tab]
  const availability =
    query.tab === 'review' || !query.availability
      ? null
      : query.availability === 'any'
        ? 'Disponibili per almeno una sessione'
        : query.availability === 'none'
          ? 'Senza disponibilità'
          : session && `Disponibili per ${session.title} (${formatDayRange(session.startDate, session.endDate)})`
  const name = [
    tab,
    query.role && roleName.get(query.role),
    STAFF_AGE_FILTERS.find(filter => filter.value === query.age)?.label,
    availability,
    query.q && `Ricerca «${query.q}»`,
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    team: query.team,
    name,
    people: staffListRows(list, query, today).map(person => ({
      firstName: person.firstName,
      lastName: person.lastName,
      email: person.email,
      phone: person.phone,
      city: person.city,
      age: staffAge(person, today),
      roles: person.roles.flatMap(id => roleName.get(id) ?? []).join(', '),
    })),
  }
}

export function staffCsv(list: StaffExport, today: IsoDay = todayIso()): { filename: string; csv: string } {
  const header = ['Nome', 'Cognome', 'Email', 'Telefono', 'Città', 'Età', 'Ruoli']
  const lines = list.people.map(person => [
    person.firstName,
    person.lastName,
    person.email,
    person.phone,
    person.city,
    person.age,
    person.roles,
  ])
  return { filename: `${TEAM_SLUG[list.team]}-${today}.csv`, csv: toCsv([header, ...lines]) }
}

/** The table of a person in the PDF. */
export function staffRows(person: StaffExportRow): { label: string; value: string }[] {
  return [
    { label: 'Email', value: person.email },
    { label: 'Telefono', value: person.phone || 'Non indicato' },
    { label: 'Città', value: person.city || 'Non indicata' },
    { label: 'Età', value: person.age === null ? 'Non indicata' : formatAge(person.age) },
    { label: 'Ruoli', value: person.roles || 'Non indicati' },
  ]
}

export async function staffPdf(
  list: StaffExport,
  today: IsoDay = todayIso(),
): Promise<{ filename: string; data: Uint8Array }> {
  return {
    filename: `${TEAM_SLUG[list.team]}-${today}.pdf`,
    data: await listPdf(
      `Elenco ${enumLabel('staffTeam', list.team).toLowerCase()}`,
      list.name,
      howMany(list.people.length, 'persona', 'persone', today),
      list.people.map(person => ({ title: fullName(person), rows: staffRows(person) })),
      'Nessuna persona con questi filtri.',
    ),
  }
}
