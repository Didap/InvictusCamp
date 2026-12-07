// «Risorse» against a real database (docs/spec.md 3.6): who sees a PDF or a link (one team, both, the families, or only
// who it is assigned to), to accept or to consult; what a change of visibility or of team asks and cancels; who may
// open the file or the link, and nobody else; the log of who opened it.
import { SYSTEM } from '../../server/domain/admin-areas'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { contractOptions } from '../../server/domain/sessions'
import {
  confirmReading,
  createLink,
  documentDetail,
  assignDocument,
  issueSignatureCode,
  listDocuments,
  mySignatures,
  replaceDocumentFile,
  setDocumentArchived,
  signaturePage,
  updateDocument,
} from '../../server/domain/signatures'
import type { Tx } from '../../server/domain/db'
import { documentOfFile, documentViewLog, recordView, viewSummaries } from '../../server/domain/document-views'
import { changeStaffStatus, setStaffTeam } from '../../server/domain/staff'
import {
  isResourceFile,
  linkFor,
  myResources,
  openResource,
  setStaffResource,
} from '../../server/domain/staff-resources'
import { documentLinkSchema, staffResourceSchema } from '../../shared/schemas/documents'
import type { ResourceVisibility, StaffResourceMode, StaffTeam } from '../../shared/utils/constants'
import { makeAdmin, makeDocument, makeFamily, makeSession, makeStaff, overlapping, t, useTestDb } from './helpers'

const db = useTestDb()
const ctx = { appUrl: 'http://localhost:3080' }
const URL = 'https://example.com/video'

const statusOf = async (documentId: string, userId: string) =>
  (
    await db
      .select({ status: t.signatureRequests.status })
      .from(t.signatureRequests)
      .where(and(eq(t.signatureRequests.documentId, documentId), eq(t.signatureRequests.userId, userId)))
  )[0]?.status

async function person(team: StaffTeam, status: Parameters<typeof makeStaff>[1] = 'approved') {
  const { user } = await makeStaff(db, status)
  if (team === 'volunteer') {
    await db.update(t.staffProfiles).set({ team }).where(eq(t.staffProfiles.userId, user.id))
  }
  return user
}

async function setup() {
  const admin = await makeAdmin(db)
  const actor = { userId: admin.id, ip: null }
  const set = (
    documentId: string,
    visibility: ResourceVisibility | null,
    mode: StaffResourceMode | null,
    dryRun?: boolean,
  ) => setStaffResource(db, { areas: SYSTEM, documentId, visibility, mode, dryRun, ctx, actor })
  const pdf = (values: Parameters<typeof makeDocument>[1] = {}) =>
    makeDocument(db, { title: 'Regolamento', category: 'regulation', requiresSignature: false, ...values })
  const link = (visibility: ResourceVisibility | null = null, url = URL) =>
    createLink(db, { areas: SYSTEM, url, fields: { title: 'Video', category: 'other', visibility }, actor })
  return { admin, actor, set, pdf, link }
}

const titles = async (viewer: { id: string; role: string }) => (await myResources(db, viewer)).map(r => r.title)

describe('who sees a resource', () => {
  it('shows it to one team, to both, or to nobody', async () => {
    const { set, pdf, link } = await setup()
    const staff = await person('staff')
    const volunteer = await person('volunteer')
    const candidate = await person('staff', 'applied')
    const inactive = await person('volunteer', 'inactive')
    const documents = {
      staff: await pdf({ title: 'Staff' }),
      volunteer: await pdf({ title: 'Volontari' }),
      both: await pdf({ title: 'Tutti' }),
      none: await pdf({ title: 'Nessuno' }),
    }
    await set(documents.staff.id, 'staff', 'consult')
    await set(documents.volunteer.id, 'volunteer', 'consult')
    await set(documents.both.id, 'both', 'consult')
    await link('volunteer')

    expect(await titles(staff)).toEqual(['Staff', 'Tutti'])
    expect(await titles(volunteer)).toEqual(['Tutti', 'Video', 'Volontari'])
    expect(await titles(inactive)).toEqual(['Tutti', 'Video', 'Volontari'])
    for (const [key, document] of Object.entries(documents)) {
      expect(await isResourceFile(db, staff, document.fileId!), key).toBe(['staff', 'both'].includes(key))
      expect(await isResourceFile(db, volunteer, document.fileId!), key).toBe(['volunteer', 'both'].includes(key))
      expect(await isResourceFile(db, candidate, document.fileId!), key).toBe(false)
    }
    // Archived, it is in nobody's «Risorse».
    const { actor } = await setup()
    await setDocumentArchived(db, { areas: SYSTEM, documentId: documents.both.id, archived: true, actor })
    expect(await titles(staff)).toEqual(['Staff'])
    expect(await isResourceFile(db, staff, documents.both.fileId!)).toBe(false)
  })

  it('never goes without a mode, nor a mode without it', async () => {
    const { pdf, set } = await setup()
    expect(staffResourceSchema.safeParse({ visibility: 'staff', mode: null }).success).toBe(false)
    expect(staffResourceSchema.safeParse({ visibility: null, mode: 'consult' }).success).toBe(false)
    // A tab open since before the visibility: refused, not taken as «nobody».
    expect(staffResourceSchema.safeParse({ mode: 'consult' }).success).toBe(false)
    expect(staffResourceSchema.safeParse({ visibility: null, mode: null }).success).toBe(true)
    const document = await pdf()
    await expect(
      db.update(t.documents).set({ staffResource: 'consult' }).where(eq(t.documents.id, document.id)),
    ).rejects.toThrow()
    await set(document.id, 'both', 'consult')
    await set(document.id, null, null)
    const [row] = await db.select().from(t.documents).where(eq(t.documents.id, document.id))
    expect(row).toMatchObject({ visibility: null, staffResource: null })
  })

  it('refuses the documents the gestionale prepares for one person, and the archived ones', async () => {
    const { set, pdf, actor } = await setup()
    const { family } = await makeFamily(db)
    const release = await makeDocument(db, { familyId: family.id })
    await expect(set(release.id, 'both', 'consult')).rejects.toMatchObject({ statusCode: 409 })
    const old = await pdf()
    await setDocumentArchived(db, { areas: SYSTEM, documentId: old.id, archived: true, actor })
    await expect(set(old.id, 'staff', 'consult')).rejects.toMatchObject({ statusCode: 409 })
  })

  it('says in the list who it is for, with the teams that see it', async () => {
    const { set, pdf } = await setup()
    await person('staff')
    const document = await pdf()
    const row = async () => (await listDocuments(db, {}, SYSTEM)).find(item => item.id === document.id)!
    expect(await row()).toMatchObject({ visibility: null, staffResource: null, audiences: [], format: 'pdf' })
    await set(document.id, 'volunteer', 'consult')
    expect(await row()).toMatchObject({ visibility: 'volunteer', staffResource: 'consult', audiences: ['volunteer'] })
    await set(document.id, 'both', 'consult')
    expect((await row()).audiences).toEqual(['staff', 'volunteer'])
  })
})

