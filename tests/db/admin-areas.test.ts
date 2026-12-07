// The areas of the administration (docs/spec.md 3.18): what each area sees and does, record by record. The handlers
// declare their areas (tests/unit/admin-areas.test.ts); here the rules of server/domain/admin-areas.ts and the domain
// functions that take the areas.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  SYSTEM,
  adminOpensFile,
  communicationArea,
  emailsOfAreas,
  newDocumentArea,
  requireConvocationsOfAreas,
  requireStaffOfTeams,
  staffListAccess,
  type Areas,
} from '../../server/domain/admin-areas'
import {
  deleteDraft,
  getCommunication,
  listCommunications,
  saveDraft,
  updateDraft,
} from '../../server/domain/audiences'
import { sessionLodgingsOf } from '../../server/domain/lodgings'
import { createMessageTemplate, updateMessageTemplate } from '../../server/domain/message-templates'
import { getSessionDetail, staffCountsOf, transitionSession, updateSession } from '../../server/domain/sessions'
import { documentDetail, listDocuments, remindRequests, setDocumentArchived } from '../../server/domain/signatures'
import { sessionStaffData, staffDetail, staffTrainingDetail, staffTrainingList } from '../../server/domain/staff'
import { staffLabels } from '../../server/domain/staff-labels'
import { setStaffResource } from '../../server/domain/staff-resources'
import { ensureFirstAdmin, inviteUser, listUsers, setAdminAreas } from '../../server/domain/users'
import { signatureOtpEmail } from '../../server/emails/signatures'
import type { Audience } from '../../shared/types/domain'
import {
  makeAdmin,
  makeDocument,
  makeFamily,
  makeFile,
  makeSession,
  makeStaff,
  makeUser,
  overlapping,
  t,
  useTestDb,
} from './helpers'

const db = useTestDb()
const ctx = { appUrl: 'https://gestionale.test' }
const F: Areas = ['family']
const V: Areas = ['volunteer']
const T: Areas = ['training']
const actor = (userId: string) => ({ userId, ip: null })

/** A personal document of an account, with its file. */
async function personalDocument(userId: string, category: typeof t.personalDocuments.$inferInsert.category) {
  const file = await makeFile(db, { purpose: 'personal_document', ownerUserId: userId })
  await db.insert(t.personalDocuments).values({ userId, category, title: category, fileId: file.id })
  return file
}

