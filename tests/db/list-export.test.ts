import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { familiesForExport } from '../../server/domain/families'
import {
  familiesCsv,
  familiesPdf,
  familyListName,
  familyRows,
  staffCsv,
  staffForExport,
  staffPdf,
  staffRows,
} from '../../server/domain/list-export'
import { adminFamilyListQuerySchema } from '../../shared/schemas/families'
import { staffExportQuerySchema } from '../../shared/schemas/staff'
import type { StaffStatus, StaffTeam } from '../../shared/utils/constants'
import { formatDayRange } from '../../shared/utils/format'
import { makeFamily, makeSession, makeStaff, t, useTestDb } from './helpers'

const db = useTestDb()
const TODAY = '2026-12-04'
const familyQuery = (values: Record<string, string> = {}) => adminFamilyListQuerySchema.parse(values)
const staffQuery = (values: Record<string, string>) => staffExportQuerySchema.parse(values)
/** Everything a file says, to look for what it must never say. */
const NEVER = /Descrizione riservata|autism|Arachidi|glutine|riservata|sanitaria|Leader|Valutazione/

describe('export of the families list', () => {
  it('keeps the filters of the list, without health details or notes', async () => {
    const rossi = await makeFamily(db, {
      name: 'Famiglia Rossi',
      city: 'Firenze',
      province: 'FI',
      region: 'Toscana',
      phone: '333 1234567',
      formStatus: 'submitted',
      adminNotes: 'Nota interna riservata',
    })
    await db.insert(t.familyMembers).values({
      familyId: rossi.family.id,
      firstName: 'Matteo',
      lastName: 'Rossi',
      birthDate: '2015-04-12',
      relationship: 'sibling',
      kind: 'young',
      hasDisability: true,
      disability: { conditions: ['autism'], notes: 'Descrizione riservata' },
      usefulInfo: { allergies: ['Arachidi'], diet: 'Senza glutine' },
      notes: 'Nota riservata sul componente',
    })
    await makeFamily(db, { name: 'Famiglia Verdi', city: 'Pisa', province: 'PI', region: 'Toscana' })
    await makeFamily(db, { name: 'Famiglia Bianchi', city: 'Bari', province: 'BA', region: 'Puglia' })

    const toscana = familyQuery({ region: 'Toscana' })
    const rows = await familiesForExport(db, toscana)
    expect(rows.map(row => row.name)).toEqual(['Famiglia Rossi', 'Famiglia Verdi'])
    // The filters on health data narrow the file too, and its order is the list's.
    const narrowed = await familiesForExport(db, familyQuery({ region: 'Toscana', condition: 'autism' }))
    expect(narrowed.map(row => row.name)).toEqual(['Famiglia Rossi'])
    const byCity = await familiesForExport(db, familyQuery({ sort: 'city', order: 'desc' }))
    expect(byCity.map(row => row.city)).toEqual(['Pisa', 'Firenze', 'Bari'])

    const { filename, csv } = familiesCsv(rows, TODAY)
    expect(filename).toBe('famiglie-2026-12-04.csv')
    expect(csv.split('\r\n')[1]).toMatch(/^Famiglia Rossi;Prova;Utente;.+;333 1234567;/)
    expect(csv).not.toContain('Bianchi')
    expect(familyRows(rows[0]!)).toEqual([
      { label: 'Referente famiglia', value: 'Prova Utente' },
      { label: 'Telefono', value: '333 1234567' },
      { label: 'Email', value: rossi.user.email },
      { label: 'Città', value: 'Firenze (FI)' },
      { label: 'Regione', value: 'Toscana' },
      { label: 'Componenti', value: '1' },
    ])
    expect(familyRows(rows[1]!)).toContainEqual({ label: 'Componenti', value: 'Non ancora indicati' })
    expect(JSON.stringify([rows, csv, rows.map(familyRows)])).not.toMatch(NEVER)
  })

  it('names the list by its filters, those on health data only as «Famiglie selezionate»', () => {
    expect(familyListName(familyQuery())).toBe('Tutte le famiglie')
    expect(familyListName(familyQuery({ region: 'Toscana' }))).toBe('Toscana')
    expect(
      familyListName(
        familyQuery({ region: 'Toscana', province: 'fi', formStatus: 'submitted', members: '6', q: 'rossi' }),
      ),
    ).toBe('Toscana · Provincia FI · Dati confermati · 6 o più componenti · Ricerca «rossi»')
    expect(familyListName(familyQuery({ members: '1' }))).toBe('1 componente')
    // Narrower than all the families of Toscana: it says so, never on what.
    expect(familyListName(familyQuery({ region: 'Toscana', condition: 'autism', ageRange: 'teens' }))).toBe(
      'Toscana · Famiglie selezionate',
    )
    expect(familyListName(familyQuery({ disability: 'many' }))).toBe('Famiglie selezionate')
  })

  it('makes a PDF of many pages, a block for each family', async () => {
    for (let at = 1; at <= 30; at++) {
      await makeFamily(db, { name: `Famiglia ${String(at).padStart(2, '0')}`, city: 'Lecce', region: 'Puglia' })
    }
    await makeFamily(db, { name: 'Famiglia Toscana', region: 'Toscana' })
    const query = familyQuery({ region: 'Puglia' })
    const { filename, data } = await familiesPdf(await familiesForExport(db, query), query, TODAY)
    expect(filename).toBe('famiglie-2026-12-04.pdf')
    const pdf = await PDFDocument.load(data)
    expect(pdf.getTitle()).toBe('Elenco famiglie · Puglia')
    expect(pdf.getPageCount()).toBeGreaterThan(5)
    // An empty list is a page that says so.
    const none = familyQuery({ region: 'Molise' })
    expect((await PDFDocument.load((await familiesPdf([], none, TODAY)).data)).getPageCount()).toBe(1)
  })
})