describe('to accept', () => {
  it('asks the approved people of the visible teams; whoever comes later is asked when opening it', async () => {
    const { set, pdf, actor } = await setup()
    const staff = await person('staff')
    const volunteer = await person('volunteer')
    const later = await person('staff', 'applied')
    const rules = await pdf()

    const preview = await set(rules.id, 'staff', 'accept', true)
    expect(preview.result).toMatchObject({ asked: { recipients: 1, created: 1 }, cancelled: 0, dryRun: true })
    expect(preview.messages).toEqual([])
    expect(await statusOf(rules.id, staff.id)).toBeUndefined()
    const { messages } = await set(rules.id, 'staff', 'accept')
    expect(messages.map(m => m.to)).toEqual([staff.email])
    expect((await myResources(db, staff))[0]).toMatchObject({
      mode: 'accept',
      requiresSignature: false,
      request: { status: 'pending' },
    })
    expect(await statusOf(rules.id, volunteer.id)).toBeUndefined()

    // Approved later: no request until they open it, then one (no email from here).
    await changeStaffStatus(db, ctx, { userId: later.id, status: 'approved', actor })
    expect((await myResources(db, later))[0]!.request).toBeNull()
    const requestId = await openResource(db, { viewer: later, documentId: rules.id })
    expect((await myResources(db, later))[0]!.request).toMatchObject({ id: requestId, status: 'pending' })

    // The other team cannot open it, not even by its address; nor make a request that would open the file.
    await expect(openResource(db, { viewer: volunteer, documentId: rules.id })).rejects.toMatchObject({
      statusCode: 404,
    })

    // Archived and restored: the requests were cancelled, opening it asks again.
    await setDocumentArchived(db, { areas: SYSTEM, documentId: rules.id, archived: true, actor })
    await setDocumentArchived(db, { areas: SYSTEM, documentId: rules.id, archived: false, actor })
    expect((await myResources(db, staff))[0]!.request).toBeNull()
    await openResource(db, { viewer: staff, documentId: rules.id })
    expect(await statusOf(rules.id, staff.id)).toBe('pending')

    // Only to consult now: the requests still to answer are cancelled, nothing to confirm.
    expect((await set(rules.id, 'staff', 'consult', true)).result).toMatchObject({ asked: null, cancelled: 1 })
    await set(rules.id, 'staff', 'consult')
    expect(await statusOf(rules.id, staff.id)).toBe('cancelled')
    expect((await myResources(db, staff))[0]).toMatchObject({ mode: 'consult', request: null })
    await expect(openResource(db, { viewer: staff, documentId: rules.id })).rejects.toMatchObject({
      statusCode: 404,
    })
    // The same choice again writes nothing.
    await set(rules.id, 'staff', 'consult')
    expect(await db.$count(t.auditLog, eq(t.auditLog.action, 'document.staff_resource'))).toBe(2)
  })

  it('asks only the team gained, and cancels what the team left out still had to answer', async () => {
    const { set, pdf, actor } = await setup()
    const staff = await person('staff')
    const freed = await person('staff')
    const volunteer = await person('volunteer')
    const signer = await person('volunteer')
    const { user: parent } = await makeFamily(db)
    const rules = await pdf()
    await set(rules.id, 'staff', 'accept')
    // Let off by hand: widening to the other team does not ask them again.
    await db
      .update(t.signatureRequests)
      .set({ status: 'cancelled' })
      .where(and(eq(t.signatureRequests.documentId, rules.id), eq(t.signatureRequests.userId, freed.id)))
    const wider = await set(rules.id, 'both', 'accept')
    expect(wider.messages.map(m => m.to).sort()).toEqual([volunteer.email, signer.email].sort())
    expect(await statusOf(rules.id, freed.id)).toBe('cancelled')

    // Asked by hand, a family is not of any team: it stays.
    await assignDocument(db, ctx, {
      areas: SYSTEM,
      documentId: rules.id,
      target: { type: 'users', userIds: [parent.id] },
      actor,
    })
    await db
      .update(t.signatureRequests)
      .set({ status: 'signed', signedAt: new Date() })
      .where(and(eq(t.signatureRequests.documentId, rules.id), eq(t.signatureRequests.userId, signer.id)))
    const narrower = await set(rules.id, 'staff', 'accept', true)
    expect(narrower.result).toMatchObject({ asked: null, cancelled: 1 })
    await set(rules.id, 'staff', 'accept')
    expect(await statusOf(rules.id, volunteer.id)).toBe('cancelled')
    expect(await statusOf(rules.id, staff.id)).toBe('pending')
    expect(await statusOf(rules.id, parent.id)).toBe('pending')
    // Who signed keeps it: it is the proof of what they signed.
    expect(await statusOf(rules.id, signer.id)).toBe('signed')
    expect(await titles(signer)).toEqual([])
  })

  it('asks only the team that sees it, whatever teams are named', async () => {
    const { set, pdf, actor } = await setup()
    const staff = await person('staff')
    await person('volunteer')
    const rules = await pdf()
    await set(rules.id, 'staff', 'consult')
    const assign = (teams: StaffTeam[]) =>
      assignDocument(db, ctx, { areas: SYSTEM, documentId: rules.id, target: { type: 'all_staff', teams }, actor })
    expect((await assign(['volunteer'])).messages).toEqual([])
    expect((await assign(['staff', 'volunteer'])).messages.map(m => m.to)).toEqual([staff.email])
  })

  it('does not cancel the contract of a session the person accepted', async () => {
    const { set, pdf } = await setup()
    const volunteer = await person('volunteer')
    const contract = await pdf({ category: 'contract', requiresSignature: true })
    const session = await makeSession(db, { status: 'inviting', contractDocumentId: contract.id })
    await set(contract.id, 'both', 'accept')
    await db
      .insert(t.sessionStaff)
      .values({ sessionId: session.id, userId: volunteer.id, role: 'activity_lead', status: 'accepted' })
    await set(contract.id, 'staff', 'accept')
    expect(await statusOf(contract.id, volunteer.id)).toBe('pending')
  })

  it('follows a person who changes team', async () => {
    const { set, pdf, actor } = await setup()
    const mover = await person('staff')
    const forStaff = await pdf({ title: 'Staff' })
    const forBoth = await pdf({ title: 'Tutti' })
    const forVolunteers = await pdf({ title: 'Volontari' })
    await set(forStaff.id, 'staff', 'accept')
    await set(forBoth.id, 'both', 'accept')
    await set(forVolunteers.id, 'volunteer', 'accept')
    await setStaffTeam(db, { userId: mover.id, team: 'volunteer', actor })
    expect(await statusOf(forStaff.id, mover.id)).toBe('cancelled')
    expect(await statusOf(forBoth.id, mover.id)).toBe('pending')
    expect(await titles(mover)).toEqual(['Tutti', 'Volontari'])
    expect(await isResourceFile(db, mover, forStaff.fileId!)).toBe(false)
    await expect(openResource(db, { viewer: mover, documentId: forStaff.id })).rejects.toMatchObject({
      statusCode: 404,
    })
    // The one of the new team is asked when they open it.
    await openResource(db, { viewer: mover, documentId: forVolunteers.id })
    expect(await statusOf(forVolunteers.id, mover.id)).toBe('pending')
  })

  it('leaves nobody asked for what they do not see, also when team and request change at once', async () => {
    const { pdf, set, actor } = await setup()
    const asks = {
      visibility: (documentId: string) => (tx: Tx) =>
        setStaffResource(tx, { areas: SYSTEM, documentId, visibility: 'staff', mode: 'accept', ctx, actor }),
      assignment: (documentId: string) => (tx: Tx) =>
        assignDocument(tx, ctx, { areas: SYSTEM, documentId, target: { type: 'all_staff' }, actor }),
    }
    for (const [name, ask] of Object.entries(asks)) {
      const mover = await person('staff')
      const document = await pdf()
      if (name === 'assignment') await set(document.id, 'staff', 'accept')
      await db.update(t.signatureRequests).set({ status: 'cancelled' }).where(eq(t.signatureRequests.userId, mover.id))
      // Asked, not yet committed, while the person is being moved.
      await overlapping(db, ask(document.id), () =>
        db.transaction(tx => setStaffTeam(tx, { userId: mover.id, team: 'volunteer', actor })),
      )
      expect(await statusOf(document.id, mover.id), name).toBe('cancelled')
    }
  })
})

