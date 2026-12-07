// The staff area against a real database (docs/spec.md 3.4, 3.5): the application, the review and its
// outcome email (sent with the decision), availability, convocations and the contract after an accepted one.
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  addConvocations,
  answerConvocation,
  applyWithCv,
  approveApplications,
  cancelConvocation,
  cancelSessionConvocations,
  changeStaffStatus,
  myAvailability,
  myConvocations,
  sendConvocations,
  sessionStaffData,
  setAvailability,
  setConvocationRole,
  setStaffTeam,
  staffDetail,
  staffHome,
  staffList,
  staffOutcomeEmails,
} from '../../server/domain/staff'
import type { Db } from '../../server/domain/db'
import { automaticEmailDefinition } from '../../shared/utils/automatic-emails'
import { makeAdmin, makeDocument, makeSession, makeStaff, t, useTestDb } from './helpers'

const db = useTestDb()
/** A profile that never asked to reopen its availability. */
const UNCONFIRMED = { availabilityResetRequestedAt: null }
const ctx = { appUrl: 'https://gestionale.test' }
const TODAY = '2026-11-06'

/** A file record without bytes (the domain never reads them here). */
async function makeFile(database: Db, ownerUserId: string) {
  const [file] = await database
    .insert(t.files)
    .values({
      storageKey: `test/${randomUUID()}.pdf`,
      originalName: 'cv.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      sha256: 'a'.repeat(64),
      purpose: 'cv',
      ownerUserId,
      uploadedBy: ownerUserId,
    })
    .returning()
  return file!
}

async function profileStatus(userId: string) {
  const [row] = await db.select().from(t.staffProfiles).where(eq(t.staffProfiles.userId, userId))
  return row!
}

async function auditActions(entityId: string) {
  const rows = await db.select().from(t.auditLog).where(eq(t.auditLog.entityId, entityId))
  return rows.map(row => row.action)
}

/** What deliver() records for an outcome email. */
async function logOutcome(
  user: { id: string; email: string },
  template: 'staff.approved' | 'staff.rejected',
  status: 'simulated' | 'failed',
  sentAt: Date | null = null,
) {
  await db
    .insert(t.emailLog)
    .values({ template, toEmail: user.email, toUserId: user.id, subject: 'Esito', status, sentAt })
}

async function convocation(id: string) {
  const [row] = await db.select().from(t.sessionStaff).where(eq(t.sessionStaff.id, id))
  return row
}

/** A session with `count` approved staff added as drafts. */
async function sessionWithDrafts(count: number, values: Partial<typeof t.campSessions.$inferInsert> = {}) {
  const admin = await makeAdmin(db)
  const session = await makeSession(db, values)
  const people = []
  for (let i = 0; i < count; i++) people.push(await makeStaff(db, 'approved'))
  await addConvocations(db, {
    sessionId: session.id,
    people: people.map(p => ({ userId: p.user.id, role: 'group_lead' as const })),
    actor: { userId: admin.id },
  })
  const rows = await db.select().from(t.sessionStaff).where(eq(t.sessionStaff.sessionId, session.id))
  return { admin, session, people, ids: rows.map(row => row.id) }
}

/** A sent convocation of one approved person. */
async function sentConvocation(values: Partial<typeof t.campSessions.$inferInsert> = {}) {
  const setup = await sessionWithDrafts(1, values)
  await sendConvocations(db, ctx, { sessionId: setup.session.id, ids: setup.ids, actor: { userId: setup.admin.id } })
  return { ...setup, id: setup.ids[0]!, person: setup.people[0]! }
}

/** One approved person convoked to a new session for each `values`, who accepts every convocation. */
async function acceptedInSessions(...values: Partial<typeof t.campSessions.$inferInsert>[]) {
  const actor = { userId: (await makeAdmin(db)).id }
  const { user } = await makeStaff(db, 'approved')
  const sessions = []
  const ids = []
  for (const value of values) {
    const session = await makeSession(db, value)
    await addConvocations(db, { sessionId: session.id, people: [{ userId: user.id, role: 'group_lead' }], actor })
    const [row] = await db.select().from(t.sessionStaff).where(eq(t.sessionStaff.sessionId, session.id))
    await sendConvocations(db, ctx, { sessionId: session.id, ids: [row!.id], actor })
    await answerConvocation(db, ctx, { id: row!.id, userId: user.id, answer: 'accept' })
    sessions.push(session)
    ids.push(row!.id)
  }
  return { actor, user, sessions, ids }
}