describe('accounts of the administration', () => {
  it('an admin has at least one area, general alone; families and staff none', async () => {
    await expect(makeUser(db, { role: 'admin', adminAreas: [] })).rejects.toThrow()
    await expect(makeUser(db, { role: 'admin', adminAreas: ['general', 'family'] })).rejects.toThrow()
    await expect(makeUser(db, { role: 'family', adminAreas: ['family'] })).rejects.toThrow()
    await expect(makeUser(db, { role: 'admin', adminAreas: ['family', 'training'] })).resolves.toBeTruthy()
  })

  it('the first admin is of the general area, also when only admins of other areas are left', async () => {
    await makeAdmin(db, ['family'])
    const hash = async () => 'hash'
    expect(await ensureFirstAdmin(db, { email: 'primo@test.local', passwordHash: hash })).toBe('created')
    const [first] = await db.select().from(t.users).where(eq(t.users.email, 'primo@test.local'))
    expect(first!.adminAreas).toEqual(['general'])
    expect(await ensureFirstAdmin(db, { email: 'secondo@test.local', passwordHash: hash })).toBe('admin-exists')
  })

  it('an invited admin works in the areas chosen, the general one when none is', async () => {
    const by = await makeAdmin(db)
    const base = { role: 'admin' as const, firstName: 'Anna', lastName: 'Riva' }
    const { user: one } = await inviteUser(db, ctx, { ...base, email: 'a@test.local' }, actor(by.id))
    const { user: two } = await inviteUser(
      db,
      ctx,
      { ...base, email: 'b@test.local', adminAreas: ['training', 'family'] },
      actor(by.id),
    )
    expect(one.adminAreas).toEqual(['general'])
    expect(two.adminAreas).toEqual(['family', 'training'])
  })

  it('changing the areas never leaves no active admin of the general area, also two at once', async () => {
    const [a, b] = [await makeAdmin(db), await makeAdmin(db)]
    expect(await setAdminAreas(db, b.id, ['family', 'general'], actor(a.id))).toEqual(['general'])
    await expect(setAdminAreas(db, a.id, ['family'], actor(a.id))).resolves.toEqual(['family'])
    await expect(setAdminAreas(db, b.id, ['volunteer'], actor(b.id))).rejects.toMatchObject({ statusCode: 409 })
    const [audit] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'user.admin_areas')).limit(1)
    expect(audit?.data).toMatchObject({ from: ['general'], to: ['family'] })

    // Two general admins each take the area from the other: one passes, the other finds no general left.
    await setAdminAreas(db, a.id, ['general'], actor(b.id))
    const second = overlapping(
      db,
      tx => setAdminAreas(tx, a.id, ['family'], actor(b.id)),
      () => db.transaction(tx => setAdminAreas(tx, b.id, ['family'], actor(a.id))),
    )
    await expect(second).rejects.toMatchObject({ statusCode: 409 })
    expect(await db.$count(t.users, sql`'general' = any(${t.users.adminAreas})`)).toBe(1)
  })

  it('the other areas get only the names of their people, and only by id', async () => {
    const family = await makeFamily(db)
    const volunteer = await makeStaff(db, 'approved', { team: 'volunteer' })
    const candidate = await makeStaff(db, 'applied', { team: 'staff' })
    const ids = [family.user.id, volunteer.user.id, candidate.user.id]
    const query = { page: 1, pageSize: 25, ids }
    const names = async (areas: Areas) => (await listUsers(db, query, areas)).items.map(user => user.id)
    expect(await names(F)).toEqual([family.user.id])
    expect(await names(V)).toEqual([volunteer.user.id])
    expect(await names(T)).toEqual([volunteer.user.id])
    expect((await names(SYSTEM)).length).toBe(3)
    await expect(listUsers(db, { page: 1, pageSize: 25 }, F)).rejects.toMatchObject({ statusCode: 403 })
    await expect(listUsers(db, { ...query, q: 'Prova' }, V)).rejects.toMatchObject({ statusCode: 403 })
  })
})

describe('files (§7)', () => {
  it('opens to each area only its files; any other file only to the general area', async () => {
    const family = await makeFamily(db)
    const volunteer = await makeStaff(db, 'approved', { team: 'volunteer' })
    const staff = await makeStaff(db, 'approved', { team: 'staff' })
    const candidate = await makeStaff(db, 'applied', { team: 'volunteer' })
    const resource = await makeDocument(db, { area: 'family', visibility: 'family', staffResource: 'consult' })
    const [resourceFile] = await db.select().from(t.files).where(eq(t.files.id, resource.fileId!))
    const files = {
      familyHealth: await personalDocument(family.user.id, 'medical_certificate'),
      volunteerId: await personalDocument(volunteer.user.id, 'id_document'),
      volunteerDiagnosis: await personalDocument(volunteer.user.id, 'diagnosis'),
      volunteerOther: await personalDocument(volunteer.user.id, 'other'),
      staffCertificate: await personalDocument(staff.user.id, 'certification'),
      candidateCertificate: await personalDocument(candidate.user.id, 'certification'),
      volunteerCv: await makeFile(db, { purpose: 'cv', ownerUserId: volunteer.user.id }),
      staffCv: await makeFile(db, { purpose: 'cv', ownerUserId: staff.user.id }),
      photo: await makeFile(db, { purpose: 'lodging_photo' }),
      orphan: await makeFile(db, { purpose: 'document' }),
      resource: resourceFile!,
    }
    // Who opens it: Famiglie, V-team, Formazione. The general area opens them all.
    const table: Record<keyof typeof files, [boolean, boolean, boolean]> = {
      familyHealth: [true, false, false],
      volunteerId: [false, true, true],
      volunteerDiagnosis: [false, false, false],
      volunteerOther: [false, true, false],
      staffCertificate: [false, false, true],
      candidateCertificate: [false, true, false],
      volunteerCv: [false, true, false],
      staffCv: [false, false, false],
      photo: [true, true, false],
      orphan: [false, false, false],
      resource: [true, false, false],
    }
    for (const [name, expected] of Object.entries(table)) {
      const file = files[name as keyof typeof files]
      const opened = [
        await adminOpensFile(db, F, file),
        await adminOpensFile(db, V, file),
        await adminOpensFile(db, T, file),
      ]
      expect([name, ...opened]).toEqual([name, ...expected])
      expect(await adminOpensFile(db, SYSTEM, file)).toBe(true)
    }
  })
})