describe('the families', () => {
  it('see it when it is for them, and nobody else does', async () => {
    const { admin, set, pdf, link, actor } = await setup()
    const staff = await person('staff')
    const { user: parent } = await makeFamily(db)
    const forThem = await pdf({ title: 'Guida per le famiglie' })
    const forStaff = await pdf({ title: 'Staff' })
    const forBoth = await pdf({ title: 'Tutti' })
    await set(forThem.id, 'family', 'consult')
    await set(forStaff.id, 'staff', 'consult')
    await set(forBoth.id, 'both', 'consult')
    const video = await link('family')

    expect(await titles(parent)).toEqual(['Guida per le famiglie', 'Video'])
    expect(await titles(staff)).toEqual(['Staff', 'Tutti'])
    const file = (viewer: typeof parent, document: typeof forThem) => isResourceFile(db, viewer, document.fileId!)
    expect(await file(parent, forThem)).toBe(true)
    expect(await file(staff, forThem)).toBe(false)
    for (const document of [forStaff, forBoth]) expect(await file(parent, document), document.title).toBe(false)
    const open = (user: typeof parent) =>
      linkFor(db, { documentId: video, user }).catch(error => (error as { statusCode: number }).statusCode)
    expect([await open(parent), await open(staff), await open(admin)]).toEqual([URL, 404, URL])

    // For the staff and the v-team now: the families no longer open it, not even by its address.
    await set(video, 'both', 'consult')
    expect([await open(parent), await open(staff)]).toEqual([404, URL])
    await setDocumentArchived(db, { areas: SYSTEM, documentId: forThem.id, archived: true, actor })
    expect(await titles(parent)).toEqual([])
    expect(await file(parent, forThem)).toBe(false)
  })

  it('are all asked to accept it; who registers later is asked when opening it', async () => {
    const { set, pdf } = await setup()
    const staff = await person('staff')
    const { user: anna } = await makeFamily(db)
    const { user: bruno } = await makeFamily(db)
    const { user: disabled } = await makeFamily(db)
    await db.update(t.users).set({ status: 'disabled' }).where(eq(t.users.id, disabled.id))
    const rules = await pdf()

    const preview = await set(rules.id, 'family', 'accept', true)
    expect(preview.result).toMatchObject({ asked: { recipients: 2, created: 2 }, cancelled: 0, dryRun: true })
    expect(preview.messages).toEqual([])
    const { messages } = await set(rules.id, 'family', 'accept')
    expect(messages.map(m => m.to).sort()).toEqual([anna.email, bruno.email].sort())
    for (const user of [disabled, staff]) expect(await statusOf(rules.id, user.id)).toBeUndefined()
    expect((await myResources(db, anna))[0]).toMatchObject({ mode: 'accept', request: { status: 'pending' } })

    const { user: later } = await makeFamily(db)
    expect((await myResources(db, later))[0]!.request).toBeNull()
    const requestId = await openResource(db, { viewer: later, documentId: rules.id })
    expect((await myResources(db, later))[0]!.request).toMatchObject({ id: requestId, status: 'pending' })
    // Again, and the request is the same one.
    expect(await openResource(db, { viewer: later, documentId: rules.id })).toBe(requestId)
    await expect(openResource(db, { viewer: staff, documentId: rules.id })).rejects.toMatchObject({ statusCode: 404 })
    const forStaff = await pdf()
    await set(forStaff.id, 'staff', 'accept')
    await expect(openResource(db, { viewer: anna, documentId: forStaff.id })).rejects.toMatchObject({ statusCode: 404 })
  })

  it('are written nothing, nor counted, while they have not confirmed their address', async () => {
    const { set, pdf } = await setup()
    const { user: anna } = await makeFamily(db)
    const { user: mistyped } = await makeFamily(db)
    await db.update(t.users).set({ emailVerifiedAt: null }).where(eq(t.users.id, mistyped.id))
    const rules = await pdf()
    const { messages } = await set(rules.id, 'family', 'accept')
    expect(messages.map(m => m.to)).toEqual([anna.email])
    expect(await statusOf(rules.id, mistyped.id)).toBeUndefined()
    const seen = await viewSummaries(db, [{ id: rules.id, visibility: 'family', archivedAt: null }])
    expect(seen.get(rules.id)).toEqual({ seen: 0, audience: 1 })
    // Confirmed later, it is theirs like the others'.
    await db.update(t.users).set({ emailVerifiedAt: new Date() }).where(eq(t.users.id, mistyped.id))
    expect((await myResources(db, mistyped))[0]).toMatchObject({ mode: 'accept', request: null })
  })

  it('are not written any more by the emails still in the queue when it is no longer asked', async () => {
    const { set, pdf } = await setup()
    const { user: queued } = await makeFamily(db)
    const { user: signer } = await makeFamily(db)
    const rules = await pdf()
    const { messages } = await set(rules.id, 'family', 'accept')
    await db
      .update(t.signatureRequests)
      .set({ status: 'signed', signedAt: new Date() })
      .where(and(eq(t.signatureRequests.documentId, rules.id), eq(t.signatureRequests.userId, signer.id)))
    const other = { toEmail: queued.email, toUserId: queued.id, subject: 'Altro', template: 'communication' }
    await db.insert(t.emailLog).values([
      ...messages.map(message => ({
        toEmail: message.to,
        toUserId: message.toUserId,
        subject: message.subject,
        template: message.template,
        textBody: message.text,
        status: 'queued' as const,
      })),
      { ...other, textBody: 'Ciao', status: 'queued' as const },
    ])
    await set(rules.id, 'family', 'consult')
    const log = await db
      .select({ to: t.emailLog.toUserId, template: t.emailLog.template, status: t.emailLog.status })
      .from(t.emailLog)
    expect(log).toContainEqual({ to: queued.id, template: messages[0]!.template, status: 'withdrawn' })
    expect(log).toContainEqual({ to: queued.id, template: 'communication', status: 'queued' })
    expect(log.find(row => row.to === signer.id)!.status).toBe('queued')
  })

  it('have nothing to answer any more when it is no longer for them', async () => {
    const { set, pdf, actor } = await setup()
    const staff = await person('staff')
    const { user: pending } = await makeFamily(db)
    const { user: signer } = await makeFamily(db)
    const rules = await pdf()
    await set(rules.id, 'family', 'accept')
    await db
      .update(t.signatureRequests)
      .set({ status: 'signed', signedAt: new Date() })
      .where(and(eq(t.signatureRequests.documentId, rules.id), eq(t.signatureRequests.userId, signer.id)))
    const moved = await set(rules.id, 'staff', 'accept', true)
    expect(moved.result).toMatchObject({ asked: { recipients: 1, created: 1 }, cancelled: 1 })
    expect((await set(rules.id, 'staff', 'accept')).messages.map(m => m.to)).toEqual([staff.email])
    expect(await statusOf(rules.id, pending.id)).toBe('cancelled')
    expect(await statusOf(rules.id, signer.id)).toBe('signed')

    // The audit names the teams that were asked, when it was teams.
    const assigned = async () =>
      (
        await db
          .select({ data: t.auditLog.data })
          .from(t.auditLog)
          .where(and(eq(t.auditLog.action, 'signature.assign'), eq(t.auditLog.entityId, rules.id)))
          .orderBy(t.auditLog.createdAt)
      ).map(entry => entry.data)
    expect(await assigned()).toEqual([
      { target: 'all_families', sessionId: null, created: 2 },
      { target: 'all_staff', teams: ['staff'], sessionId: null, created: 1 },
    ])

    // Back to them: the staff is let off, who signed already is not asked again.
    const back = await set(rules.id, 'family', 'accept')
    expect(back.result).toMatchObject({ asked: { recipients: 2, created: 1 }, cancelled: 1 })
    expect(back.messages.map(m => m.to)).toEqual([pending.email])
    expect((await assigned()).at(-1)).toEqual({ target: 'all_families', sessionId: null, created: 1 })
    expect(await statusOf(rules.id, staff.id)).toBe('cancelled')

    // Assigned by hand to someone of the staff: theirs, whatever the families have to do, and whatever their team.
    await assignDocument(db, ctx, {
      areas: SYSTEM,
      documentId: rules.id,
      target: { type: 'users', userIds: [staff.id] },
      actor,
    })
    await setStaffTeam(db, { userId: staff.id, team: 'volunteer', actor })
    expect(await statusOf(rules.id, staff.id)).toBe('pending')
    expect((await set(rules.id, 'family', 'consult')).result).toMatchObject({ asked: null, cancelled: 1 })
    expect(await statusOf(rules.id, pending.id)).toBe('cancelled')
    expect(await statusOf(rules.id, staff.id)).toBe('pending')
  })

  it('are who «Assegna» asks of a resource of theirs: there is no staff to ask', async () => {
    const { set, pdf, actor } = await setup()
    const staff = await person('staff')
    const { user: parent } = await makeFamily(db)
    const document = await pdf()
    await set(document.id, 'family', 'consult')
    const session = await makeSession(db, { status: 'inviting' })
    await db
      .insert(t.sessionStaff)
      .values({ sessionId: session.id, userId: staff.id, role: 'activity_lead', status: 'accepted' })
    const recipients = async (target: Parameters<typeof assignDocument>[2]['target']) =>
      (await assignDocument(db, ctx, { areas: SYSTEM, documentId: document.id, target, dryRun: true, actor })).result
        .recipients
    expect(await recipients({ type: 'all_families' })).toBe(1)
    expect(await recipients({ type: 'all_staff' })).toBe(0)
    expect(await recipients({ type: 'all_staff', teams: ['staff', 'volunteer'] })).toBe(0)
    expect(await recipients({ type: 'session_staff', sessionId: session.id })).toBe(0)
    expect(await recipients({ type: 'users', userIds: [staff.id, parent.id] })).toBe(2)
    expect((await listDocuments(db, {}, SYSTEM)).find(item => item.id === document.id)).toMatchObject({
      visibility: 'family',
      audiences: ['family'],
    })
  })

  it('are in the log: who opened it, and who has not', async () => {
    const { set, pdf } = await setup()
    const staff = await person('staff')
    const { user: anna, family } = await makeFamily(db)
    const { user: bruno } = await makeFamily(db)
    const { user: disabled } = await makeFamily(db)
    await db.update(t.users).set({ status: 'disabled' }).where(eq(t.users.id, disabled.id))
    const document = await pdf()
    await set(document.id, 'family', 'consult')
    for (const user of [anna, staff]) await recordView(db, { documentId: document.id, userId: user.id })

    const log = await documentViewLog(db, document.id, SYSTEM)
    expect(log).toMatchObject({ seen: 1, audience: 2, logged: 2 })
    expect(log.missing.map(p => p.id)).toEqual([bruno.id])
    const viewer = (userId: string) => log.viewers.find(v => v.person.id === userId)
    expect(viewer(anna.id)).toMatchObject({
      expected: true,
      sees: true,
      person: { role: 'family', team: null, family: { id: family.id } },
    })
    // Opened while it was for the staff, say: on record, but not among those it is for.
    expect(viewer(staff.id)).toMatchObject({ expected: false, sees: false })
    const views = async () => (await listDocuments(db, {}, SYSTEM)).find(item => item.id === document.id)!.views
    expect(await views()).toEqual({ seen: 1, audience: 2 })
    await set(document.id, 'staff', 'consult')
    expect(await documentViewLog(db, document.id, SYSTEM)).toMatchObject({ seen: 1, audience: 1 })
    expect(await views()).toEqual({ seen: 1, audience: 1 })
  })
})

