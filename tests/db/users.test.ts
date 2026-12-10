import { and, eq, inArray } from 'drizzle-orm'
import { SYSTEM } from '../../server/domain/admin-areas'
import { describe, expect, it } from 'vitest'
import { listFamilies } from '../../server/domain/families'
import { sessionFamiliesOf } from '../../server/domain/sessions'
import { sessionStaffData, staffList } from '../../server/domain/staff'
import { issueToken, peekToken } from '../../server/domain/tokens'
import { trainingOptionsWithPeople } from '../../server/domain/training'
import {
  accountDeletion,
  deleteUser,
  inviteUser,
  listUsers,
  promoteToAdmin,
  restoreUser,
} from '../../server/domain/users'
import { adminFamilyListQuerySchema } from '../../shared/schemas/families'
import type { UserListQuery } from '../../shared/schemas/users'
import {
  makeAdmin,
  makeDocument,
  makeFamily,
  makeFile,
  makeSession,
  makeStaff,
  makeUser,
  t,
  useTestDb,
} from './helpers'

const db = useTestDb()
const ctx = { appUrl: 'http://localhost:3080' }
const userIds = async (query: Partial<UserListQuery> = {}) =>
  (await listUsers(db, { page: 1, pageSize: 50, ...query }, SYSTEM)).items.map(user => user.id)

describe('family account to the administration', () => {
  it('keeps the account and deletes the family with all it holds', async () => {
    const admin = await makeAdmin(db)
    const { user, family } = await makeFamily(db, { name: 'Famiglia Longo' })
    const other = await makeFamily(db)
    const [member] = await db
      .insert(t.familyMembers)
      .values({ familyId: family.id, firstName: 'Anna', lastName: 'Longo', usefulInfo: { allergies: ['milk'] } })
      .returning()
    const session = await makeSession(db)
    await db.insert(t.sessionFamilies).values({ sessionId: session.id, familyId: family.id, kind: 'slot' })
    const certificate = await makeFile(db, { ownerUserId: user.id, purpose: 'certificate' })
    await db.insert(t.personalDocuments).values({
      userId: user.id,
      familyMemberId: member!.id,
      fileId: certificate.id,
      category: 'medical_certificate',
      title: 'Certificato',
    })
    const document = await makeDocument(db)
    await db.insert(t.signatureRequests).values({ documentId: document.id, userId: user.id })
    await db.insert(t.contacts).values({ email: user.email, firstName: 'Alfredo', lastName: 'Longo', kind: 'family' })
    // The family's release: a document of the family whose PDF belongs to the account (RESTRICT on the file).
    const releaseFile = await makeFile(db, { ownerUserId: user.id })
    const [release] = await db
      .insert(t.documents)
      .values({
        title: 'Liberatoria',
        category: 'contract',
        fileId: releaseFile.id,
        familyId: family.id,
        area: 'family',
      })
      .returning()
    await db.insert(t.documentViews).values({ documentId: document.id, userId: user.id })
    const token = await issueToken(db, user.id, 'invite')
    const kept = await makeFile(db, { ownerUserId: other.user.id })

    const { storageKeys } = await promoteToAdmin(db, user.id, { userId: admin.id })

    const [after] = await db.select().from(t.users).where(eq(t.users.id, user.id))
    expect(after).toMatchObject({ role: 'admin', email: user.email, passwordHash: user.passwordHash })
    expect(await db.select().from(t.families).where(eq(t.families.id, family.id))).toHaveLength(0)
    expect(await db.select().from(t.familyMembers).where(eq(t.familyMembers.familyId, family.id))).toHaveLength(0)
    expect(await db.select().from(t.sessionFamilies)).toHaveLength(0)
    expect(await db.select().from(t.personalDocuments)).toHaveLength(0)
    expect(await db.select().from(t.signatureRequests)).toHaveLength(0)
    expect(storageKeys.sort()).toEqual([certificate.storageKey, releaseFile.storageKey].sort())
    expect(await db.select().from(t.documents).where(eq(t.documents.id, release!.id))).toHaveLength(0)
    expect(await db.select().from(t.documentViews)).toHaveLength(0)
    expect(await peekToken(db, token, 'invite')).toBeNull()
    expect((await db.select({ id: t.files.id }).from(t.files)).map(row => row.id)).toContain(kept.id)
    const [contact] = await db.select().from(t.contacts).where(eq(t.contacts.email, user.email))
    expect(contact!.kind).toBe('other')
    const [audit] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'user.role_change'))
    expect(audit).toMatchObject({ actorUserId: admin.id, entityId: user.id })
    expect(audit!.data).toMatchObject({ from: 'family', to: 'admin', familyId: family.id, files: 2 })
    const [health] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'member.health_update'))
    expect(health).toMatchObject({ entityId: member!.id })
    expect(health!.data).toMatchObject({ familyId: family.id, reason: 'member_removed' })
  })

  it('refuses accounts that are not of a family', async () => {
    const admin = await makeAdmin(db)
    const staff = await makeUser(db, { role: 'staff' })
    await expect(promoteToAdmin(db, staff.id, { userId: admin.id })).rejects.toMatchObject({ statusCode: 409 })
    await expect(promoteToAdmin(db, admin.id, { userId: admin.id })).rejects.toMatchObject({ statusCode: 409 })
  })
})

