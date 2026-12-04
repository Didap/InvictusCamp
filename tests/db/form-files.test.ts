// The file questions against a real database (point 4 of Nicola, 04/12/2026): a file chosen in the sheet of staff and
// v-team or in the card of a member becomes a personal document of the person (the category of the question, the
// question as its title); the answer is its id, checked when the form is saved (the person's own, of that question);
// the PDF of the sheet names the file; on the cards it is health data like the rest of the card.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it, vi } from 'vitest'
import {
  addFamilyMember,
  adminFamilyHealth,
  memberFileQuestion,
  ownFamilyMembers,
  removePersonalDocument,
  setHealthConsent,
  updateFamilyMember,
} from '../../server/domain/families'
import { addFileAnswer, fileQuestion } from '../../server/domain/form-files'
import { healthDocumentOfFile } from '../../server/domain/health-documents'
import { getForm, saveForm } from '../../server/domain/questionnaires'
import { removeStaffDocument, savedSheet } from '../../server/domain/staff'
import { saveStaffSheet, sheetVersion } from '../../server/domain/staff-form'
import { staffSheetPdf } from '../../server/domain/staff-sheet-pdf'
import { staffSheetDetail, staffSheetDocument } from '../../server/domain/staff-sheets'
import type { MemberInput } from '../../shared/schemas/families'
import { formSaveSchema } from '../../shared/schemas/questionnaires'
import { sheetModes, staffSheetFormSchema } from '../../shared/schemas/staff'
import type { FormAnswers, FormKey, FormQuestion } from '../../shared/types/forms'
import { copyOf } from '../../shared/utils/plain'
import { RELEASE_DATA, makeAdmin, makeFamily, makeFile, makeStaff, t, useTestDb } from './helpers'

// Drawn as it is, and what is drawn can be read.
vi.mock('../../server/domain/staff-sheet-pdf', { spy: true })

const db = useTestDb()
const uploadsDir = mkdtempSync(join(tmpdir(), 'invictus-form-files-'))
afterAll(() => rmSync(uploadsDir, { recursive: true, force: true }))

const HAS_IT: FormQuestion = { id: 'haccp', label: 'Hai l’attestato HACCP?', type: 'boolean', required: true }
const UPLOAD: FormQuestion = {
  id: 'haccpFile',
  label: 'Carica qui l’attestato HACCP di {nome}',
  type: 'file',
  document: 'certification',
  required: true,
  showIf: { match: 'all', rules: [{ question: 'haccp', op: 'is', values: ['true'] }] },
}

/** The administration adds the two questions to the first section of a form, as PUT /api/admin/forms/:key. */
async function withUpload(key: FormKey) {
  const admin = await makeAdmin(db)
  const form = await getForm(db, key)
  const sections = copyOf(form.content.sections)
  sections[0]!.questions.push(HAS_IT, UPLOAD)
  const values = formSaveSchema.parse({ key, revision: form.revision, sections, texts: {}, fields: {} })
  return saveForm(db, { values, actor: { userId: admin.id, ip: null } })
}

/** As the upload endpoints: the file stored for the person, then recorded as the document of the question. */
async function upload(input: { key: FormKey; userId: string; memberId?: string | null; title?: string }) {
  const question = fileQuestion(await getForm(db, input.key), UPLOAD.id)
  const file = await makeFile(db, {
    originalName: 'haccp.pdf',
    purpose: 'personal_document',
    ownerUserId: input.userId,
    uploadedBy: input.userId,
  })
  return addFileAnswer(db, {
    userId: input.userId,
    memberId: input.memberId,
    question,
    title: input.title ?? question.label,
    file,
    uploadedBy: input.userId,
  })
}

const documentOf = async (id: string) =>
  (await db.select().from(t.personalDocuments).where(eq(t.personalDocuments.id, id)))[0]

// ─── Staff and v-team ──────────────────────────────────────────────────────────────────────────────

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