describe('assigning to the staff', () => {
  it('goes to one team when asked, and to the team that sees the resource', async () => {
    const { set, pdf, actor } = await setup()
    const staff = await person('staff')
    const volunteer = await person('volunteer')
    const document = await pdf()
    const assign = (target: Parameters<typeof assignDocument>[2]['target']) =>
      assignDocument(db, ctx, { areas: SYSTEM, documentId: document.id, target, dryRun: true, actor })
    expect((await assign({ type: 'all_staff' })).result.recipients).toBe(2)
    expect((await assign({ type: 'all_staff', teams: ['volunteer'] })).result.recipients).toBe(1)
    await set(document.id, 'staff', 'consult')
    expect((await assign({ type: 'all_staff' })).result.recipients).toBe(1)
    // A team that does not see it is not asked, not even by its name.
    expect((await assign({ type: 'all_staff', teams: ['volunteer'] })).result.recipients).toBe(0)
    expect((await assign({ type: 'all_staff', teams: ['staff', 'volunteer'] })).result.recipients).toBe(1)
    // Chosen one by one, it is the administration's choice.
    expect((await assign({ type: 'users', userIds: [staff.id, volunteer.id] })).result.recipients).toBe(2)

    const session = await makeSession(db, { status: 'inviting' })
    await db.insert(t.sessionStaff).values(
      [staff, volunteer].map(user => ({
        sessionId: session.id,
        userId: user.id,
        role: 'activity_lead',
        status: 'accepted' as const,
      })),
    )
    expect((await assign({ type: 'session_staff', sessionId: session.id })).result.recipients).toBe(1)
  })
})