describe('application', () => {
  it('reaches the administration with the CV once the address is confirmed, once', async () => {
    const { user } = await makeStaff(db, 'registered')
    expect(await applyWithCv(db, user.id)).toBe(false)
    expect((await profileStatus(user.id)).status).toBe('registered')

    await db
      .update(t.staffProfiles)
      .set({ cvFileId: (await makeFile(db, user.id)).id })
      .where(eq(t.staffProfiles.userId, user.id))
    expect(await applyWithCv(db, user.id)).toBe(true)
    const profile = await profileStatus(user.id)
    expect(profile.status).toBe('applied')
    expect(profile.appliedAt).toBeInstanceOf(Date)
    // A second confirmation link changes nothing.
    expect(await applyWithCv(db, user.id)).toBe(false)
    expect(await auditActions(user.id)).toEqual(['staff.apply'])
  })

  it('an account without CV sends the application by uploading it, once', async () => {
    const { user } = await makeStaff(db, 'registered')
    const cv = await makeFile(db, user.id)
    expect(await applyWithCv(db, user.id, {}, cv.id)).toBe(true)
    const profile = await profileStatus(user.id)
    expect(profile.status).toBe('applied')
    expect(profile.cvFileId).toBe(cv.id)
    expect(await auditActions(user.id)).toContain('staff.apply')
    // Sent already: another CV changes nothing.
    expect(await applyWithCv(db, user.id, {}, (await makeFile(db, user.id)).id)).toBe(false)
    expect((await profileStatus(user.id)).cvFileId).toBe(cv.id)
  })
})