/** As PUT /api/staff/sheet: the body through the schema of the form, then the save in a transaction. */
async function saveSheet(userId: string, answers: FormAnswers) {
  const [profile] = await db.select().from(t.staffProfiles).where(eq(t.staffProfiles.userId, userId))
  const form = await getForm(db, profile!.team)
  const parsed = staffSheetFormSchema(sheetModes(profile!.team, form.content)).parse({
    ...SHEET,
    answers: { ...ANSWERS, ...answers },
    consent: false,
    formRevision: form.revision,
    version: sheetVersion(profile!),
  })
  const { answers: given, consent, formRevision, version, ...sheet } = parsed
  const values = { sheet, answers: given, consent, formRevision, version }
  await db.transaction(tx => saveStaffSheet(tx, { userId, team: profile!.team, values, actor: { userId, ip: null } }))
  const [saved] = await db.select().from(t.staffProfiles).where(eq(t.staffProfiles.userId, userId))
  return saved!
}

describe('a file question in the sheet of the staff', () => {
  it('makes the file a document of the person: the category of the question, the question as title', async () => {
    await withUpload('staff')
    const { user } = await makeStaff(db)
    const uploaded = await upload({ key: 'staff', userId: user.id, title: UPLOAD.label })
    expect(uploaded.file).toMatchObject({ originalName: 'haccp.pdf', mimeType: 'application/pdf' })
    expect(await documentOf(uploaded.id)).toMatchObject({
      userId: user.id,
      familyMemberId: null,
      category: 'certification',
      title: 'Carica qui l’attestato HACCP di {nome}',
      formQuestion: 'haccpFile',
      fileId: uploaded.file.id,
    })
    // Only a file question of the form, out of the health data.
    const form = await getForm(db, 'staff')
    expect(() => fileQuestion(form, 'haccp')).toThrow(/Domanda non trovata/)
    expect(() => fileQuestion(form, 'nope')).toThrow(/Domanda non trovata/)
    const volunteer = await getForm(db, 'volunteer')
    expect(() => fileQuestion(volunteer, UPLOAD.id)).toThrow(/Domanda non trovata/)
  })

  it('keeps the answer, shows the file to the person and to the administration, names it in the PDF', async () => {
    await withUpload('staff')
    const { user } = await makeStaff(db)
    const uploaded = await upload({ key: 'staff', userId: user.id })
    const saved = await saveSheet(user.id, { haccp: true, haccpFile: uploaded.id })
    expect(saved.formAnswers).toMatchObject({ haccp: true, haccpFile: uploaded.id })

    expect((await savedSheet(db, saved)).files).toEqual({ [uploaded.id]: uploaded.file })
    const account = { firstName: 'Prova', lastName: 'Utente', email: user.email, phone: null }
    const detail = await staffSheetDetail(db, { profile: saved, account, accountStatus: 'active' })
    expect(detail.files).toEqual({ [uploaded.id]: uploaded.file })

    await staffSheetDocument(db, {
      userId: user.id,
      ctx: { appUrl: 'http://localhost:3080' },
      uploadsDir,
      actor: { userId: user.id, ip: null },
    })
    const { cards } = vi.mocked(staffSheetPdf).mock.lastCall![1]
    const fields = cards.flatMap(card => card.fields)
    expect(fields).toContainEqual(expect.objectContaining({ value: 'File caricato: haccp.pdf' }))
    expect(JSON.stringify(cards)).not.toContain(uploaded.id)
  })

  it('refuses the document of someone else, of another question, or not uploaded from the form', async () => {
    await withUpload('staff')
    const { user } = await makeStaff(db)
    const other = await makeStaff(db)
    const theirs = await upload({ key: 'staff', userId: other.user.id })
    await expect(saveSheet(user.id, { haccp: true, haccpFile: theirs.id })).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('«Carica qui l’attestato HACCP di {nome}»'),
    })

    // A document of the person, uploaded from Documenti: not the answer of a question.
    const file = await makeFile(db, { purpose: 'personal_document', ownerUserId: user.id })
    const [own] = await db
      .insert(t.personalDocuments)
      .values({ userId: user.id, category: 'certification', title: 'HACCP', fileId: file.id, uploadedBy: user.id })
      .returning()
    await expect(saveSheet(user.id, { haccp: true, haccpFile: own!.id })).rejects.toMatchObject({ statusCode: 400 })
    // Nor a document that is not there.
    await expect(saveSheet(user.id, { haccp: true, haccpFile: crypto.randomUUID() })).rejects.toMatchObject({
      statusCode: 400,
    })
    // Without «Sì» the question is not asked: nothing to check, nothing kept.
    expect((await saveSheet(user.id, { haccp: false, haccpFile: theirs.id })).formAnswers).not.toHaveProperty(
      'haccpFile',
    )
  })

  it('keeps the document while it is the answer: it changes from the sheet', async () => {
    await withUpload('staff')
    const { user } = await makeStaff(db)
    const first = await upload({ key: 'staff', userId: user.id })
    await saveSheet(user.id, { haccp: true, haccpFile: first.id })
    const remove = (documentId: string) =>
      db.transaction(tx => removeStaffDocument(tx, { userId: user.id, documentId }))
    await expect(remove(first.id)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('vai alla Scheda personale'),
    })

    // Another file in its place: the first one, kept among the documents, can go.
    const second = await upload({ key: 'staff', userId: user.id })
    await saveSheet(user.id, { haccp: true, haccpFile: second.id })
    await remove(first.id)
    expect(await documentOf(first.id)).toBeUndefined()
    expect(await documentOf(second.id)).toBeDefined()
    // Nobody else's.
    const other = await makeStaff(db)
    await expect(
      db.transaction(tx => removeStaffDocument(tx, { userId: other.user.id, documentId: second.id })),
    ).rejects.toMatchObject({ statusCode: 404 })
  })

  it('is no health document: the administration opens it without an audit', async () => {
    await withUpload('staff')
    const { user } = await makeStaff(db)
    const uploaded = await upload({ key: 'staff', userId: user.id })
    expect(await healthDocumentOfFile(db, uploaded.file.id)).toBeNull()
  })
})