describe('export of the staff and v-team lists', () => {
  async function person(values: {
    firstName: string
    lastName: string
    status?: StaffStatus
    team?: StaffTeam
    roles?: string[]
    city?: string
    birthDate?: string
    appliedAt?: Date
  }) {
    const { user, profile } = await makeStaff(db, values.status ?? 'approved')
    await db
      .update(t.users)
      .set({ firstName: values.firstName, lastName: values.lastName, phone: '+39 333 1112223' })
      .where(eq(t.users.id, user.id))
    await db
      .update(t.staffProfiles)
      .set({
        team: values.team ?? 'staff',
        roles: values.roles ?? [],
        city: values.city ?? null,
        birthDate: values.birthDate ?? null,
        appliedAt: values.appliedAt ?? null,
      })
      .where(eq(t.staffProfiles.id, profile.id))
    return user
  }

  it('keeps the tab and the filters of the page, without the Valutazione, notes or health data', async () => {
    const [tag] = await db.select().from(t.staffTags).where(eq(t.staffTags.name, 'Leader'))
    const anna = await person({
      firstName: 'Anna',
      lastName: 'Bianchi',
      roles: ['coordinator', 'group_lead'],
      city: 'Taranto',
      birthDate: '1990-03-01',
    })
    await db
      .update(t.staffProfiles)
      .set({
        tags: [tag!.id],
        reviewNotes: 'Nota riservata della valutazione',
        usefulInfo: { allergies: ['Arachidi'] },
        otherInfo: 'Informazione sanitaria',
      })
      .where(eq(t.staffProfiles.userId, anna.id))
    await person({
      firstName: 'Luca',
      lastName: 'Rossi',
      roles: ['group_lead'],
      city: 'Forlì',
      birthDate: '2003-05-10',
    })
    await person({ firstName: 'Carla', lastName: 'Verdi', status: 'applied', appliedAt: new Date('2026-11-02') })
    await person({ firstName: 'Dario', lastName: 'Neri', status: 'applied', appliedAt: new Date('2026-11-01') })
    await person({ firstName: 'Elena', lastName: 'Gallo', team: 'volunteer' })
    const session = await makeSession(db)
    await db.insert(t.sessionAvailability).values({ sessionId: session.id, userId: anna.id })

    const list = (values: Record<string, string>) => staffForExport(db, staffQuery({ team: 'staff', ...values }), TODAY)
    const names = async (values: Record<string, string>) =>
      (await list(values)).people.map(row => `${row.firstName} ${row.lastName}`)

    const approved = await list({ tab: 'approved' })
    expect(approved.name).toBe('Staff approvato')
    expect(approved.people).toEqual([
      {
        firstName: 'Anna',
        lastName: 'Bianchi',
        email: anna.email,
        phone: '+39 333 1112223',
        city: 'Taranto',
        age: 36,
        roles: 'Coordinatore, Responsabile di gruppo',
      },
      expect.objectContaining({ firstName: 'Luca', age: 23, roles: 'Responsabile di gruppo' }),
    ])
    expect(staffRows(approved.people[0]!)).toEqual([
      { label: 'Email', value: anna.email },
      { label: 'Telefono', value: '+39 333 1112223' },
      { label: 'Città', value: 'Taranto' },
      { label: 'Età', value: '36 anni' },
      { label: 'Ruoli', value: 'Coordinatore, Responsabile di gruppo' },
    ])
    expect((await list({ tab: 'approved', role: 'coordinator' })).name).toBe('Staff approvato · Coordinatore')
    expect(await names({ tab: 'approved', role: 'coordinator' })).toEqual(['Anna Bianchi'])
    expect(await names({ tab: 'approved', age: 'under25' })).toEqual(['Luca Rossi'])
    expect(await names({ tab: 'approved', q: 'forli' })).toEqual(['Luca Rossi'])
    expect(await names({ tab: 'approved', availability: 'any' })).toEqual(['Anna Bianchi'])
    expect(await names({ tab: 'approved', availability: 'none' })).toEqual(['Luca Rossi'])
    const forSession = await list({ tab: 'approved', availability: session.id })
    expect(forSession.people.map(row => row.firstName)).toEqual(['Anna'])
    expect(forSession.name).toBe(
      `Staff approvato · Disponibili per Sessione di prova (${formatDayRange(session.startDate, session.endDate)})`,
    )
    await expect(list({ tab: 'approved', availability: randomUUID() })).rejects.toMatchObject({ statusCode: 404 })
    // Applications in the order they arrived: no availability yet, so that filter does not apply.
    expect(await names({ tab: 'review', availability: 'any' })).toEqual(['Dario Neri', 'Carla Verdi'])
    expect((await list({ tab: 'all' })).people).toHaveLength(4)

    const volunteers = await staffForExport(db, staffQuery({ team: 'volunteer' }), TODAY)
    expect(volunteers.name).toBe('Tutte le persone')
    expect(volunteers.people.map(row => row.firstName)).toEqual(['Elena'])
    expect(staffRows(volunteers.people[0]!)).toContainEqual({ label: 'Ruoli', value: 'Non indicati' })

    const { filename, csv } = staffCsv(approved, TODAY)
    expect(filename).toBe('staff-2026-12-04.csv')
    expect(csv.split('\r\n').slice(0, 2)).toEqual([
      '﻿Nome;Cognome;Email;Telefono;Città;Età;Ruoli',
      `Anna;Bianchi;${anna.email};'+39 333 1112223;Taranto;36;Coordinatore, Responsabile di gruppo`,
    ])
    expect(staffCsv(volunteers, TODAY).filename).toBe('v-team-2026-12-04.csv')
    expect(JSON.stringify([approved, csv, approved.people.map(staffRows)])).not.toMatch(NEVER)

    const pdf = await staffPdf(volunteers, TODAY)
    expect(pdf.filename).toBe('v-team-2026-12-04.pdf')
    expect((await PDFDocument.load(pdf.data)).getTitle()).toBe('Elenco v-team · Tutte le persone')
  })
})
