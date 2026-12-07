// The personal sheet of staff and v-team against a real database (docs/spec.md 3.4): the form of each team, built by the
// administration; saved and read back, audited by the names of what changed; asked for by the home until complete; the
// health answers under the consent; once complete, its PDF to sign, made again when the data changes.
import { SYSTEM } from '../../server/domain/admin-areas'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, eq, isNull } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { canteenOf } from '../../server/domain/canteen'
import { getForm, saveForm } from '../../server/domain/questionnaires'
import { assignDocument, documentDetail, listDocuments, setDocumentArchived } from '../../server/domain/signatures'
import { myStaffSheet, savedSheet, setStaffTeam, sheetSignature, staffHome } from '../../server/domain/staff'
import { saveStaffSheet, sheetVersion, staffHealthDetail, withdrawHealth } from '../../server/domain/staff-form'
import { staffSheetPdf } from '../../server/domain/staff-sheet-pdf'
import { staffSheetDetail, staffSheetDocument } from '../../server/domain/staff-sheets'
import { formSaveSchema } from '../../shared/schemas/questionnaires'
import { sheetModes, staffSheetFormSchema } from '../../shared/schemas/staff'
import type { FormAnswers, FormQuestion, FormSection } from '../../shared/types/forms'
import type { StaffTeam } from '../../shared/utils/constants'
import { OTHER, formQuestions } from '../../shared/utils/forms'
import { copyOf } from '../../shared/utils/plain'
import { makeAdmin, makeSession, makeStaff, t, useTestDb } from './helpers'

// Drawn as it is, and what is drawn can be read.
vi.mock('../../server/domain/staff-sheet-pdf', { spy: true })

const db = useTestDb()
const uploadsDir = mkdtempSync(join(tmpdir(), 'invictus-staff-sheet-'))
const ctx = { appUrl: 'http://localhost:3080' }
afterAll(() => rmSync(uploadsDir, { recursive: true, force: true }))

const SHEET = {
  birthDate: '1985-12-10',
  birthPlace: 'Roma',
  fiscalCode: 'RSSMRA85T10A562S',
  address: 'Via dei Mille 4',
  city: 'Maruggio',
  postalCode: '74020',
  province: '',
  region: 'Puglia',
}
const ANSWERS: FormAnswers = { shirtSize: 'L', contractType: 'vat_number' }
const HEALTH: FormAnswers = {
  allergies: ['gluten', `${OTHER}Fragole`],
  diet: 'vegetarian',
  nonFoodAllergies: ['cat_hair'],
  otherInfo: ' Daltonismo ',
}

const auditOf = (action: string) =>
  db.select({ data: t.auditLog.data }).from(t.auditLog).where(eq(t.auditLog.action, action))

async function person(team: StaffTeam = 'staff', status: Parameters<typeof makeStaff>[1] = 'approved') {
  const { user } = await makeStaff(db, status)
  await db.update(t.staffProfiles).set({ team }).where(eq(t.staffProfiles.userId, user.id))
  return { user, actor: { userId: user.id, ip: null } }
}
const rowOf = async (userId: string) =>
  (await db.select().from(t.staffProfiles).where(eq(t.staffProfiles.userId, userId)))[0]!

/** As PUT /api/staff/sheet: the body through the schema of the form, then the save in a transaction. */
async function save(
  userId: string,
  body: { sheet?: object; answers?: FormAnswers; consent?: boolean; formRevision?: number; version?: string } = {},
) {
  const profile = await rowOf(userId)
  const { team } = profile
  const form = await getForm(db, team)
  const parsed = staffSheetFormSchema(sheetModes(team, form.content)).parse({
    ...SHEET,
    ...body.sheet,
    answers: body.answers ?? ANSWERS,
    consent: body.consent ?? false,
    formRevision: body.formRevision ?? form.revision,
    version: body.version ?? sheetVersion(profile),
  })
  const { answers, consent, formRevision, version, ...sheet } = parsed
  const values = { sheet, answers, consent, formRevision, version }
  await db.transaction(tx => saveStaffSheet(tx, { userId, team, values, actor: { userId, ip: null } }))
  return savedSheet(db, await rowOf(userId))
}
const prepare = (userId: string) => staffSheetDocument(db, { userId, ctx, uploadsDir, actor: { userId, ip: null } })