describe('resources (R4)', () => {
  it('the area of a new resource follows who sees it, or the area of who makes it', () => {
    expect(newDocumentArea(F, { visibility: 'family' })).toBe('family')
    expect(newDocumentArea(V, {})).toBe('volunteer')
    expect(newDocumentArea(SYSTEM, { visibility: 'both' })).toBe('general')
    expect(() => newDocumentArea(F, { visibility: 'staff' })).toThrow(expect.objectContaining({ statusCode: 403 }))
    expect(() => newDocumentArea(['family', 'volunteer'], {})).toThrow(expect.objectContaining({ statusCode: 400 }))
  })

  it('an area sees a resource of another with its people in, only their rows, and reminds only them', async () => {
    const admin = await makeAdmin(db)
    const volunteer = await makeStaff(db, 'approved', { team: 'volunteer' })
    const staff = await makeStaff(db, 'approved', { team: 'staff' })
    const both = await makeDocument(db, { title: 'Regolamento', requiresSignature: true })
    const other = await makeDocument(db, { title: 'Solo staff' })
    await db.insert(t.signatureRequests).values([
      { documentId: both.id, userId: volunteer.user.id },
      { documentId: both.id, userId: staff.user.id },
      { documentId: other.id, userId: staff.user.id },
    ])
    expect((await listDocuments(db, {}, V)).map(row => row.id)).toEqual([both.id])
    const detail = await documentDetail(db, both.id, V)
    expect(detail.requests.map(row => row.person.id)).toEqual([volunteer.user.id])
    await expect(documentDetail(db, other.id, V)).rejects.toMatchObject({ statusCode: 404 })
    await expect(
      setDocumentArchived(db, { documentId: both.id, archived: true, areas: V, actor: actor(admin.id) }),
    ).rejects.toMatchObject({ statusCode: 403 })
    const reminders = await remindRequests(db, ctx, { documentId: both.id, areas: V, actor: actor(admin.id) })
    expect(reminders.map(message => message.toUserId)).toEqual([volunteer.user.id])
    expect(await listDocuments(db, {}, F)).toEqual([])
  })

  it('V-team asks its people to accept a resource of its own', async () => {
    const admin = await makeAdmin(db, ['volunteer'])
    await makeStaff(db, 'approved', { team: 'volunteer' })
    await makeStaff(db, 'approved', { team: 'staff' })
    const resource = await makeDocument(db, { area: 'volunteer' })
    const { result } = await setStaffResource(db, {
      documentId: resource.id,
      visibility: 'volunteer',
      mode: 'accept',
      dryRun: true,
      ctx,
      areas: V,
      actor: actor(admin.id),
    })
    expect(result.asked?.recipients).toBe(1)
  })
})