describe('review', () => {
  it('approves an application with notes and returns its outcome email', async () => {
    const admin = await makeAdmin(db)
    const { user } = await makeStaff(db, 'applied')
    const emails = await changeStaffStatus(db, ctx, {
      userId: user.id,
      status: 'approved',
      notes: ' Colloquio ok ',
      actor: { userId: admin.id },
    })
    const profile = await profileStatus(user.id)
    expect(profile.status).toBe('approved')
    expect(profile.reviewNotes).toBe('Colloquio ok')
    expect(profile.reviewedBy).toBe(admin.id)
    expect(profile.reviewedAt).toBeInstanceOf(Date)
    expect(emails).toHaveLength(1)
    const [email] = emails
    expect(email).toMatchObject({ to: user.email, toUserId: user.id, template: 'staff.approved' })
    expect(email!.html).toContain('è stata accettata')
    expect(email!.html).toContain(`Ciao ${user.firstName},`)
    expect(email!.html).toContain('https://gestionale.test/staff')
    expect(email!.sensitive).toBeFalsy()
    expect(await auditActions(user.id)).toEqual(['staff.review', 'staff.outcome_sent'])
    // The handler delivers it after the commit.
    expect(await db.select().from(t.emailLog)).toHaveLength(0)
  })

  it('rejecting sends the other outcome, with the texts saved in Comunicazioni › Automatiche', async () => {
    const admin = await makeAdmin(db)
    const { user } = await makeStaff(db, 'applied')
    const texts = { ...automaticEmailDefinition('staff.rejected').defaults, body: '<p>Testo scritto da noi.</p>' }
    const emails = await changeStaffStatus(
      db,
      { ...ctx, texts: { 'staff.rejected': texts } },
      { userId: user.id, status: 'rejected', actor: { userId: admin.id } },
    )
    expect(emails).toHaveLength(1)
    expect(emails[0]).toMatchObject({ to: user.email, template: 'staff.rejected' })
    expect(emails[0]!.html).toContain('Testo scritto da noi.')
    // No button: nothing to enter.
    expect(emails[0]!.html).not.toContain('https://gestionale.test/staff')
  })

  it('refuses the moves that are not allowed', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const registered = await makeStaff(db, 'registered')
    await expect(
      changeStaffStatus(db, ctx, { userId: registered.user.id, status: 'approved', actor }),
    ).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('non è ancora stata inviata') })
    const approved = await makeStaff(db, 'approved')
    await expect(
      changeStaffStatus(db, ctx, { userId: approved.user.id, status: 'rejected', actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
    const applied = await makeStaff(db, 'applied')
    await expect(
      changeStaffStatus(db, ctx, { userId: applied.user.id, status: 'inactive', actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('a rejected application can still be approved; deactivating and reactivating send nothing', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const { user } = await makeStaff(db, 'applied')
    const templates = async (status: 'approved' | 'rejected' | 'inactive') =>
      (await changeStaffStatus(db, ctx, { userId: user.id, status, actor })).map(email => email.template)
    expect(await templates('rejected')).toEqual(['staff.rejected'])
    expect(await templates('approved')).toEqual(['staff.approved'])
    const reviewedAt = (await profileStatus(user.id)).reviewedAt
    expect(await templates('inactive')).toEqual([])
    expect(await templates('approved')).toEqual([])
    const profile = await profileStatus(user.id)
    expect(profile.status).toBe('approved')
    expect(profile.reviewedAt).toEqual(reviewedAt)
    expect(await auditActions(user.id)).toEqual([
      'staff.review',
      'staff.outcome_sent',
      'staff.review',
      'staff.outcome_sent',
      'staff.status',
      'staff.status',
    ])
  })

  it('a disabled account is decided without an email', async () => {
    const admin = await makeAdmin(db)
    const { user } = await makeStaff(db, 'applied')
    await db.update(t.users).set({ status: 'disabled' }).where(eq(t.users.id, user.id))
    expect(
      await changeStaffStatus(db, ctx, { userId: user.id, status: 'approved', actor: { userId: admin.id } }),
    ).toEqual([])
    expect((await profileStatus(user.id)).status).toBe('approved')
    expect(await auditActions(user.id)).toEqual(['staff.review'])
  })

  it('approves in bulk only the applications still waiting, one outcome email each', async () => {
    const admin = await makeAdmin(db)
    const a = await makeStaff(db, 'applied')
    const b = await makeStaff(db, 'applied')
    const c = await makeStaff(db, 'rejected')
    const off = await makeStaff(db, 'applied')
    await db.update(t.users).set({ status: 'disabled' }).where(eq(t.users.id, off.user.id))
    const result = await approveApplications(db, ctx, {
      userIds: [a.user.id, b.user.id, c.user.id, off.user.id, a.user.id],
      actor: { userId: admin.id },
    })
    expect(result).toMatchObject({ approved: 3, skipped: 1 })
    expect(result.emails.map(email => [email.toUserId, email.template])).toEqual(
      expect.arrayContaining([
        [a.user.id, 'staff.approved'],
        [b.user.id, 'staff.approved'],
      ]),
    )
    expect(result.emails).toHaveLength(2)
    expect((await profileStatus(a.user.id)).status).toBe('approved')
    expect((await profileStatus(off.user.id)).status).toBe('approved')
    expect((await profileStatus(c.user.id)).status).toBe('rejected')
    expect(await auditActions(a.user.id)).toEqual(['staff.review', 'staff.outcome_sent'])
    expect(await auditActions(off.user.id)).toEqual(['staff.review'])
  })

  it('«Comunica l’esito» sends an outcome that never left, never twice', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const applied = await makeStaff(db, 'applied')
    await expect(
      staffOutcomeEmails(db, ctx, { userId: applied.user.id, message: 'Ciao', actor }),
    ).rejects.toMatchObject({ statusCode: 409 })

    // Approved before the outcome went with the decision: nothing left yet.
    const appliedAt = new Date('2026-10-05T09:00:00Z')
    const { user } = await makeStaff(db, 'approved', { appliedAt })
    const [approved] = await staffOutcomeEmails(db, ctx, {
      userId: user.id,
      message: '<p>la tua candidatura è stata accettata.</p><p>A presto &lt;al&gt; camp.</p>',
      actor,
    })
    expect(approved).toMatchObject({ to: user.email, toUserId: user.id, template: 'staff.approved' })
    expect(approved!.html).toContain('A presto &lt;al&gt; camp.')
    expect(approved!.html).toContain('https://gestionale.test/staff')
    expect(await auditActions(user.id)).toEqual(['staff.outcome_sent'])
    // Delivered: a second one is refused.
    await logOutcome(user, 'staff.approved', 'simulated')
    await expect(staffOutcomeEmails(db, ctx, { userId: user.id, message: 'Ciao', actor })).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('già stato comunicato'),
    })

    // Not delivered: it can be sent again.
    const other = await makeStaff(db, 'rejected', { appliedAt })
    await logOutcome(other.user, 'staff.rejected', 'failed')
    const [rejected] = await staffOutcomeEmails(db, ctx, { userId: other.user.id, message: 'Grazie.', actor })
    expect(rejected!.template).toBe('staff.rejected')

    await db.update(t.users).set({ status: 'disabled' }).where(eq(t.users.id, other.user.id))
    await expect(
      staffOutcomeEmails(db, ctx, { userId: other.user.id, message: 'Grazie.', actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('«Comunica l’esito» refuses a second request while the first is sending', async () => {
    const actor = { userId: (await makeAdmin(db)).id }
    const { user } = await makeStaff(db, 'approved', { appliedAt: new Date() })
    await staffOutcomeEmails(db, ctx, { userId: user.id, message: 'Ciao', actor })
    // Committed, not in the log yet: deliver() writes it after the commit.
    await expect(staffOutcomeEmails(db, ctx, { userId: user.id, message: 'Ciao', actor })).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('già stato comunicato'),
    })
    // Then it fails for good: it can be sent again.
    await logOutcome(user, 'staff.approved', 'failed')
    expect(await staffOutcomeEmails(db, ctx, { userId: user.id, message: 'Ciao', actor })).toHaveLength(1)
    // No answer from the provider: it may have left, so not again.
    await logOutcome(user, 'staff.approved', 'failed', new Date())
    await expect(staffOutcomeEmails(db, ctx, { userId: user.id, message: 'Ciao', actor })).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  it('«Comunica l’esito» leaves once with two requests at once', async () => {
    const actor = { userId: (await makeAdmin(db)).id }
    const { user } = await makeStaff(db, 'rejected', { appliedAt: new Date() })
    const input = { userId: user.id, message: 'Grazie.', actor }
    // The first holds its transaction open once the outcome is in it: the second waits for the profile, then sees it.
    let sent!: () => void
    let commit!: () => void
    const firstSent = new Promise<void>(resolve => (sent = resolve))
    const firstCommit = new Promise<void>(resolve => (commit = resolve))
    const first = db.transaction(async tx => {
      const emails = await staffOutcomeEmails(tx, ctx, input)
      sent()
      await firstCommit
      return emails
    })
    await firstSent
    const second = db
      .transaction(tx => staffOutcomeEmails(tx, ctx, input))
      .then(
        emails => emails,
        (error: unknown) => error,
      )
    await new Promise(resolve => setTimeout(resolve, 200))
    commit()
    expect(await first).toHaveLength(1)
    expect(await second).toMatchObject({ statusCode: 409, message: expect.stringContaining('già stato comunicato') })
  })

  it('no outcome for a person invited as already approved, who never applied', async () => {
    const actor = { userId: (await makeAdmin(db)).id }
    const { user } = await makeStaff(db, 'approved')
    expect((await staffDetail(db, user.id)).outcome).toMatchObject({ template: null, defaultMessage: '' })
    await expect(staffOutcomeEmails(db, ctx, { userId: user.id, message: 'Ciao', actor })).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('invitata già approvata'),
    })
  })

  it('the detail shows the notes, the proposed message and when the outcome was sent', async () => {
    const admin = await makeAdmin(db)
    const { user } = await makeStaff(db, 'applied', { appliedAt: new Date() })
    await changeStaffStatus(db, ctx, {
      userId: user.id,
      status: 'approved',
      notes: 'Nota interna',
      actor: { userId: admin.id },
    })
    let detail = await staffDetail(db, user.id)
    expect(detail.reviewNotes).toBe('Nota interna')
    expect(detail.reviewedByName).toBe('Giulia Conte')
    // Committed, not in the log yet: it is leaving, nothing to propose (the server would refuse it).
    expect(detail.outcome).toMatchObject({ template: 'staff.approved', queued: true, defaultMessage: '' })
    expect(detail.outcome.sentAt).not.toBeNull()
    // It fails for good: «Comunica l’esito» proposes it.
    await logOutcome(user, 'staff.approved', 'failed')
    detail = await staffDetail(db, user.id)
    expect(detail.outcome).toMatchObject({ sentAt: null, queued: false })
    expect(detail.outcome.defaultMessage.length).toBeGreaterThan(20)

    await logOutcome(user, 'staff.approved', 'simulated')
    detail = await staffDetail(db, user.id)
    expect(detail.outcome.sentAt).not.toBeNull()
    // Nothing left to propose.
    expect(detail.outcome.defaultMessage).toBe('')
  })
})

describe('availability', () => {
  const answers = async (userId: string) =>
    (await db.select().from(t.sessionAvailability).where(eq(t.sessionAvailability.userId, userId))).map(
      row => row.sessionId,
    )

  it('only approved staff answer, once per session, and can take it back', async () => {
    const session = await makeSession(db)
    const applied = await makeStaff(db, 'applied')
    await expect(
      setAvailability(db, { userId: applied.user.id, sessionId: session.id, available: true }, TODAY),
    ).rejects.toMatchObject({ statusCode: 403 })

    const { user } = await makeStaff(db, 'approved')
    await setAvailability(db, { userId: user.id, sessionId: session.id, available: true }, TODAY)
    await setAvailability(db, { userId: user.id, sessionId: session.id, available: true }, TODAY)
    expect(await answers(user.id)).toEqual([session.id])
    await setAvailability(db, { userId: user.id, sessionId: session.id, available: false }, TODAY)
    expect(await answers(user.id)).toEqual([])
  })

  it('refuses sessions already started, concluded or cancelled', async () => {
    const { user } = await makeStaff(db, 'approved')
    const started = await makeSession(db, { startDate: TODAY, endDate: '2026-11-12' })
    const cancelled = await makeSession(db, { status: 'cancelled' })
    for (const session of [started, cancelled]) {
      await expect(
        setAvailability(db, { userId: user.id, sessionId: session.id, available: true }, TODAY),
      ).rejects.toMatchObject({ statusCode: 409 })
    }
    await expect(
      setAvailability(db, { userId: user.id, sessionId: randomUUID(), available: true }, TODAY),
    ).rejects.toMatchObject({ statusCode: 404 })
  })

  it('the staff page lists the sessions not started yet with the answer and the convocation', async () => {
    const june = await makeSession(db, { startDate: '2027-06-21', endDate: '2027-06-27' })
    const july = await makeSession(db, { startDate: '2027-07-12', endDate: '2027-07-18', status: 'draft' })
    await makeSession(db, { startDate: '2026-07-13', endDate: '2026-07-19', status: 'completed' })
    const { user } = await makeStaff(db, 'approved')
    await setAvailability(db, { userId: user.id, sessionId: june.id, available: true }, TODAY)
    await db.insert(t.sessionStaff).values({ sessionId: june.id, userId: user.id, status: 'sent' })
    const mine = await myAvailability(db, { ...UNCONFIRMED, userId: user.id, status: 'approved' }, TODAY)
    expect(mine.canEdit).toBe(true)
    expect(mine.sessions.map(s => [s.id, s.available, s.convoked])).toEqual([
      [june.id, true, true],
      [july.id, false, false],
    ])
    const home = await staffHome(db, await profileStatus(user.id), TODAY)
    expect(home.availability).toEqual({ available: 1, total: 2, toConfirm: 2 })

    // Before approval the sessions are not shown at all.
    expect(await myAvailability(db, { ...UNCONFIRMED, userId: user.id, status: 'applied' }, TODAY)).toEqual({
      canEdit: false,
      confirmedAt: null,
      resetRequestedAt: null,
      sessions: [],
    })
  })

  it('the list counts the sessions ahead and answers for a chosen session', async () => {
    const june = await makeSession(db, { startDate: '2027-06-21', endDate: '2027-06-27' })
    const july = await makeSession(db, { startDate: '2027-07-12', endDate: '2027-07-18' })
    const both = await makeStaff(db, 'approved')
    const julyOnly = await makeStaff(db, 'approved')
    await makeStaff(db, 'approved')
    await db.insert(t.sessionAvailability).values([
      { sessionId: june.id, userId: both.user.id },
      { sessionId: july.id, userId: both.user.id },
      { sessionId: july.id, userId: julyOnly.user.id },
    ])
    const all = await staffList(db, { today: TODAY })
    expect(Object.fromEntries(all.map(row => [row.userId, row.availableSessions]))).toMatchObject({
      [both.user.id]: 2,
      [julyOnly.user.id]: 1,
    })
    expect(all.every(row => row.available === null)).toBe(true)
    const rows = await staffList(db, { today: TODAY, sessionId: june.id })
    expect(rows.filter(row => row.available).map(row => row.userId)).toEqual([both.user.id])
    await expect(staffList(db, { sessionId: randomUUID() })).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('team', () => {
  it('comes with the application and is changed by the administration, audited', async () => {
    const admin = await makeAdmin(db)
    const { user } = await makeStaff(db, 'registered')
    await db.update(t.staffProfiles).set({ team: 'volunteer' }).where(eq(t.staffProfiles.userId, user.id))
    expect((await staffDetail(db, user.id)).team).toBe('volunteer')
    // Even before the application arrives: a wrong link is fixed by the administration.
    await setStaffTeam(db, { userId: user.id, team: 'staff', actor: { userId: admin.id } })
    await setStaffTeam(db, { userId: user.id, team: 'staff', actor: { userId: admin.id } })
    expect((await staffDetail(db, user.id)).team).toBe('staff')
    expect((await auditActions(user.id)).filter(action => action === 'staff.team')).toHaveLength(1)
  })

  it('makes two lists: the staff and the v-team', async () => {
    const staff = await makeStaff(db, 'approved')
    const volunteer = await makeStaff(db, 'approved')
    await db.update(t.staffProfiles).set({ team: 'volunteer' }).where(eq(t.staffProfiles.userId, volunteer.user.id))
    const ids = async (team: 'staff' | 'volunteer') => (await staffList(db, { team })).map(row => row.userId)
    expect(await ids('staff')).toEqual([staff.user.id])
    expect(await ids('volunteer')).toEqual([volunteer.user.id])
    expect(await staffList(db)).toHaveLength(2)
  })
})

describe('convocations', () => {
  it('adds approved staff as drafts, once, and only while the session is open', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const session = await makeSession(db)
    const approved = await makeStaff(db, 'approved')
    const people = [{ userId: approved.user.id, role: 'other' as const }]
    expect(await addConvocations(db, { sessionId: session.id, people, actor })).toEqual({ added: 1, kept: 0 })
    expect(await addConvocations(db, { sessionId: session.id, people, actor })).toEqual({ added: 0, kept: 1 })
    const [row] = await db.select().from(t.sessionStaff)
    expect(row).toMatchObject({ status: 'draft', role: 'other', sentAt: null })

    const applied = await makeStaff(db, 'applied')
    await expect(
      addConvocations(db, {
        sessionId: session.id,
        people: [{ userId: applied.user.id, role: 'activity_lead' }],
        actor,
      }),
    ).rejects.toMatchObject({ statusCode: 409 })

    const closed = await makeSession(db, { status: 'completed' })
    await expect(addConvocations(db, { sessionId: closed.id, people, actor })).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  it('sends the chosen drafts, one email each with the message', async () => {
    const { admin, session, people, ids } = await sessionWithDrafts(2, { title: 'Sessione di luglio' })
    const result = await sendConvocations(db, ctx, {
      sessionId: session.id,
      ids,
      message: '<p>Ti <strong>aspettiamo</strong>.</p>',
      actor: { userId: admin.id },
    })
    expect(result.sent).toBe(2)
    expect(result.emails.map(email => email.to).sort()).toEqual(people.map(p => p.user.email).sort())
    for (const email of result.emails) {
      expect(email).toMatchObject({ template: 'staff.convocation', sessionId: session.id })
      expect(email.html).toContain('Sessione di luglio')
      expect(email.html).toContain('Ti <strong>aspettiamo</strong>.')
      expect(email.html).toContain('https://gestionale.test/staff/convocazioni')
    }
    const row = await convocation(ids[0]!)
    expect(row).toMatchObject({ status: 'sent', message: '<p>Ti <strong>aspettiamo</strong>.</p>' })
    expect(row!.sentAt).toBeInstanceOf(Date)

    await expect(
      sendConvocations(db, ctx, { sessionId: session.id, ids, actor: { userId: admin.id } }),
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('a draft of someone no longer approved is not sent', async () => {
    const { admin, session, people, ids } = await sessionWithDrafts(2)
    await db.update(t.staffProfiles).set({ status: 'inactive' }).where(eq(t.staffProfiles.userId, people[0]!.user.id))
    const result = await sendConvocations(db, ctx, { sessionId: session.id, ids, actor: { userId: admin.id } })
    expect(result).toMatchObject({ sent: 1, skipped: 1 })
    const data = await sessionStaffData(db, session.id)
    expect(data.convocations.find(c => c.userId === people[0]!.user.id)).toMatchObject({
      status: 'draft',
      sendable: false,
    })
  })

  it('ids from another session are refused', async () => {
    const first = await sessionWithDrafts(1)
    const second = await sessionWithDrafts(1)
    await expect(
      sendConvocations(db, ctx, { sessionId: first.session.id, ids: second.ids, actor: { userId: first.admin.id } }),
    ).rejects.toMatchObject({ statusCode: 404 })
  })

  it('the lists carry the phone of the account, for the WhatsApp chat', async () => {
    const { session, people } = await sessionWithDrafts(1)
    const { id: userId } = people[0]!.user
    await db.update(t.users).set({ phone: '333 1234567' }).where(eq(t.users.id, userId))
    expect((await staffList(db)).find(row => row.userId === userId)!.phone).toBe('333 1234567')
    expect((await sessionStaffData(db, session.id)).convocations[0]!.phone).toBe('333 1234567')
  })

  it('staff never see the drafts', async () => {
    const { people } = await sessionWithDrafts(1)
    expect(await myConvocations(db, people[0]!.user.id, { approved: true })).toEqual([])
  })

  it('accepting without a contract confirms the convocation', async () => {
    const { id, person, session } = await sentConvocation()
    const result = await answerConvocation(db, ctx, { id, userId: person.user.id, answer: 'accept' })
    expect(result).toEqual({ emails: [], signatureRequestId: null })
    expect((await convocation(id))!.status).toBe('accepted')
    const data = await sessionStaffData(db, session.id)
    expect(data.convocations[0]).toMatchObject({ contract: 'none', confirmed: true })
    expect(await db.select().from(t.signatureRequests)).toHaveLength(0)
  })

  it('accepting with a contract creates the signature request and its email', async () => {
    const contract = await makeDocument(db, { title: 'Contratto della sessione' })
    const { id, person, session } = await sentConvocation({ contractDocumentId: contract.id })
    const result = await answerConvocation(db, ctx, { id, userId: person.user.id, answer: 'accept' })

    const [request] = await db.select().from(t.signatureRequests)
    expect(request).toMatchObject({
      documentId: contract.id,
      userId: person.user.id,
      sessionId: session.id,
      status: 'pending',
    })
    expect(result.signatureRequestId).toBe(request!.id)
    expect(result.emails).toHaveLength(1)
    expect(result.emails[0]).toMatchObject({
      template: 'signature.request',
      to: person.user.email,
      sessionId: session.id,
    })
    expect(result.emails[0]!.html).toContain(`/firma/${request!.id}`)

    let data = await sessionStaffData(db, session.id)
    expect(data.convocations[0]).toMatchObject({ status: 'accepted', contract: 'pending', confirmed: false })
    const [mine] = await myConvocations(db, person.user.id, { approved: true })
    expect(mine).toMatchObject({ contract: 'pending', contractRequestId: request!.id, confirmed: false })

    await db.update(t.signatureRequests).set({ status: 'signed' }).where(eq(t.signatureRequests.id, request!.id))
    data = await sessionStaffData(db, session.id)
    expect(data.convocations[0]).toMatchObject({ contract: 'signed', confirmed: true })
  })

  it('declining keeps the reason; a convocation is answered once, only by its person', async () => {
    const { id, person } = await sentConvocation()
    const stranger = await makeStaff(db, 'approved')
    await expect(answerConvocation(db, ctx, { id, userId: stranger.user.id, answer: 'accept' })).rejects.toMatchObject({
      statusCode: 404,
    })

    await answerConvocation(db, ctx, { id, userId: person.user.id, answer: 'decline', reason: ' Ho un esame ' })
    expect(await convocation(id)).toMatchObject({ status: 'declined', declineReason: 'Ho un esame' })
    await expect(answerConvocation(db, ctx, { id, userId: person.user.id, answer: 'accept' })).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  it('an inactive person still sees a sent convocation but cannot answer it', async () => {
    const { id, person } = await sentConvocation()
    await db.update(t.staffProfiles).set({ status: 'inactive' }).where(eq(t.staffProfiles.userId, person.user.id))
    const [mine] = await myConvocations(db, person.user.id, { approved: false })
    expect(mine).toMatchObject({ id, status: 'sent', answerable: false })
    const home = await staffHome(db, await profileStatus(person.user.id), TODAY)
    expect(home.toAnswer).toHaveLength(0)
    await expect(answerConvocation(db, ctx, { id, userId: person.user.id, answer: 'accept' })).rejects.toMatchObject({
      statusCode: 403,
    })
  })

  it('a draft cannot be answered and a closed session refuses answers', async () => {
    const { people, ids } = await sessionWithDrafts(1)
    await expect(
      answerConvocation(db, ctx, { id: ids[0]!, userId: people[0]!.user.id, answer: 'accept' }),
    ).rejects.toMatchObject({ statusCode: 404 })

    const { id, person, session } = await sentConvocation()
    await db.update(t.campSessions).set({ status: 'cancelled' }).where(eq(t.campSessions.id, session.id))
    await expect(answerConvocation(db, ctx, { id, userId: person.user.id, answer: 'accept' })).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  it('cancelling: a draft is removed silently, a sent one emails, an accepted one also withdraws the contract', async () => {
    const { admin, ids } = await sessionWithDrafts(1)
    expect(await cancelConvocation(db, ctx, { id: ids[0]!, actor: { userId: admin.id } })).toEqual({
      emails: [],
      removed: true,
    })
    expect(await convocation(ids[0]!)).toBeUndefined()

    const contract = await makeDocument(db)
    const sent = await sentConvocation({ contractDocumentId: contract.id })
    await answerConvocation(db, ctx, { id: sent.id, userId: sent.person.user.id, answer: 'accept' })
    const result = await cancelConvocation(db, ctx, { id: sent.id, actor: { userId: sent.admin.id } })
    expect(result.removed).toBe(false)
    expect(result.emails).toHaveLength(1)
    expect(result.emails[0]).toMatchObject({ template: 'staff.convocation_cancelled', to: sent.person.user.email })
    expect((await convocation(sent.id))!.status).toBe('cancelled')
    const [request] = await db
      .select()
      .from(t.signatureRequests)
      .where(and(eq(t.signatureRequests.userId, sent.person.user.id), eq(t.signatureRequests.documentId, contract.id)))
    expect(request!.status).toBe('cancelled')

    await expect(cancelConvocation(db, ctx, { id: sent.id, actor: { userId: sent.admin.id } })).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  it('a declined person can be convoked again; accepting again reopens the contract request', async () => {
    const contract = await makeDocument(db)
    const { id, person, session, admin } = await sentConvocation({ contractDocumentId: contract.id })
    const actor = { userId: admin.id }
    await answerConvocation(db, ctx, { id, userId: person.user.id, answer: 'accept' })
    await cancelConvocation(db, ctx, { id, actor })

    const again = await addConvocations(db, {
      sessionId: session.id,
      people: [{ userId: person.user.id, role: 'activity_lead' }],
      actor,
    })
    expect(again.added).toBe(1)
    expect(await convocation(id)).toMatchObject({ status: 'draft', role: 'activity_lead', sentAt: null, message: null })
    await sendConvocations(db, ctx, { sessionId: session.id, ids: [id], actor })
    const result = await answerConvocation(db, ctx, { id, userId: person.user.id, answer: 'accept' })
    expect(result.emails).toHaveLength(1)
    const requests = await db.select().from(t.signatureRequests)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.status).toBe('pending')
  })

  it('a contract shared by sessions stays to sign while an accepted convocation in an open session needs it', async () => {
    const contract = await makeDocument(db)
    const shared = { contractDocumentId: contract.id }
    const { actor, sessions, ids } = await acceptedInSessions(shared, shared, shared)
    const requests = () => db.select().from(t.signatureRequests)
    expect(await requests()).toHaveLength(1)
    await db.update(t.campSessions).set({ status: 'completed' }).where(eq(t.campSessions.id, sessions[2]!.id))

    // Cancelling the first session (the cascade of a session move): the second one still needs it.
    await cancelSessionConvocations(db, ctx, { sessionId: sessions[0]!.id, actor })
    expect((await requests()).map(row => row.status)).toEqual(['pending'])
    expect((await convocation(ids[0]!))!.status).toBe('cancelled')

    // The last open one goes: a session already over does not keep the contract to sign.
    await cancelConvocation(db, ctx, { id: ids[1]!, actor })
    expect((await requests()).map(row => row.status)).toEqual(['cancelled'])
  })

  it('accepting never requests an archived contract; a document to read is emailed as such', async () => {
    const archived = await makeDocument(db, { archivedAt: new Date() })
    const first = await sentConvocation({ contractDocumentId: archived.id })
    expect(await answerConvocation(db, ctx, { id: first.id, userId: first.person.user.id, answer: 'accept' })).toEqual({
      emails: [],
      signatureRequestId: null,
    })
    expect(await db.select().from(t.signatureRequests)).toHaveLength(0)

    const toRead = await makeDocument(db, { title: 'Regolamento', requiresSignature: false })
    const second = await sentConvocation({ contractDocumentId: toRead.id })
    const result = await answerConvocation(db, ctx, { id: second.id, userId: second.person.user.id, answer: 'accept' })
    expect(result.emails.map(email => email.subject)).toEqual(['Da leggere: «Regolamento»'])
  })

  it('the cancellation dialog knows whether its email reaches the person', async () => {
    const { session, people, ids, admin } = await sessionWithDrafts(2)
    const actor = { userId: admin.id }
    await sendConvocations(db, ctx, { sessionId: session.id, ids, actor })
    const [inactive, disabled] = people
    await db.update(t.staffProfiles).set({ status: 'inactive' }).where(eq(t.staffProfiles.userId, inactive!.user.id))
    await db.update(t.users).set({ status: 'disabled' }).where(eq(t.users.id, disabled!.user.id))
    const outcome = []
    for (const c of (await sessionStaffData(db, session.id)).convocations) {
      const { emails } = await cancelConvocation(db, ctx, { id: c.id, actor })
      outcome.push({ userId: c.userId, sendable: c.sendable, emails: emails.length })
    }
    expect(outcome).toEqual(
      expect.arrayContaining([
        { userId: inactive!.user.id, sendable: true, emails: 1 },
        { userId: disabled!.user.id, sendable: false, emails: 0 },
      ]),
    )
  })

  it('the role changes while the convocation is open', async () => {
    const { admin, ids } = await sessionWithDrafts(1)
    await setConvocationRole(db, { id: ids[0]!, role: 'activity_lead', actor: { userId: admin.id } })
    expect((await convocation(ids[0]!))!.role).toBe('activity_lead')
    await db.update(t.sessionStaff).set({ status: 'declined' }).where(eq(t.sessionStaff.id, ids[0]!))
    await expect(
      setConvocationRole(db, { id: ids[0]!, role: 'other', actor: { userId: admin.id } }),
    ).rejects.toMatchObject({ statusCode: 409 })
  })

  it('the Staff tab offers only who is available for the session, with their team', async () => {
    const admin = await makeAdmin(db)
    const session = await makeSession(db)
    const volunteer = await makeStaff(db, 'approved')
    const staff = await makeStaff(db, 'approved')
    const notAvailable = await makeStaff(db, 'approved')
    const applied = await makeStaff(db, 'applied')
    await db.update(t.staffProfiles).set({ team: 'volunteer' }).where(eq(t.staffProfiles.userId, volunteer.user.id))
    await db
      .insert(t.sessionAvailability)
      .values([volunteer, staff, applied].map(person => ({ sessionId: session.id, userId: person.user.id })))
    const data = await sessionStaffData(db, session.id)
    // Each team adds from its own list: the order between the two does not matter.
    expect(Object.fromEntries(data.available.map(person => [person.userId, person.team]))).toEqual({
      [staff.user.id]: 'staff',
      [volunteer.user.id]: 'volunteer',
    })

    // A person convoked without (or after withdrawing) availability shows it on the convocation.
    await addConvocations(db, {
      sessionId: session.id,
      people: [
        { userId: staff.user.id, role: 'coordinator' },
        { userId: notAvailable.user.id, role: 'other' },
      ],
      actor: { userId: admin.id },
    })
    const after = await sessionStaffData(db, session.id)
    expect(after.available.map(person => person.userId)).toEqual([volunteer.user.id])
    expect(Object.fromEntries(after.convocations.map(c => [c.userId, [c.available, c.role]]))).toEqual({
      [staff.user.id]: [true, 'coordinator'],
      [notAvailable.user.id]: [false, 'other'],
    })
  })
})