/** The administration changes a form, as PUT /api/admin/forms/:key. */
async function change(
  key: StaffTeam,
  edit: (sections: FormSection[]) => void,
  fields: Record<string, 'required' | 'optional' | 'off'> = {},
) {
  const admin = await makeAdmin(db)
  const form = await getForm(db, key)
  const sections = copyOf(form.content.sections)
  edit(sections)
  const values = formSaveSchema.parse({ key, revision: form.revision, sections, texts: {}, fields })
  return saveForm(db, { values, actor: { userId: admin.id, ip: null } })
}
const text = (id: string, more: Partial<FormQuestion> = {}): FormQuestion => ({ id, label: id, type: 'text', ...more })

describe('staff personal sheet', () => {
  it('saves the sheet, audits what changed without the values, and the home stops asking', async () => {
    const { user } = await person()
    expect((await staffHome(db, await rowOf(user.id))).sheetMissing).toEqual([
      'Data di nascita',
      'Luogo di nascita',
      'Codice fiscale',
      'Via e numero civico',
      'Città',
      'CAP',
      'Regione',
      'Taglia della maglietta',
      'Formula contrattuale',
    ])

    const saved = await save(user.id)
    expect(saved.sheet).toMatchObject({ fiscalCode: 'RSSMRA85T10A562S', province: null })
    expect(saved).toMatchObject({ answers: ANSWERS, missing: [], health: { answers: {}, consentAt: null } })
    const read = await myStaffSheet(db, user, await rowOf(user.id))
    expect(read).toMatchObject({ ...saved, team: 'staff', account: { email: user.email } })
    expect(read.form.sections.map(section => section.id)).toEqual(['collaboration', 'health'])
    expect((await staffHome(db, await rowOf(user.id))).sheetMissing).toEqual([])

    // Saving the same values writes nothing; a new size is one name in the audit, never its value.
    await save(user.id)
    await save(user.id, { answers: { ...ANSWERS, shirtSize: 'XL' } })
    const audits = await auditOf('staff.sheet')
    expect(audits).toHaveLength(2)
    expect(audits.map(audit => audit.data)).toContainEqual({ fields: ['shirtSize'] })
    expect(JSON.stringify(audits)).not.toContain('RSSMRA85T10A562S')
    // The columns other parts of the app know keep the answers they had.
    expect(await rowOf(user.id)).toMatchObject({ shirtSize: 'XL', contractType: 'vat_number', formAnswers: {} })
  })

  it('refuses what is missing or wrong, and the answers to a form that changed meanwhile', async () => {
    const { user } = await person()
    await expect(save(user.id, { answers: { shirtSize: 'L' } })).rejects.toMatchObject({
      statusCode: 400,
      data: { missing: ['contractType'] },
    })
    await expect(save(user.id, { answers: { ...ANSWERS, shirtSize: 'XXXXL' } })).rejects.toMatchObject({
      statusCode: 400,
    })
    // What the database cannot hold is left out.
    expect((await save(user.id, { sheet: { birthPlace: 'Ro\u0000ma' } })).sheet.birthPlace).toBe('Roma')
    const { revision } = await change('staff', sections => sections[0]!.questions.push(text('q1')))
    expect((await save(user.id, { answers: { ...ANSWERS, q1: 'a\u0000b\ud800' } })).answers.q1).toBe('ab')
    await expect(save(user.id, { formRevision: 0 })).rejects.toMatchObject({
      statusCode: 409,
      data: { reason: 'form_changed' },
    })
    await save(user.id, { formRevision: revision })
  })

  it('refuses to write over what was saved since the page was opened', async () => {
    const { user, actor } = await person()
    await save(user.id)
    // Two windows: the first saves its health data, the second, opened before, does not delete it.
    const open = sheetVersion(await rowOf(user.id))
    await save(user.id, { answers: { ...ANSWERS, ...HEALTH }, consent: true })
    const conflict = { statusCode: 409, data: { reason: 'sheet_changed' } }
    await expect(save(user.id, { version: open })).rejects.toMatchObject(conflict)
    expect((await rowOf(user.id)).usefulInfo).toMatchObject({ allergies: ['gluten'] })
    // The consent withdrawn in one: the other reads the sheet again.
    const withConsent = sheetVersion(await rowOf(user.id))
    await withdrawHealth(db, { userId: user.id, actor: { userId: user.id } })
    const answers = { ...ANSWERS, ...HEALTH }
    await expect(save(user.id, { answers, version: withConsent })).rejects.toMatchObject(conflict)
    // Moved to the other team, whose form may have the same revision.
    const asStaff = sheetVersion(await rowOf(user.id))
    await setStaffTeam(db, { userId: user.id, team: 'volunteer', actor })
    await expect(save(user.id, { answers: { shirtSize: 'L' }, version: asStaff })).rejects.toMatchObject(conflict)
    // What the administration does to the profile is not the sheet's.
    const now = sheetVersion(await rowOf(user.id))
    await db.update(t.staffProfiles).set({ reviewNotes: 'x' }).where(eq(t.staffProfiles.userId, user.id))
    await save(user.id, { answers: { shirtSize: 'L' }, version: now })
  })

  it('has a form for each team: what is asked of one is not of the other', async () => {
    const staff = await person('staff')
    const volunteer = await person('volunteer')
    await change('staff', sections => sections[0]!.questions.push(text('why', { required: true })))
    await change(
      'volunteer',
      sections => {
        // The size can be taken out: the canteen's questions cannot.
        sections[0]!.questions = [
          { id: 'driver', label: 'Hai la patente?', type: 'boolean', required: true },
          text('car', {
            label: 'Quale auto?',
            required: true,
            showIf: { match: 'all', rules: [{ question: 'driver', op: 'is', values: ['true'] }] },
          }),
        ]
      },
      { fiscalCode: 'off', residence: 'optional', birthPlace: 'optional' },
    )
    expect((await staffHome(db, await rowOf(volunteer.user.id))).sheetMissing).toEqual([
      'Data di nascita',
      'Hai la patente?',
    ])
    const saved = await save(volunteer.user.id, {
      sheet: { fiscalCode: 'x', address: '', city: '', postalCode: '', region: undefined, birthPlace: ' ' },
      answers: { driver: true, car: ' Panda ', shirtSize: 'L', contractType: 'occasional' },
    })
    expect(saved.sheet).toMatchObject({ birthDate: '1985-12-10', birthPlace: null, fiscalCode: null, region: null })
    expect(saved).toMatchObject({ answers: { driver: true, car: 'Panda' }, missing: [] })
    expect(await rowOf(volunteer.user.id)).toMatchObject({
      shirtSize: null,
      contractType: null,
      formAnswers: { driver: true, car: 'Panda' },
    })
    await expect(save(volunteer.user.id, { answers: { driver: true } })).rejects.toMatchObject({ statusCode: 400 })
    await save(volunteer.user.id, { answers: { driver: false } })

    // The staff answer theirs.
    await expect(save(staff.user.id)).rejects.toMatchObject({ data: { missing: ['why'] } })
    expect((await save(staff.user.id, { answers: { ...ANSWERS, why: 'x' } })).missing).toEqual([])
  })

  it('keeps the canteen questions and the health section in the form', async () => {
    const without = (id: string) => (sections: FormSection[]) => {
      for (const section of sections) section.questions = section.questions.filter(question => question.id !== id)
    }
    await expect(change('volunteer', without('allergies'))).rejects.toMatchObject({ statusCode: 400 })
    await expect(change('volunteer', without('diet'))).rejects.toMatchObject({ statusCode: 400 })
    await change('volunteer', without('nonFoodAllergies'))
    // Not before the others, nor without it.
    await expect(change('staff', sections => void sections.reverse())).rejects.toThrow()
    await expect(change('staff', sections => void sections.pop())).rejects.toThrow()
    // No question goes from the health data to the others, or the other way round.
    await expect(
      change('staff', sections => void sections[0]!.questions.push(sections[1]!.questions.pop()!)),
    ).rejects.toMatchObject({ statusCode: 400 })
    await expect(
      change('staff', sections => void sections[1]!.questions.push(sections[0]!.questions.shift()!)),
    ).rejects.toMatchObject({ statusCode: 400 })
    // Not even in two saves: taken out, it can only come back among the health ones.
    await change('staff', sections => sections[1]!.questions.push(text('h0')))
    const taken = formQuestions((await getForm(db, 'staff')).content.sections).find(({ id }) => id === 'h0')!
    await change('staff', without('h0'))
    await expect(change('staff', sections => sections[0]!.questions.push(taken))).rejects.toMatchObject({
      statusCode: 400,
    })
    await change('staff', sections => sections[1]!.questions.push(taken))
    // A kind the code does not understand is put back, with its options.
    const back = await change('staff', sections => {
      const size = sections[0]!.questions.find(({ id }) => id === 'shirtSize')!
      size.type = 'text'
    })
    const size = formQuestions(back.content.sections).find(({ id }) => id === 'shirtSize')!
    expect(size).toMatchObject({ type: 'select', options: [{ id: 'XS' }, ...Array(6).fill({})] })
    // Never required, whatever the editor sent, and always shown.
    const saved = await change('staff', sections => {
      sections[1]!.showIf = { match: 'all', rules: [{ question: 'shirtSize', op: 'answered' }] }
      for (const question of sections[1]!.questions) question.required = true
      sections[1]!.questions.push(text('h1', { required: true }))
    })
    expect(saved.content.sections[1]!.showIf).toBeUndefined()
    expect(saved.content.sections[1]!.questions.some(question => question.required)).toBe(false)
    // Conditions cannot read what is not asked.
    const byAge = (sections: FormSection[]) =>
      sections[0]!.questions.push(
        text('adults', { showIf: { match: 'all', rules: [{ question: '@age', op: 'atLeast', values: ['18'] }] } }),
      )
    await expect(change('volunteer', byAge, { birthDate: 'off' })).rejects.toThrow()
    await change('volunteer', byAge, { birthDate: 'optional' })
    // A field of the app has no mode of its own unless it can be chosen.
    expect(
      formSaveSchema.safeParse({ ...saved.content, key: 'staff', revision: 1, texts: {}, fields: { city: 'off' } })
        .success,
    ).toBe(false)
  })

  it('keeps the health answers under the consent, the consent of when it was given while nothing changes', async () => {
    const { user } = await person()
    const answers = { ...ANSWERS, ...HEALTH }
    await expect(save(user.id, { answers })).rejects.toMatchObject({ statusCode: 400 })
    expect((await rowOf(user.id)).shirtSize).toBeNull()
    const saved = await save(user.id, { answers, consent: true })
    expect(saved.health.consentAt).not.toBeNull()
    expect(saved.health.answers).toEqual({ ...HEALTH, otherInfo: 'Daltonismo' })
    // Where the canteen and the other parts of the app read them.
    expect(await rowOf(user.id)).toMatchObject({
      usefulInfo: { allergies: ['gluten'], diet: 'vegetarian', notes: 'Fragole' },
      nonFoodAllergies: { allergies: ['cat_hair'] },
      otherInfo: 'Daltonismo',
      healthAnswers: {},
    })
    expect((await auditOf('staff.useful_info')).at(-1)?.data).toEqual({
      fields: ['allergies', 'diet', 'nonFoodAllergies', 'otherInfo'],
    })
    expect(JSON.stringify(await auditOf('staff.useful_info'))).not.toContain('Daltonismo')

    // The same data again (as the sheet sends it at every save, the box empty): nothing written, the same consent.
    expect((await save(user.id, { answers })).health).toEqual(saved.health)
    expect(await auditOf('staff.useful_info')).toHaveLength(1)
    // Changed data needs the consent ticked again.
    await expect(save(user.id, { answers: { ...answers, otherInfo: 'Discalculia' } })).rejects.toMatchObject({
      statusCode: 400,
    })
    // A question of the administration's is under the same consent, in a column of its own.
    await change('staff', sections => sections[1]!.questions.push(text('h1')))
    const more = await save(user.id, { answers: { ...answers, h1: 'Asma' }, consent: true })
    expect(more.health.answers).toMatchObject({ h1: 'Asma' })
    expect(await rowOf(user.id)).toMatchObject({ healthAnswers: { h1: 'Asma' }, formAnswers: {} })
    expect(await staffHealthDetail(db, user.id)).toMatchObject({ answers: { h1: 'Asma', diet: 'vegetarian' } })

    // Saving none clears everything and withdraws the consent; so does asking for it.
    expect((await save(user.id)).health).toEqual({ answers: {}, consentAt: null })
    expect(await rowOf(user.id)).toMatchObject({ usefulInfo: null, nonFoodAllergies: null, healthAnswers: {} })
    expect((await auditOf('staff.useful_info')).at(-1)?.data).toMatchObject({ withdrawn: true })
    await save(user.id, { answers: { ...ANSWERS, h1: 'Asma' }, consent: true })
    await withdrawHealth(db, { userId: user.id, actor: { userId: user.id } })
    expect((await savedSheet(db, await rowOf(user.id))).health).toEqual({ answers: {}, consentAt: null })
    expect(await rowOf(user.id)).toMatchObject({ healthAnswers: {}, usefulInfoConsentAt: null, shirtSize: 'L' })
  })

  it('gives the canteen the needs of staff and v-team, also those the administration added', async () => {
    const session = await makeSession(db)
    const { user } = await person('volunteer')
    await db.insert(t.sessionStaff).values({ sessionId: session.id, userId: user.id, status: 'accepted' })
    await change('volunteer', sections => {
      const allergies = formQuestions(sections).find(question => question.id === 'allergies')!
      allergies.options!.push({ id: 'kiwi', label: 'Kiwi', canteen: 'senza kiwi' })
    })
    await save(user.id, {
      answers: { shirtSize: 'L', allergies: ['kiwi', 'milk', `${OTHER}Fragole`], otherInfo: 'Asma' },
      consent: true,
    })
    const { needs, notes } = await canteenOf(db, session.id)
    expect(needs.map(need => need.label).sort()).toEqual(['senza kiwi', 'senza lattosio'])
    expect(notes.map(note => note.text)).toEqual(['Fragole'])
  })

  it('prepares the PDF to sign once the sheet is complete, and makes it again when the data changes', async () => {
    const { user, actor } = await person()
    // Nothing filled in: nothing to sign.
    expect(await prepare(user.id)).toEqual([])
    expect(await sheetSignature(db, user.id)).toBeNull()

    await save(user.id)
    const [email] = await prepare(user.id)
    expect(email).toMatchObject({ template: 'signature.request', to: user.email })
    const [document] = await db.select().from(t.documents).where(eq(t.documents.staffUserId, user.id))
    expect(document).toMatchObject({
      title: `Scheda personale · ${user.firstName} ${user.lastName}`,
      category: 'other',
      familyId: null,
      archivedAt: null,
    })
    const signature = await sheetSignature(db, user.id)
    expect(signature).toMatchObject({ status: 'pending', signedAt: null })
    // The sheet is the person's own: never assigned to anyone else, never restored once replaced.
    await expect(
      assignDocument(db, ctx, { areas: SYSTEM, documentId: document!.id, target: { type: 'all_staff' }, actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
    expect(await documentDetail(db, document!.id, SYSTEM)).toMatchObject({
      generated: true,
      owner: 'staff',
      familyId: null,
      requests: [{ document: { generated: true } }],
    })

    // Nothing changed, or only the health data: nothing new.
    expect(await prepare(user.id)).toEqual([])
    await save(user.id, { answers: { ...ANSWERS, ...HEALTH }, consent: true })
    expect(await prepare(user.id)).toEqual([])
    // Nor when the administration changes words, or adds a question nobody answered.
    await change('staff', sections => {
      sections[0]!.title = 'Con noi'
      sections[0]!.questions[0]!.label = 'Che taglia porti?'
      sections[0]!.questions.push(text('q1', { label: 'Perché?' }))
    })
    expect(await prepare(user.id)).toEqual([])
    // An answer to it is in the PDF: to sign again.
    await save(user.id, { answers: { ...ANSWERS, ...HEALTH, q1: 'Mi piace' } })
    expect(await prepare(user.id)).toHaveLength(1)
    // Nor when it puts the questions in another order, stops asking one, or a field.
    await change('staff', sections => void sections[0]!.questions.reverse())
    await save(user.id, { answers: { ...ANSWERS, ...HEALTH, q1: 'Mi piace' } })
    expect(await prepare(user.id)).toEqual([])
    await change('staff', sections => void sections[0]!.questions.shift(), { birthPlace: 'off' })
    await save(user.id, { answers: { ...ANSWERS, ...HEALTH } })
    expect(await prepare(user.id)).toEqual([])

    // The phone of the account changes: a new PDF, the old one archived and its signature cancelled.
    const before = await sheetSignature(db, user.id)
    await db.update(t.users).set({ phone: '+39 333 000 1111' }).where(eq(t.users.id, user.id))
    expect(await prepare(user.id)).toHaveLength(1)
    for (const id of [signature!.id, before!.id]) {
      const [old] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.id, id))
      expect(old!.status).toBe('cancelled')
    }
    // Still the person's in «Liberatorie e schede personali»: from the document, since nobody is asked any more.
    expect((await listDocuments(db, {}, SYSTEM)).find(item => item.id === document!.id)).toMatchObject({
      owner: 'staff',
      audiences: [],
    })
    await expect(
      setDocumentArchived(db, { areas: SYSTEM, documentId: document!.id, archived: false, actor }),
    ).rejects.toMatchObject({
      statusCode: 409,
    })
    const inForce = await db
      .select()
      .from(t.documents)
      .where(and(eq(t.documents.staffUserId, user.id), isNull(t.documents.archivedAt)))
    expect(inForce).toHaveLength(1)
    // A required question added since: the sheet is to complete, its PDF stays until something is saved.
    await change('staff', sections => sections[0]!.questions.push(text('q2', { required: true })))
    const read = await myStaffSheet(db, user, await rowOf(user.id))
    expect(read.missing).toEqual(['q2'])
    expect(read.signature).toMatchObject({ status: 'pending' })
    // «Salva» in /account with nothing changed writes nothing new: what is signed stays.
    expect(await prepare(user.id)).toEqual([])
    expect(await sheetSignature(db, user.id)).toEqual(read.signature)
  })

  it('writes in the PDF what is asked and answered, in the words of the template, and no health data', async () => {
    const { user } = await person()
    await change(
      'staff',
      sections => {
        sections[0]!.title = 'Con noi'
        sections.splice(1, 0, { id: 'more', title: 'Esperienze', questions: [text('q1'), text('q2')] })
      },
      { birthPlace: 'off' },
    )
    await save(user.id, { answers: { ...ANSWERS, ...HEALTH, q1: 'Nuoto' }, consent: true })
    await prepare(user.id)
    const [title, drawn] = vi.mocked(staffSheetPdf).mock.lastCall!
    expect(title).toBe(`Scheda personale · ${user.firstName} ${user.lastName}`)
    expect(drawn).toEqual({
      name: `${user.firstName} ${user.lastName}`,
      team: 'staff',
      personal: [
        { label: 'Nome e cognome', value: `${user.firstName} ${user.lastName}` },
        { label: 'Data di nascita', value: '10 dicembre 1985' },
        { label: 'Codice fiscale', value: 'RSSMRA85T10A562S', look: 'code' },
        { label: 'Telefono', value: user.phone ?? 'Non indicato' },
        { label: 'Email', value: user.email, look: 'email' },
      ],
      cards: [
        {
          title: 'Residenza',
          fields: [
            { label: 'Via e numero civico', value: 'Via dei Mille 4' },
            { label: 'Città', value: '74020 Maruggio' },
            { label: 'Regione', value: 'Puglia' },
          ],
        },
        {
          title: 'Dati per la collaborazione',
          fields: [
            { label: 'Taglia della maglietta', value: 'L', look: 'pill' },
            { label: 'Formula contrattuale', value: 'Ho partita IVA' },
          ],
        },
        { title: 'Esperienze', fields: [{ label: 'q1', value: 'Nuoto' }] },
      ],
    })

    const volunteer = await person('volunteer')
    await save(volunteer.user.id, { answers: { shirtSize: 'M' } })
    await prepare(volunteer.user.id)
    const { team, cards } = vi.mocked(staffSheetPdf).mock.lastCall![1]
    expect(team).toBe('volunteer')
    expect(cards.at(-1)!.fields).toEqual([{ label: 'Taglia della maglietta', value: 'M', look: 'pill' }])
  })

  it('keeps in force a sheet whose form changed, when the person did not change the answers', async () => {
    const { user } = await person()
    const pet: FormQuestion = {
      id: 'pet',
      label: 'Animali',
      type: 'select',
      options: [
        { id: 'dog', label: 'Cane' },
        { id: 'cat', label: 'Gatto' },
      ],
    }
    await change('staff', sections => sections[0]!.questions.push(pet, { ...pet, id: 'other', label: 'Altri' }))
    await save(user.id, { answers: { ...ANSWERS, pet: 'dog', other: 'cat' } })
    expect(await prepare(user.id)).toHaveLength(1)
    const signature = await sheetSignature(db, user.id)

    // A choice that takes several answers now, an option taken out: the same answers, read with the new form.
    await change('staff', sections => {
      const of = (id: string) => formQuestions(sections).find(question => question.id === id)!
      of('pet').type = 'multiselect'
      of('other').options = [
        ...of('other').options!.filter(option => option.id !== 'cat'),
        { id: 'bird', label: 'Uccelli' },
      ]
    })
    await save(user.id, { answers: { ...ANSWERS, pet: ['dog'] } })
    expect(await prepare(user.id)).toEqual([])
    expect(await sheetSignature(db, user.id)).toEqual(signature)

    // A change of theirs makes it again.
    await save(user.id, { answers: { ...ANSWERS, pet: ['dog', 'cat'] } })
    expect(await prepare(user.id)).toHaveLength(1)
  })

  it('keeps in force the sheets signed before the forms: the digest has the same shape', async () => {
    const { user } = await person()
    await save(user.id)
    await prepare(user.id)
    const [document] = await db.select().from(t.documents).where(eq(t.documents.staffUserId, user.id))
    const { firstName, lastName, email, phone } = user
    const asBefore = {
      account: { firstName, lastName, email, phone },
      sheet: { ...SHEET, province: undefined, region: undefined, shirtSize: undefined, contractType: undefined },
    }
    const { birthDate, birthPlace, fiscalCode, address, city, postalCode } = asBefore.sheet
    const digest = createHash('sha256')
      .update(
        JSON.stringify({
          account: asBefore.account,
          sheet: {
            birthDate,
            birthPlace,
            fiscalCode,
            address,
            city,
            postalCode,
            region: 'Puglia',
            province: null,
            shirtSize: 'L',
            contractType: 'vat_number',
          },
        }),
      )
      .digest('hex')
    expect(document!.sourceDigest).toBe(digest)
  })

  it('moves a person to the sheet of the other team, saying beforehand what follows, as the server does', async () => {
    const { user, actor } = await person()
    await change('staff', sections => sections[0]!.questions.push(text('why')))
    await save(user.id, { answers: { ...ANSWERS, why: 'Mi piace' } })
    expect(await prepare(user.id)).toHaveLength(1)
    const detail = async () => {
      const { firstName, lastName, email, phone, status } = user
      return staffSheetDetail(db, {
        profile: await rowOf(user.id),
        account: { firstName, lastName, email, phone },
        accountStatus: status,
      })
    }
    // To the v-team: no formula, no question of the staff's. A new PDF to sign, and its email.
    expect((await detail()).move).toEqual({ missing: [], sendsSheet: true })
    await setStaffTeam(db, { userId: user.id, team: 'volunteer', actor })
    expect(await prepare(user.id)).toHaveLength(1)
    expect((await savedSheet(db, await rowOf(user.id))).answers).toEqual({ shirtSize: 'L' })
    // A save there does not lose what was answered in the other form.
    await save(user.id, { answers: { shirtSize: 'M' } })
    expect(await rowOf(user.id)).toMatchObject({ shirtSize: 'M', formAnswers: { why: 'Mi piace' } })
    // Back to the staff: the formula is still to choose, the PDF goes and nothing is sent.
    expect((await detail()).move).toEqual({ missing: ['Formula contrattuale'], sendsSheet: false })
    await setStaffTeam(db, { userId: user.id, team: 'staff', actor })
    expect(await prepare(user.id)).toEqual([])
    expect(await sheetSignature(db, user.id)).toBeNull()
    expect((await detail()).answers).toEqual({ shirtSize: 'M', why: 'Mi piace' })
  })

  it('asks no signature before the approval', async () => {
    const { user } = await person('staff', 'applied')
    await save(user.id)
    expect(await prepare(user.id)).toEqual([])
    expect(await db.$count(t.documents, eq(t.documents.staffUserId, user.id))).toBe(0)
  })
})