describe('messages and templates (R5)', () => {
  it('a message takes the area of its recipients; only who wrote a draft, or the general area, changes it', async () => {
    const general = await makeAdmin(db)
    const family = await makeAdmin(db, ['family'])
    const session = await makeSession(db)
    const audience: Audience = { type: 'session_families', sessionId: session.id }
    const content = { subject: 'Arrivi', body: '<p>Ciao</p>', audience, sessionId: session.id }
    const id = await saveDraft(db, { ...content, author: { userId: general.id, areas: SYSTEM } })
    const [row] = await db.select().from(t.communications).where(eq(t.communications.id, id))
    expect(row!.area).toBe('family')
    const page = { page: 1, pageSize: 20 }
    expect((await listCommunications(db, page, F)).items.map(item => item.id)).toEqual([id])
    expect((await listCommunications(db, page, V)).items).toEqual([])
    const writer = { userId: family.id, areas: F }
    await expect(updateDraft(db, id, { ...content, author: writer })).rejects.toMatchObject({ statusCode: 403 })
    await expect(deleteDraft(db, id, writer)).rejects.toMatchObject({ statusCode: 403 })

    // The general area corrects a draft of Formazione: it stays Formazione's, to its author.
    const trainer = await makeAdmin(db, ['training'])
    const volunteer = await makeStaff(db, 'approved', { team: 'volunteer' })
    const toPerson = {
      subject: 'Corso',
      body: '<p>Corso</p>',
      audience: { type: 'users' as const, userIds: [volunteer.user.id] },
    }
    const draft = await saveDraft(db, { ...toPerson, author: { userId: trainer.id, areas: T } })
    await updateDraft(db, draft, { ...toPerson, author: { userId: general.id, areas: SYSTEM } })
    expect((await listCommunications(db, page, T)).items.map(item => item.id)).toEqual([draft])
  })

  it('the contacts of the Anagrafica are a number to the other areas, also once written to', async () => {
    const admin = await makeAdmin(db, ['family'])
    const [contact] = await db.insert(t.contacts).values({ kind: 'family', email: 'c@test.local' }).returning()
    const [message] = await db
      .insert(t.communications)
      .values({
        subject: 'S',
        body: 'B',
        audience: { type: 'contacts', kinds: ['family'], groupIds: [], contactIds: [] },
        area: 'family',
        sentAt: new Date(),
      })
      .returning()
    await db.insert(t.emailLog).values({
      toEmail: 'c@test.local',
      contactId: contact!.id,
      communicationId: message!.id,
      subject: 'S',
      status: 'sent',
      template: 'communication',
      area: 'family',
    })
    const detail = await getCommunication(db, message!.id, F)
    expect([detail.delivery.sent, detail.recipients]).toEqual([1, []])
    expect((await getCommunication(db, message!.id, SYSTEM)).recipients).toHaveLength(1)
    const seen = await db
      .select()
      .from(t.emailLog)
      .where(emailsOfAreas(F, admin.email, t.emailLog))
    expect(seen).toEqual([])
  })

  it('each area writes only to its people', async () => {
    const session = await makeSession(db)
    const volunteer = await makeStaff(db, 'approved', { team: 'volunteer' })
    const staff = await makeStaff(db, 'approved', { team: 'staff' })
    const [option] = await db.insert(t.trainingOptions).values({ title: 'HACCP' }).returning()
    const contacts = (kind: 'family' | 'volunteer'): Audience => ({
      type: 'contacts',
      kinds: [kind],
      groupIds: [],
      contactIds: [],
    })
    const refused = { statusCode: 403 }
    const v = { type: 'session_staff', sessionId: session.id, teams: ['volunteer'] } as const
    expect(await communicationArea(db, V, v)).toBe('volunteer')
    await expect(communicationArea(db, V, { type: 'session_staff', sessionId: session.id })).rejects.toMatchObject(
      refused,
    )
    await expect(communicationArea(db, F, { type: 'users', userIds: [volunteer.user.id] })).rejects.toMatchObject(
      refused,
    )
    const both = { type: 'users', userIds: [volunteer.user.id, staff.user.id] } as const
    expect(await communicationArea(db, T, both)).toBe('training')
    expect(await communicationArea(db, T, { type: 'training', optionId: option!.id })).toBe('training')
    expect(await communicationArea(db, F, contacts('family'))).toBe('family')
    await expect(communicationArea(db, F, contacts('volunteer'))).rejects.toMatchObject(refused)
    expect(await communicationArea(db, SYSTEM, { type: 'session_staff', sessionId: session.id })).toBe('general')
  })

  it('every area uses the templates; only their area, or the general one, changes them', async () => {
    const input = { name: 'Corso', subject: 'Corso', body: '<p>Corso</p>' }
    const training = await createMessageTemplate(db, input, T)
    const general = await createMessageTemplate(db, { ...input, name: 'Generale' }, SYSTEM)
    const [row] = await db.select().from(t.messageTemplates).where(eq(t.messageTemplates.id, training))
    expect(row!.area).toBe('training')
    await expect(updateMessageTemplate(db, general, input, T)).rejects.toMatchObject({ statusCode: 403 })
    await expect(updateMessageTemplate(db, training, input, T)).resolves.toBeUndefined()
    await expect(updateMessageTemplate(db, training, input, SYSTEM)).resolves.toBeUndefined()
  })
})

