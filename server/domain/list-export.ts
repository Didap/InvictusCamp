// The lists of the administration as files to keep or send (docs/spec.md 3.4, 5): the families of /admin/famiglie and
// the people of /admin/staff and /admin/v-team, with the filters of the page, as «Excel» (a CSV with semicolons and
// a BOM, which Excel in Italian opens as it is) or as a PDF on the Fondazione's paper, one block for each family or
// person. Contacts only: never health details, the «Valutazione» or internal notes. Explicit imports only.
import type { ReleaseBlock, ReleaseRow } from '../../shared/content/release'
import { MEMBERS_FILTER_MAX, familyHealthFilter, type AdminFamilyListQuery } from '../../shared/schemas/families'
import { STAFF_AGE_FILTERS, type StaffListFilters } from '../../shared/schemas/staff'
import { enumLabel, type StaffTeam } from '../../shared/utils/constants'
import { todayIso, type IsoDay } from '../../shared/utils/dates'
import { formatAge, formatDateTime, formatDay, formatDayRange, fullName, plural } from '../../shared/utils/format'
import { TEAM_SLUG } from '../../shared/utils/routes'
import {
  appliedAvailability,
  availabilitySessionId,
  staffAge,
  staffListRows,
  trainingListRows,
} from '../../shared/utils/staff-list'
import { toCsv } from './csv'
import type { DbOrTx } from './db'
import { documentPdf, paragraph, plain } from './document-pdf'
import { familiesForExport } from './families'
import { findSession } from './sessions'
import { staffList, staffTrainingList } from './staff'
import { sheetFilterName } from './staff-form'
import { staffRoleOptions } from './staff-labels'

/** Over the footer of every page of the PDF: whoever receives the list reads it. */
const NOTICE = 'Dati personali: usali solo per lo scopo per cui li hai ricevuti.'

/**
 * A PDF list: how many there are on the day («12 famiglie al 4 dicembre 2026»), then a block for each family or person,
 * a title with the name over a table; when there is nobody, `empty` says so.
 */
async function listPdf(list: {
  kicker: string
  name: string
  /** What the list counts, one and many: «famiglia», «famiglie». */
  noun: [string, string]
  items: { title: string; rows: ReleaseRow[] }[]
  empty: string
  today: IsoDay
}): Promise<Uint8Array> {
  const { kicker, name, noun, items, today } = list
  const blocks: ReleaseBlock[] = items.length
    ? items.flatMap((item): ReleaseBlock[] => [
        { type: 'heading', level: 3, runs: plain(item.title) },
        { type: 'table', rows: item.rows },
      ])
    : [paragraph(list.empty)]
  const subtitle = `${plural(items.length, ...noun)} al ${formatDay(today, 'long')}`
  return documentPdf(`${kicker} · ${name}`, { kicker, name, subtitle, blocks, notice: NOTICE })
}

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

const STAY_NAME = { day: 'Diurne', residential: 'Residenziali', unknown: 'Residenza da verificare' } as const

/**
 * The filters of the list in words, the name of the PDF: «Toscana», «Tutte le famiglie». Those on health data (how
 * many young people with a condition, their ages, the type, an answer of their card) and the tags are never written, the file goes to whoever asked for it:
 * only «Famiglie selezionate» says the list is narrower than the other filters («Toscana · Famiglie selezionate»).
 */
export function familyListName(query: AdminFamilyListQuery): string {
  const words = [
    query.region,
    query.province && `Provincia ${query.province}`,
    query.formStatus && `Dati ${enumLabel('familyFormStatus', query.formStatus).toLowerCase()}`,
    query.stay && STAY_NAME[query.stay],
    query.members &&
      (query.members === MEMBERS_FILTER_MAX
        ? `${query.members} o più componenti`
        : plural(query.members, 'componente', 'componenti')),
    query.q && `Ricerca «${query.q}»`,
    (query.disability || query.ageRange || query.tag || familyHealthFilter(query)) && 'Famiglie selezionate',
  ].filter(Boolean)
  return words.join(' · ') || 'Tutte le famiglie'
}