describe('deleting an account', () => {
  it('erases an account with nothing to keep, with its family, its contact and the emails waiting', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const { user, family } = await makeFamily(db)
    const [member] = await db
      .insert(t.familyMembers)
      .values({ familyId: family.id, firstName: 'Anna', lastName: 'Prova', usefulInfo: { allergies: ['milk'] } })
      .returning()
    await db.insert(t.contacts).values({ email: user.email, kind: 'family' })
    const token = await issueToken(db, user.id, 'reset_password')
    const [queued] = await db
      .insert(t.emailLog)
      .values({ template: 'communication', toEmail: user.email, toUserId: user.id, subject: 'Ciao', status: 'queued' })
      .returning()
    // A request still to sign is no signature: it goes with the account.
    const document = await makeDocument(db)
    await db.insert(t.signatureRequests).values({ documentId: document.id, userId: user.id })

    expect(await accountDeletion(db, user.id, actor)).toEqual({ erase: true, keeps: [], openSessions: [] })
    await expect(deleteUser(db, ctx, user.id, { erase: false }, actor)).rejects.toMatchObject({ statusCode: 409 })
    expect(await deleteUser(db, ctx, user.id, { erase: true }, actor)).toEqual({ erased: true, messages: [] })

    expect(await db.select().from(t.users).where(eq(t.users.id, user.id))).toHaveLength(0)
    expect(await db.select().from(t.families)).toHaveLength(0)
    expect(await db.select().from(t.contacts)).toHaveLength(0)
    expect(await db.select().from(t.signatureRequests)).toHaveLength(0)
    expect(await peekToken(db, token, 'reset_password')).toBeNull()
    const [email] = await db.select().from(t.emailLog).where(eq(t.emailLog.id, queued!.id))
    expect(email).toMatchObject({ status: 'withdrawn', toUserId: null })
    const [audit] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'user.erase'))
    expect(audit).toMatchObject({ actorUserId: admin.id, entityId: user.id })
    expect(audit!.data).toMatchObject({ email: user.email, role: 'family', familyId: family.id })
    const [health] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'member.health_update'))
    expect(health).toMatchObject({ entityId: member!.id })
    // The address is free again.
    const invite = { role: 'family' as const, firstName: 'Anna', lastName: 'Prova', email: user.email }
    await expect(inviteUser(db, ctx, invite, actor)).resolves.toBeTruthy()
  })

  it('deletes a family with something to keep: out of the open sessions and of every list, its data kept', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const open = await makeSession(db, { title: 'Sessione di luglio', status: 'inviting' })
    const past = await makeSession(db, { title: 'Sessione 2026', status: 'completed', startDate: '2026-06-22' })
    const { user, family } = await makeFamily(db, { name: 'Famiglia Rossi' })
    const other = await makeFamily(db, { name: 'Famiglia Bianchi' })
    await db.insert(t.sessionFamilies).values([
      { sessionId: open.id, familyId: family.id, kind: 'slot', status: 'confirmed' },
      { sessionId: past.id, familyId: family.id, kind: 'slot', status: 'confirmed' },
      { sessionId: open.id, familyId: other.family.id, kind: 'slot', status: 'invited' },
    ])
    const document = await makeDocument(db)
    const [request] = await db
      .insert(t.signatureRequests)
      .values({ documentId: document.id, userId: user.id })
      .returning()
    await db.insert(t.contacts).values({ email: user.email, kind: 'family' })

    expect(await accountDeletion(db, user.id, actor)).toEqual({
      erase: false,
      keeps: ['sessions'],
      openSessions: ['Sessione di luglio'],
    })
    await expect(deleteUser(db, ctx, user.id, { erase: true }, actor)).rejects.toMatchObject({ statusCode: 409 })
    expect(await deleteUser(db, ctx, user.id, { erase: false }, actor)).toEqual({ erased: false, messages: [] })

    const [after] = await db.select().from(t.users).where(eq(t.users.id, user.id))
    expect(after!.status).toBe('disabled')
    expect(await db.select().from(t.families).where(eq(t.families.id, family.id))).toHaveLength(1)
    const participation = async (sessionId: string) => {
      const [row] = await db
        .select()
        .from(t.sessionFamilies)
        .where(and(eq(t.sessionFamilies.sessionId, sessionId), eq(t.sessionFamilies.familyId, family.id)))
      return row!.status
    }
    expect(await participation(open.id)).toBe('cancelled')
    expect(await participation(past.id)).toBe('confirmed')
    const [cancelled] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.id, request!.id))
    expect(cancelled!.status).toBe('cancelled')
    expect(await db.select().from(t.contacts)).toHaveLength(0)
    const [audit] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'user.delete'))
    expect(audit).toMatchObject({ actorUserId: admin.id, entityId: user.id })
    expect(audit!.data).toEqual({ from: 'active', keeps: ['sessions'], sessions: 1, signatures: 1 })

    // Out of every list: only Utenti with «Mostra gli eliminati» shows it; a session it came to keeps it.
    expect(await userIds()).not.toContain(user.id)
    expect(await userIds({ deleted: '1' })).toContain(user.id)
    expect(await userIds({ status: 'disabled' })).toEqual([user.id])
    const families = await listFamilies(db, adminFamilyListQuerySchema.parse({}))
    expect(families.items.map(item => item.id)).toEqual([other.family.id])
    expect((await sessionFamiliesOf(db, open.id)).participations.map(p => p.familyId)).toEqual([other.family.id])
    expect((await sessionFamiliesOf(db, past.id)).participations.map(p => p.familyId)).toEqual([family.id])
    // Its address is not free: the account is restored, never made again.
    const invite = { role: 'family' as const, firstName: 'Anna', lastName: 'Rossi', email: user.email }
    await expect(inviteUser(db, ctx, invite, actor)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('eliminato'),
    })
  })

  it('deletes staff: out of the open convocations, of the staff lists and of the training', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const open = await makeSession(db, { title: 'Sessione di luglio', status: 'confirmed' })
    const later = await makeSession(db, { title: 'Sessione di agosto', startDate: '2027-08-02', endDate: '2027-08-08' })
    const { user } = await makeStaff(db)
    const colleague = await makeStaff(db)
    await db.insert(t.sessionStaff).values([
      { sessionId: open.id, userId: user.id, status: 'accepted' },
      { sessionId: later.id, userId: user.id, status: 'draft' },
      { sessionId: open.id, userId: colleague.user.id, status: 'sent' },
    ])
    const [option] = await db.insert(t.trainingOptions).values({ title: 'Primo soccorso' }).returning()
    await db.insert(t.trainingInterests).values([
      { optionId: option!.id, userId: user.id },
      { optionId: option!.id, userId: colleague.user.id },
    ])
    await makeFile(db, { ownerUserId: user.id, purpose: 'cv' })

    expect(await accountDeletion(db, user.id, actor)).toEqual({
      erase: false,
      keeps: ['sessions', 'documents'],
      openSessions: ['Sessione di luglio', 'Sessione di agosto'],
    })
    await deleteUser(db, ctx, user.id, { erase: false }, actor)

    const convocations = await db.select().from(t.sessionStaff).where(eq(t.sessionStaff.userId, user.id))
    expect(convocations.map(row => [row.sessionId, row.status])).toEqual([[open.id, 'cancelled']])
    expect((await staffList(db)).map(person => person.userId)).toEqual([colleague.user.id])
    const tab = await sessionStaffData(db, open.id, SYSTEM)
    expect(tab.convocations.map(c => c.userId)).toEqual([colleague.user.id])
    const [training] = await trainingOptionsWithPeople(db)
    expect(training!.people.map(person => person.userId)).toEqual([colleague.user.id])
  })

  it('restores an account: back in the lists and the «Anagrafica», active or invited', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const session = await makeSession(db)
    const active = await makeStaff(db)
    await db.update(t.users).set({ passwordHash: 'hash' }).where(eq(t.users.id, active.user.id))
    await db.insert(t.sessionStaff).values({ sessionId: session.id, userId: active.user.id, status: 'declined' })
    const invited = await makeUser(db, { role: 'staff', status: 'invited', emailVerifiedAt: null })
    await db.insert(t.staffProfiles).values({ userId: invited.id, status: 'registered' })
    await makeFile(db, { ownerUserId: invited.id, purpose: 'cv' })
    for (const id of [active.user.id, invited.id]) await deleteUser(db, ctx, id, { erase: false }, actor)
    expect(await staffList(db)).toEqual([])

    expect((await restoreUser(db, active.user.id, actor)).status).toBe('active')
    expect((await restoreUser(db, invited.id, actor)).status).toBe('invited')
    expect((await staffList(db)).map(person => person.userId).sort()).toEqual([active.user.id, invited.id].sort())
    expect(await userIds()).toContain(invited.id)
    const [contact] = await db.select().from(t.contacts)
    expect(contact).toMatchObject({ email: active.user.email, kind: 'staff' })
    const restored = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'user.restore'))
    expect(restored.map(entry => entry.data)).toEqual([{ to: 'active' }, { to: 'invited' }])
    await expect(restoreUser(db, active.user.id, actor)).rejects.toMatchObject({ statusCode: 409 })
  })

  it('never your own account, one already deleted, nor the last administrator', async () => {
    const admin = await makeAdmin(db)
    await expect(accountDeletion(db, admin.id, { userId: admin.id })).rejects.toMatchObject({ statusCode: 400 })
    await expect(deleteUser(db, ctx, admin.id, { erase: true }, { userId: admin.id })).rejects.toMatchObject({
      statusCode: 400,
    })
    // Whoever asks, the last active administrator stays.
    const staff = await makeStaff(db)
    await expect(accountDeletion(db, admin.id, { userId: staff.user.id })).rejects.toMatchObject({ statusCode: 409 })
    const deleted = await makeUser(db, { status: 'disabled' })
    await expect(accountDeletion(db, deleted.id, { userId: admin.id })).rejects.toMatchObject({ statusCode: 409 })
    // Two administrators deleting each other: the second to go through is no longer active, and is refused.
    const second = await makeAdmin(db)
    await db.insert(t.auditLog).values({ actorUserId: second.id, action: 'session.create', entityType: 'session' })
    await deleteUser(db, ctx, second.id, { erase: false }, { userId: admin.id })
    await expect(deleteUser(db, ctx, admin.id, { erase: true }, { userId: second.id })).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  it('keeps a signature, and an administrator who worked in the gestionale', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const { user } = await makeFamily(db)
    const document = await makeDocument(db)
    await db.insert(t.signatureRequests).values({ documentId: document.id, userId: user.id, status: 'signed' })
    expect((await accountDeletion(db, user.id, actor)).keeps).toEqual(['signatures'])

    const worker = await makeUser(db, { role: 'admin' })
    await db.insert(t.auditLog).values({ actorUserId: worker.id, action: 'session.create', entityType: 'session' })
    expect((await accountDeletion(db, worker.id, actor)).keeps).toEqual(['actions'])
    // Its own sign-ins are not work: never in, it goes.
    const newcomer = await makeUser(db, { role: 'admin' })
    await db
      .insert(t.auditLog)
      .values({ actorUserId: newcomer.id, action: 'user.accept_invite', entityType: 'user', entityId: newcomer.id })
    expect(await accountDeletion(db, newcomer.id, actor)).toEqual({ erase: true, keeps: [], openSessions: [] })
  })

  it('erases an account no session reached: a family only selected, a convocation never sent', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const draft = await makeSession(db, { title: 'Sessione di luglio', status: 'draft' })
    const { user, family } = await makeFamily(db)
    const next = await makeFamily(db)
    const staff = await makeStaff(db)
    await db.insert(t.sessionFamilies).values([
      { sessionId: draft.id, familyId: family.id, kind: 'reserve', reserveRank: 1 },
      { sessionId: draft.id, familyId: next.family.id, kind: 'reserve', reserveRank: 2 },
    ])
    await db.insert(t.sessionStaff).values({ sessionId: draft.id, userId: staff.user.id })

    expect(await accountDeletion(db, user.id, actor)).toEqual({
      erase: true,
      keeps: [],
      openSessions: ['Sessione di luglio'],
    })
    await deleteUser(db, ctx, user.id, { erase: true }, actor)
    expect((await accountDeletion(db, staff.user.id, actor)).erase).toBe(true)
    await deleteUser(db, ctx, staff.user.id, { erase: true }, actor)

    expect(
      await db
        .select()
        .from(t.users)
        .where(inArray(t.users.id, [user.id, staff.user.id])),
    ).toHaveLength(0)
    expect(await db.select().from(t.sessionStaff)).toHaveLength(0)
    // It left the session as «Togli» does: the reserve after it moves up.
    expect(await db.select().from(t.sessionFamilies)).toMatchObject([{ familyId: next.family.id, reserveRank: 1 }])
  })

  it('a closed session keeps a deleted account only where it came', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const past = await makeSession(db, { status: 'completed', startDate: '2026-06-22', endDate: '2026-06-28' })
    const came = await makeFamily(db)
    const invited = await makeFamily(db)
    const accepted = await makeStaff(db)
    const unanswered = await makeStaff(db)
    await db.insert(t.sessionFamilies).values([
      { sessionId: past.id, familyId: came.family.id, kind: 'slot', status: 'confirmed' },
      { sessionId: past.id, familyId: invited.family.id, kind: 'slot', status: 'invited' },
    ])
    await db.insert(t.sessionStaff).values([
      { sessionId: past.id, userId: accepted.user.id, status: 'accepted' },
      { sessionId: past.id, userId: unanswered.user.id, status: 'sent' },
    ])
    for (const id of [came.user.id, invited.user.id, accepted.user.id, unanswered.user.id]) {
      await deleteUser(db, ctx, id, { erase: false }, actor)
    }

    expect((await sessionFamiliesOf(db, past.id)).participations.map(p => p.familyId)).toEqual([came.family.id])
    expect((await sessionStaffData(db, past.id, SYSTEM)).convocations.map(c => c.userId)).toEqual([accepted.user.id])
  })

  it('a deleted family does not move to the administration: its data stay', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const { user, family } = await makeFamily(db)
    await makeFile(db, { ownerUserId: user.id, purpose: 'cv' })
    await deleteUser(db, ctx, user.id, { erase: false }, actor)

    await expect(promoteToAdmin(db, user.id, actor)).rejects.toMatchObject({ statusCode: 409 })
    expect(await db.select().from(t.families).where(eq(t.families.id, family.id))).toHaveLength(1)
  })
})

describe('the accounts list', () => {
  it('sorts roles and statuses by their key, as the «Ordina per» menu says', async () => {
    const active = await makeUser(db, { lastName: 'Zeta' })
    const invited = await makeUser(db, { status: 'invited', role: 'staff', lastName: 'Alfa' })
    const admin = await makeUser(db, { role: 'admin', lastName: 'Media' })
    // «Stato, prima gli attivi» / «prima gli invitati».
    expect(await userIds({ sort: 'status', order: 'asc' })).toEqual([admin.id, active.id, invited.id])
    expect((await userIds({ sort: 'status', order: 'desc' }))[0]).toBe(invited.id)
    // «Ruolo, prima l'amministrazione» / «prima lo staff».
    expect(await userIds({ sort: 'role', order: 'asc' })).toEqual([admin.id, active.id, invited.id])
    expect(await userIds({ sort: 'role', order: 'desc' })).toEqual([invited.id, active.id, admin.id])
  })
})