describe('links', () => {
  it('takes web addresses only, as the browser writes them', () => {
    const url = (value: string) => {
      const result = documentLinkSchema.safeParse({ title: 'x', category: 'other', url: value, visibility: 'both' })
      return result.success ? result.data.url : null
    }
    expect(url('www.invictuscamp.it')).toBe('https://www.invictuscamp.it/')
    expect(url(' https://drive.google.com/a?b=c ')).toBe('https://drive.google.com/a?b=c')
    expect(url('https://a.it/città’')).toBe('https://a.it/citt%C3%A0%E2%80%99')
    // Longer as an address than as it was written: refused now, or it could not be saved again.
    expect(url(`https://a.it/${'è'.repeat(600)}`)).toBeNull()
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://a.it', 'https://u:p@a.it', 'localhost', '']) {
      expect(url(bad), bad).toBeNull()
    }
    // Who sees it is chosen each time, null («only who I assign it to») included.
    expect(documentLinkSchema.safeParse({ title: 'x', category: 'other', url: 'a.it' }).success).toBe(false)
  })

  it('is one thing or the other, and never to sign', async () => {
    const { pdf, link, actor } = await setup()
    const id = await link('both')
    expect(await documentDetail(db, id, SYSTEM)).toMatchObject({
      format: 'link',
      url: URL,
      file: null,
      staffResource: 'consult',
    })
    await expect(db.insert(t.documents).values({ title: 'x', category: 'other' })).rejects.toThrow()
    await expect(
      db.insert(t.documents).values({ title: 'x', category: 'other', url: URL, requiresSignature: true }),
    ).rejects.toThrow()
    const fields = { title: 'Video nuovo', category: 'other' as const, requiresSignature: false }
    await expect(
      updateDocument(db, { areas: SYSTEM, documentId: id, fields: { ...fields, requiresSignature: true }, actor }),
    ).rejects.toMatchObject({ statusCode: 400 })
    await updateDocument(db, {
      areas: SYSTEM,
      documentId: id,
      fields: { ...fields, url: 'https://example.com/b' },
      actor,
    })
    // Without the address, it stays.
    await updateDocument(db, { areas: SYSTEM, documentId: id, fields, actor })
    expect(await documentDetail(db, id, SYSTEM)).toMatchObject({ title: 'Video nuovo', url: 'https://example.com/b' })
    await expect(
      replaceDocumentFile(db, '/tmp', {
        areas: SYSTEM,
        documentId: id,
        data: new Uint8Array(),
        filename: 'x.pdf',
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 409 })
    const document = await pdf()
    await expect(
      updateDocument(db, { areas: SYSTEM, documentId: document.id, fields: { ...fields, url: URL }, actor }),
    ).rejects.toMatchObject({ statusCode: 400 })
  })

  it('opens for who sees it, who it is assigned to and the administration, and for nobody else', async () => {
    const { admin, set, link, actor } = await setup()
    const staff = await person('staff')
    const volunteer = await person('volunteer')
    const candidate = await person('staff', 'applied')
    const { user: parent } = await makeFamily(db)
    const { user: stranger } = await makeFamily(db)
    const id = await link('staff')
    await assignDocument(db, ctx, {
      areas: SYSTEM,
      documentId: id,
      target: { type: 'users', userIds: [parent.id] },
      actor,
    })
    const open = (user: { id: string; role: string }) =>
      linkFor(db, { documentId: id, user }).catch(error => (error as { statusCode: number }).statusCode)
    expect(await open(admin)).toBe(URL)
    expect(await open(staff)).toBe(URL)
    expect(await open(parent)).toBe(URL)
    expect(await open(volunteer)).toBe(404)
    expect(await open(candidate)).toBe(404)
    expect(await open(stranger)).toBe(404)

    await set(id, 'volunteer', 'consult')
    expect(await open(staff)).toBe(404)
    expect(await open(volunteer)).toBe(URL)
    await setDocumentArchived(db, { areas: SYSTEM, documentId: id, archived: true, actor })
    expect(await open(volunteer)).toBe(404)
    expect(await open(admin)).toBe(URL)
    // A PDF has no address to open.
    const document = await makeDocument(db)
    await expect(linkFor(db, { documentId: document.id, user: admin })).rejects.toMatchObject({ statusCode: 404 })
  })

  it('is read and confirmed without file, code or SHA-256, and then keeps its address', async () => {
    const { set, link, actor } = await setup()
    const staff = await person('staff')
    const id = await link()
    await set(id, 'both', 'accept')
    const [mine] = await mySignatures(db, staff.id)
    expect(mine).toMatchObject({ document: { format: 'link', requiresSignature: false } })
    const page = await signaturePage(db, mine!.id, { userId: staff.id })
    expect(page.document).toMatchObject({ id, format: 'link', file: null, linkHost: 'example.com' })
    // The address itself never travels: it comes from the endpoint that records the opening.
    expect(JSON.stringify([page, await myResources(db, staff)])).not.toContain('/video')
    await expect(issueSignatureCode(db, ctx, { requestId: mine!.id, userId: staff.id })).rejects.toMatchObject({
      statusCode: 409,
    })

    await confirmReading(db, '/tmp', { requestId: mine!.id, userId: staff.id, ip: null, userAgent: null })
    const [row] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.id, mine!.id))
    expect(row).toMatchObject({ status: 'signed', documentSha256: null, signedFileId: null })
    const [audit] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'signature.read'))
    expect(audit!.data).toEqual({ documentId: id, url: URL })

    expect((await documentDetail(db, id, SYSTEM)).locked).toBe(true)
    const fields = { title: 'Video', category: 'other' as const, requiresSignature: false }
    await expect(
      updateDocument(db, {
        areas: SYSTEM,
        documentId: id,
        fields: { ...fields, url: 'https://example.com/altro' },
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 409 })
    // The same address with another title is no change.
    await updateDocument(db, { areas: SYSTEM, documentId: id, fields: { ...fields, title: 'Titolo', url: URL }, actor })
  })

  it('is never the contract of a session', async () => {
    const { actor } = await setup()
    const contract = await makeDocument(db, { category: 'contract' })
    await createLink(db, {
      areas: SYSTEM,
      url: URL,
      fields: { title: 'Link', category: 'contract', visibility: null },
      actor,
    })
    expect((await contractOptions(db)).map(option => option.id)).toEqual([contract.id])
  })
})