// ─── Cards of the members ──────────────────────────────────────────────────────────────────────────

/** A young person without a condition: the card `youngWithoutCondition`. */
const child = (values: Partial<MemberInput> = {}): MemberInput => ({
  firstName: 'Matteo',
  lastName: 'Prova',
  birthDate: '2015-04-12',
  gender: 'male',
  relationship: 'sibling',
  kind: 'young',
  isReferent: false,
  ...RELEASE_DATA,
  ...values,
})
const withFile = (documentId: string): MemberInput['health'] => ({
  hasDisability: false,
  answers: { haccp: true, haccpFile: documentId },
})

async function familyWithConsent() {
  const { user, family } = await makeFamily(db, { formStatus: 'submitted', healthDataConsentAt: new Date() })
  await db
    .insert(t.familyMembers)
    .values({ familyId: family.id, firstName: 'Anna', lastName: 'Prova', relationship: 'parent', isReferent: true })
  return { user, family, actor: { userId: user.id, ip: null } }
}

describe('a file question in the card of a member', () => {
  it('takes a file only with the consent, for a card of the family, with the first name in its title', async () => {
    await withUpload('youngWithoutCondition')
    const { family } = await makeFamily(db, { formStatus: 'submitted' })
    const input = { form: 'youngWithoutCondition' as const, question: UPLOAD.id, name: 'Matteo' }
    await expect(memberFileQuestion(db, family.id, input)).rejects.toMatchObject({ statusCode: 403 })

    await db.update(t.families).set({ healthDataConsentAt: new Date() }).where(eq(t.families.id, family.id))
    const target = await memberFileQuestion(db, family.id, input)
    expect(target).toMatchObject({ title: 'Carica qui l’attestato HACCP di Matteo', memberId: null })
    expect(target.question.id).toBe(UPLOAD.id)

    const other = await familyWithConsent()
    const [theirs] = await db
      .insert(t.familyMembers)
      .values({ familyId: other.family.id, firstName: 'Luca', lastName: 'Altro', relationship: 'sibling' })
      .returning()
    await expect(memberFileQuestion(db, family.id, { ...input, memberId: theirs!.id })).rejects.toMatchObject({
      statusCode: 404,
    })
    await expect(memberFileQuestion(db, family.id, { ...input, form: 'adults' })).rejects.toMatchObject({
      statusCode: 404,
    })
  })

  it('gives the card being added the file uploaded before it, which the family and the administration see', async () => {
    await withUpload('youngWithoutCondition')
    const { user, family, actor } = await familyWithConsent()
    const uploaded = await upload({ key: 'youngWithoutCondition', userId: user.id, memberId: null })
    const member = await addFamilyMember(db, {
      familyId: family.id,
      member: child({ health: withFile(uploaded.id) }),
      actor,
    })
    expect(member.health?.answers).toMatchObject({ haccpFile: uploaded.id })
    expect(await documentOf(uploaded.id)).toMatchObject({ familyMemberId: member.id, category: 'certification' })

    expect((await ownFamilyMembers(db, family.id)).files).toEqual({ [uploaded.id]: uploaded.file })
    expect((await adminFamilyHealth(db, family.id)).files).toEqual({ [uploaded.id]: uploaded.file })
  })

  it('refuses the file of another card, and keeps the file of the card while it is the answer', async () => {
    await withUpload('youngWithoutCondition')
    const { user, family, actor } = await familyWithConsent()
    const first = await upload({ key: 'youngWithoutCondition', userId: user.id })
    const matteo = await addFamilyMember(db, {
      familyId: family.id,
      member: child({ health: withFile(first.id) }),
      actor,
    })
    const sara = await addFamilyMember(db, {
      familyId: family.id,
      member: child({
        firstName: 'Sara',
        gender: 'female',
        health: { hasDisability: false, answers: { haccp: false } },
      }),
      actor,
    })
    await expect(
      updateFamilyMember(db, {
        familyId: family.id,
        memberId: sara.id,
        member: child({ firstName: 'Sara', gender: 'female', health: withFile(first.id) }),
        actor,
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: '«Carica qui l’attestato HACCP di Sara»: il file non è più tra i tuoi documenti, caricalo di nuovo',
    })
    // Nor one of no card: only a card being added takes those.
    const loose = await upload({ key: 'youngWithoutCondition', userId: user.id })
    await expect(
      updateFamilyMember(db, {
        familyId: family.id,
        memberId: sara.id,
        member: child({ firstName: 'Sara', gender: 'female', health: withFile(loose.id) }),
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 400 })

    const remove = (documentId: string) =>
      db.transaction(tx => removePersonalDocument(tx, { userId: user.id, documentId }))
    await expect(remove(first.id)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('nella scheda di Matteo'),
    })
    // Taken out of the card (with «No» the question is not asked), the file can go.
    await updateFamilyMember(db, {
      familyId: family.id,
      memberId: matteo.id,
      member: child({ health: { hasDisability: false, answers: { haccp: false } } }),
      actor,
    })
    await remove(first.id)
    expect(await documentOf(first.id)).toBeUndefined()
  })

  it('is health data: the administration opening it is audited, withdrawing the consent deletes it', async () => {
    await withUpload('youngWithoutCondition')
    const { user, family, actor } = await familyWithConsent()
    const uploaded = await upload({ key: 'youngWithoutCondition', userId: user.id })
    await addFamilyMember(db, { familyId: family.id, member: child({ health: withFile(uploaded.id) }), actor })
    expect(await healthDocumentOfFile(db, uploaded.file.id)).toMatchObject({ id: uploaded.id, ownerUserId: user.id })
    expect((await ownFamilyMembers(db, family.id)).healthDocuments).toBe(1)

    const withdrawn = await setHealthConsent(db, { familyId: family.id, given: false, actor })
    expect(withdrawn).toMatchObject({ cleared: 1, documentsRemoved: 1 })
    expect(await documentOf(uploaded.id)).toBeUndefined()
  })
})