describe('emails (R6)', () => {
  it('the code to who signs without an account is of the families; each area reads its emails and its own', async () => {
    const code = signatureOtpEmail(ctx, {
      to: 'zia@test.local',
      toUserId: null,
      firstName: 'Lia',
      documentTitle: 'Liberatoria',
      code: '123456',
    })
    expect(code.area).toBe('family')
    const admin = await makeAdmin(db, ['volunteer'])
    const row = { subject: 'S', status: 'sent' as const, template: 'x' }
    await db.insert(t.emailLog).values([
      { ...row, toEmail: 'a@test.local', area: 'family' },
      { ...row, toEmail: 'b@test.local', area: 'volunteer' },
      { ...row, toEmail: admin.email, area: 'general' },
    ])
    const seen = await db
      .select({ toEmail: t.emailLog.toEmail })
      .from(t.emailLog)
      .where(emailsOfAreas(V, admin.email, t.emailLog))
    expect(seen.map(email => email.toEmail).sort()).toEqual([admin.email, 'b@test.local'].sort())
  })
})

describe('staff and v-team', () => {
  it('V-team works on its team, Formazione reads its view, the others nothing', async () => {
    const refused = expect.objectContaining({ statusCode: 403 })
    expect(staffListAccess(V)).toEqual({ access: 'full', team: 'volunteer' })
    expect(staffListAccess(V, 'volunteer')).toEqual({ access: 'full', team: 'volunteer' })
    expect(() => staffListAccess(V, 'staff')).toThrow(refused)
    expect(staffListAccess(['volunteer', 'training'], 'staff')).toEqual({ access: 'training', team: 'staff' })
    expect(staffListAccess(T)).toEqual({ access: 'training', team: undefined })
    expect(() => staffListAccess(F)).toThrow(refused)
    expect(staffListAccess(SYSTEM)).toEqual({ access: 'full', team: undefined })

    const staff = await makeStaff(db, 'applied', { team: 'staff' })
    const volunteer = await makeStaff(db, 'applied', { team: 'volunteer' })
    await expect(requireStaffOfTeams(db, V, [volunteer.user.id, staff.user.id])).rejects.toMatchObject({
      statusCode: 403,
    })
    await expect(requireStaffOfTeams(db, V, [volunteer.user.id])).resolves.toBeUndefined()
  })

  it('Formazione reads approved and inactive people, contacts only, no contract formula, health or other files', async () => {
    const approved = await makeStaff(db, 'approved', {
      team: 'staff',
      city: 'Lecce',
      reviewNotes: 'Note',
      contractType: 'occasional',
    })
    await makeStaff(db, 'applied', { team: 'staff' })
    const inactive = await makeStaff(db, 'inactive', { team: 'volunteer' })
    const list = await staffTrainingList(db, {})
    expect(list.map(person => person.userId).sort()).toEqual([approved.user.id, inactive.user.id].sort())
    expect(Object.keys(list[0]!).sort()).toEqual(
      ['accountStatus', 'email', 'firstName', 'lastName', 'phone', 'status', 'team', 'userId'].sort(),
    )
    for (const category of ['certification', 'id_document', 'medical_certificate', 'other'] as const) {
      await personalDocument(approved.user.id, category)
    }
    const detail = await staffTrainingDetail(db, approved.user.id)
    expect(detail.documents.map(d => d.category).sort()).toEqual(['certification', 'id_document'])
    expect(detail.sheet.answers).not.toHaveProperty('contractType')
    // Never said to be missing either, by its label.
    const unanswered = await makeStaff(db, 'approved', { team: 'staff' })
    const missing = (await staffTrainingDetail(db, unanswered.user.id)).sheet.missing
    expect(missing.length).toBeGreaterThan(0)
    expect(missing.join()).not.toMatch(/contrattual/i)
    expect(detail.sheet.form.sections.flatMap(s => s.questions.map(q => q.id))).not.toContain('contractType')
    for (const hidden of ['tags', 'reviewNotes', 'cv', 'roles', 'outcome', 'availability', 'convocations']) {
      expect(detail).not.toHaveProperty(hidden)
    }
  })

  it('V-team reads its people without the health part, and the roles of the v-team', async () => {
    const volunteer = await makeStaff(db, 'approved', { team: 'volunteer' })
    await personalDocument(volunteer.user.id, 'medical_certificate')
    await personalDocument(volunteer.user.id, 'id_document')
    const detail = await staffDetail(db, volunteer.user.id, V)
    expect(detail.documents.map(d => d.category)).toEqual(['id_document'])
    expect(detail.healthConsentAt).toBeNull()
    expect((await staffDetail(db, volunteer.user.id, SYSTEM)).documents).toHaveLength(2)
    const labels = await staffLabels(db, V)
    expect(new Set(labels.roles.map(role => role.team))).toEqual(new Set(['volunteer']))
  })

  it('V-team sees and touches only the convocations of the v-team', async () => {
    const session = await makeSession(db)
    const staff = await makeStaff(db, 'approved', { team: 'staff' })
    const volunteer = await makeStaff(db, 'approved', { team: 'volunteer' })
    const rows = await db
      .insert(t.sessionStaff)
      .values([
        { sessionId: session.id, userId: staff.user.id },
        { sessionId: session.id, userId: volunteer.user.id },
      ])
      .returning()
    const counts = await staffCountsOf(db, [session], V)
    expect(counts.get(session.id)).toMatchObject({ needed: 0, toSend: 1, open: 1, drafts: { staff: 0, volunteer: 1 } })
    const data = await sessionStaffData(db, session.id, V)
    expect(data.convocations.map(c => c.userId)).toEqual([volunteer.user.id])
    const ids = rows.map(row => row.id)
    await expect(requireConvocationsOfAreas(db, V, ids)).rejects.toMatchObject({ statusCode: 404 })
    await expect(requireConvocationsOfAreas(db, V, [rows[1]!.id])).resolves.toBeUndefined()
  })
})