describe('the log', () => {
  const at = (minute: number) => new Date(Date.UTC(2027, 5, 1, 9, minute))

  it('records an opening once in a few minutes, and says who has not opened it', async () => {
    const { set, pdf } = await setup()
    const anna = await person('staff')
    const bruno = await person('staff')
    const carla = await person('volunteer')
    const document = await pdf()
    await set(document.id, 'staff', 'consult')
    expect(await documentOfFile(db, document.fileId!)).toBe(document.id)
    expect(await documentViewLog(db, document.id, SYSTEM)).toMatchObject({
      seen: 0,
      audience: 2,
      viewers: [],
      logged: 0,
    })

    for (const minute of [0, 3, 9, 25]) {
      await recordView(db, { documentId: document.id, userId: anna.id, now: at(minute) })
    }
    await recordView(db, { documentId: document.id, userId: carla.id, now: at(30) })
    const log = await documentViewLog(db, document.id, SYSTEM)
    expect(log).toMatchObject({ seen: 1, audience: 2, logged: 3 })
    // Minutes 0, 3 and 9 are one opening; carla's is on record, but she is not among those it is for.
    expect(log.viewers.map(v => [v.person.id, v.times, v.expected])).toEqual([
      [carla.id, 1, false],
      [anna.id, 2, true],
    ])
    expect(log.viewers[1]).toMatchObject({ firstAt: at(0).toISOString(), lastAt: at(25).toISOString() })
    expect(log.missing.map(p => p.id)).toEqual([bruno.id])
    expect(log.log.map(entry => entry.userId)).toEqual([carla.id, anna.id, anna.id])
    expect(log.viewers[1]!.person).toMatchObject({ role: 'staff', team: 'staff', family: null })

    const row = (await listDocuments(db, {}, SYSTEM)).find(item => item.id === document.id)!
    expect(row.views).toEqual({ seen: 1, audience: 2 })
    expect(row.progress).toEqual({ assigned: 0, signed: 0 })
  })

  it('is one opening also for two requests at the same moment', async () => {
    const { link } = await setup()
    const id = await link('both')
    const anna = await person('staff')
    const opening = { documentId: id, userId: anna.id }
    // The first is written, not yet committed, when the second comes.
    await overlapping(
      db,
      tx => recordView(tx, opening),
      () => recordView(db, opening),
    )
    expect(await documentViewLog(db, id, SYSTEM)).toMatchObject({ seen: 1, logged: 1 })
  })

  it('does not say that who is not active any more no longer sees it', async () => {
    const { set, pdf } = await setup()
    const inactive = await person('staff', 'inactive')
    const other = await person('volunteer')
    const document = await pdf()
    await set(document.id, 'staff', 'consult')
    await recordView(db, { documentId: document.id, userId: inactive.id, now: at(1) })
    await recordView(db, { documentId: document.id, userId: other.id, now: at(0) })
    const log = await documentViewLog(db, document.id, SYSTEM)
    expect(log).toMatchObject({ seen: 0, audience: 0 })
    expect(log.viewers.map(v => [v.person.id, v.expected, v.sees])).toEqual([
      [inactive.id, false, true],
      [other.id, false, false],
    ])
  })

  it('counts who it is assigned to, each once, and who signed or confirmed as having seen it', async () => {
    const { set, link, actor } = await setup()
    const staff = await person('staff')
    const { user: parent, family } = await makeFamily(db)
    const id = await link()
    await set(id, 'both', 'accept')
    await assignDocument(db, ctx, {
      areas: SYSTEM,
      documentId: id,
      target: { type: 'users', userIds: [staff.id, parent.id] },
      actor,
    })
    expect(await documentViewLog(db, id, SYSTEM)).toMatchObject({ seen: 0, audience: 2 })

    // Confirmed without an opening on record (before the log, or on a phone).
    await db
      .update(t.signatureRequests)
      .set({ status: 'signed', signedAt: at(5) })
      .where(eq(t.signatureRequests.userId, staff.id))
    const log = await documentViewLog(db, id, SYSTEM)
    expect(log).toMatchObject({ seen: 1, audience: 2, logged: 0 })
    expect(log.viewers[0]).toMatchObject({ firstAt: null, lastAt: null, times: 0, signedAt: at(5).toISOString() })
    expect(log.missing).toMatchObject([{ id: parent.id, role: 'family', family: { id: family.id } }])

    // A disabled account, an archived resource: nobody is waited for who could not open it.
    await db.update(t.users).set({ status: 'disabled' }).where(eq(t.users.id, parent.id))
    expect(await documentViewLog(db, id, SYSTEM)).toMatchObject({ seen: 1, audience: 1, missing: [] })
    const unseen = await person('volunteer')
    expect((await documentViewLog(db, id, SYSTEM)).missing.map(p => p.id)).toEqual([unseen.id])
    await setDocumentArchived(db, { areas: SYSTEM, documentId: id, archived: true, actor })
    expect(await documentViewLog(db, id, SYSTEM)).toMatchObject({ seen: 1, audience: 1, missing: [] })
    expect((await listDocuments(db, {}, SYSTEM)).find(item => item.id === id)!.views).toEqual({ seen: 1, audience: 1 })
  })

  it('goes with the document and with the person', async () => {
    const { pdf } = await setup()
    const anna = await person('staff')
    const document = await pdf()
    await recordView(db, { documentId: document.id, userId: anna.id })
    await db.delete(t.users).where(eq(t.users.id, anna.id))
    expect(await db.$count(t.documentViews)).toBe(0)
    const bruno = await person('staff')
    await recordView(db, { documentId: document.id, userId: bruno.id })
    await db.delete(t.documents).where(eq(t.documents.id, document.id))
    expect(await db.$count(t.documentViews)).toBe(0)
  })
})