/** The table of a family in the PDF: who to call and where the family lives. */
export function familyRows(row: FamilyExportRow): ReleaseRow[] {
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
    data: await listPdf({
      kicker: 'Elenco famiglie',
      name: familyListName(query),
      noun: ['famiglia', 'famiglie'],
      items: rows.map(row => ({ title: row.name, rows: familyRows(row) })),
      empty: 'Nessuna famiglia con questi filtri.',
      today,
    }),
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
  /** `training`: the training area's export, contacts only (docs/spec.md 3.18, §8). */
  view: 'full' | 'training'
  /** The tab and the filters in words: «Staff approvato · Educatore». */
  name: string
  people: StaffExportRow[]
}

/**
 * The people of a team the tab and the filters of the page leave (staffListRows; the «Risposta della scheda»
 * peopleAnswering), in its order.
 */
export async function staffForExport(
  db: DbOrTx,
  query: StaffListFilters & { team: StaffTeam },
  today: IsoDay = todayIso(),
  view: StaffExport['view'] = 'full',
): Promise<StaffExport> {
  const availability = appliedAvailability(query)
  const sessionId = availabilitySessionId(availability)
  const { team, question, answer } = query
  const sheet = question && answer ? { question, answer } : undefined
  const training = view === 'training'
  const [list, trainingList, roles, session, sheetName] = await Promise.all([
    training ? [] : staffList(db, { team, sessionId, today, sheet }),
    training ? staffTrainingList(db, { team, sheet }) : [],
    training ? [] : staffRoleOptions(db),
    sessionId ? findSession(db, sessionId) : null,
    sheet ? sheetFilterName(db, team, sheet) : null,
  ])
  const roleName = new Map(roles.map(role => [role.id, role.name]))
  const tab = {
    review: 'Candidature da valutare',
    approved: `${enumLabel('staffTeam', query.team)} approvato`,
    all: 'Tutte le persone',
  }[query.tab]
  const name = [
    tab,
    query.role && roleName.get(query.role),
    STAFF_AGE_FILTERS.find(filter => filter.value === query.age)?.label,
    availability === 'any'
      ? 'Disponibili per almeno una sessione'
      : availability === 'none'
        ? 'Senza disponibilità'
        : session && `Disponibili per ${session.title} (${formatDayRange(session.startDate, session.endDate)})`,
    sheetName,
    query.q && `Ricerca «${query.q}»`,
  ]
    .filter(Boolean)
    .join(' · ')
  if (training) {
    // Approved and inactive only, searched by name, email and phone: never on what the training area does not see.
    return {
      team,
      view,
      name,
      people: trainingListRows(trainingList, query).map(({ firstName, lastName, email, phone }) => ({
        firstName,
        lastName,
        email,
        phone,
        city: null,
        age: null,
        roles: '',
      })),
    }
  }
  return {
    team: query.team,
    view,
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
  const contacts = ['Nome', 'Cognome', 'Email', 'Telefono']
  const header = list.view === 'training' ? contacts : [...contacts, 'Città', 'Età', 'Ruoli']
  const lines = list.people.map(person =>
    [person.firstName, person.lastName, person.email, person.phone, person.city, person.age, person.roles].slice(
      0,
      header.length,
    ),
  )
  return { filename: `${TEAM_SLUG[list.team]}-${today}.csv`, csv: toCsv([header, ...lines]) }
}

/** The table of a person in the PDF. */
export function staffRows(person: StaffExportRow, view: StaffExport['view'] = 'full'): ReleaseRow[] {
  const contacts = [
    { label: 'Email', value: person.email },
    { label: 'Telefono', value: person.phone || 'Non indicato' },
  ]
  if (view === 'training') return contacts
  return [
    ...contacts,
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
    data: await listPdf({
      kicker: `Elenco ${enumLabel('staffTeam', list.team).toLowerCase()}`,
      name: list.name,
      noun: ['persona', 'persone'],
      items: list.people.map(person => ({ title: fullName(person), rows: staffRows(person, list.view) })),
      empty: 'Nessuna persona con questi filtri.',
      today,
    }),
  }
}