describe('sessions (§4)', () => {
  const valuesOf = (session: typeof t.campSessions.$inferSelect) => ({
    title: session.title,
    description: session.description,
    location: session.location,
    startDate: session.startDate,
    endDate: session.endDate,
    familySlots: session.familySlots,
    staffNeeded: session.staffNeeded,
    responseDeadline: session.responseDeadline,
    contractDocumentId: session.contractDocumentId,
    notes: session.notes,
  })

  it('Famiglie changes places, deadline and notes; another field is refused and nothing is saved', async () => {
    const admin = await makeAdmin(db, ['family'])
    const session = await makeSession(db, { notes: 'Prima' })
    const values = valuesOf(session)
    const update = (changes: Partial<typeof values>) =>
      updateSession(db, { sessionId: session.id, values: { ...values, ...changes }, areas: F, actor: actor(admin.id) })
    await update({ familySlots: 5, notes: 'Dopo' })
    await expect(update({ familySlots: 6, startDate: '2027-06-20' })).rejects.toMatchObject({ statusCode: 403 })
    const [after] = await db.select().from(t.campSessions).where(eq(t.campSessions.id, session.id))
    expect([after!.familySlots, after!.notes, after!.startDate]).toEqual([5, 'Dopo', session.startDate])
  })

  it('Famiglie never cancels and concludes only after the last day; V-team moves nothing and reads no notes', async () => {
    const admin = await makeAdmin(db, ['family'])
    const session = await makeSession(db, { status: 'confirmed', endDate: '2027-06-27', notes: 'Nota' })
    const move = (to: 'cancelled' | 'completed', now: string) =>
      transitionSession(db, ctx, { sessionId: session.id, to, areas: F, actor: actor(admin.id), now: new Date(now) })
    await expect(move('cancelled', '2027-06-01T10:00:00Z')).rejects.toMatchObject({ statusCode: 403 })
    await expect(move('completed', '2027-06-27T10:00:00Z')).rejects.toMatchObject({ statusCode: 403 })
    const during = await getSessionDetail(db, session.id, F, '2027-06-20')
    expect([during.moves, during.notes]).toEqual([[], 'Nota'])
    const forVolunteers = await getSessionDetail(db, session.id, V, '2027-06-30')
    expect([forVolunteers.moves, forVolunteers.notes, forVolunteers.deletable]).toEqual([[], null, false])
    expect((await getSessionDetail(db, session.id, F, '2027-06-28')).moves.map(m => m.to)).toEqual(['completed'])
    await expect(move('completed', '2027-06-28T10:00:00Z')).resolves.toMatchObject({ to: 'completed' })
  })

  it('V-team reads the families of the lodgings by name only', async () => {
    const session = await makeSession(db)
    const { family } = await makeFamily(db, { name: 'Famiglia Rossi' })
    await db
      .insert(t.sessionFamilies)
      .values({ sessionId: session.id, familyId: family.id, kind: 'slot', status: 'confirmed', invitedAt: new Date() })
    const tab = await sessionLodgingsOf(db, session.id, V)
    expect(tab.families).toEqual([{ id: expect.any(String), familyName: 'Famiglia Rossi', lodgingId: null }])
    expect((await sessionLodgingsOf(db, session.id, F)).families[0]).toHaveProperty('needs')
  })
})

describe('migration 0053', () => {
  const migration = readFileSync(join(__dirname, '../../server/db/migrations/0053_admin_areas.sql'), 'utf8')
  /** The UPDATE of the migration that fills a table, run again on the rows of the test. */
  const backfill = (table: string) =>
    db.execute(sql.raw(migration.split('--> statement-breakpoint').find(s => s.includes(`UPDATE "${table}"`))!))

  it('gives every resource, message and email the area it belongs to', async () => {
    const family = await makeFamily(db)
    const volunteer = await makeStaff(db, 'approved', { team: 'volunteer' })
    const forFamilies = await makeDocument(db, { visibility: 'family', staffResource: 'consult' })
    const toVolunteers = await makeDocument(db)
    const release = await makeDocument(db, { familyId: family.family.id })
    await db.insert(t.signatureRequests).values({ documentId: toVolunteers.id, userId: volunteer.user.id })
    await backfill('documents')
    const areas = await db.select({ id: t.documents.id, area: t.documents.area }).from(t.documents)
    const areaOf = new Map(areas.map(row => [row.id, row.area]))
    expect([forFamilies, toVolunteers, release].map(d => areaOf.get(d.id))).toEqual(['family', 'volunteer', 'family'])

    const [message] = await db
      .insert(t.communications)
      .values({ subject: 'S', body: 'B', audience: { type: 'all_families' }, area: 'general' })
      .returning()
    await backfill('communications')
    const [after] = await db.select().from(t.communications).where(eq(t.communications.id, message!.id))
    expect(after!.area).toBe('family')

    const email = { subject: 'S', status: 'sent' as const }
    await db.insert(t.emailLog).values([
      { ...email, toEmail: 'a@test.local', template: 'staff.approved', toUserId: volunteer.user.id },
      { ...email, toEmail: 'b@test.local', template: 'signature.otp' },
    ])
    await backfill('email_log')
    const emails = await db.select({ toEmail: t.emailLog.toEmail, area: t.emailLog.area }).from(t.emailLog)
    expect(Object.fromEntries(emails.map(e => [e.toEmail, e.area]))).toEqual({
      'a@test.local': 'volunteer',
      'b@test.local': 'family',
    })
  })
})
