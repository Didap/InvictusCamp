// Roles of staff and v-team and tags of the «Valutazione» against a real database (docs/spec.md 3.4): the
// administration creates, renames and deletes them; deleting takes them away from profiles and convocations;
// the coordinator stays. Names are unique per test: these tables survive truncateAll (migration 0023 fills them).
import { SYSTEM } from '../../server/domain/admin-areas'
import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  addConvocations,
  sessionStaffData,
  setConvocationRole,
  setStaffRoles,
  setStaffTags,
  setStaffTeam,
  staffDetail,
  staffList,
} from '../../server/domain/staff'
import {
  checkLabels,
  createStaffRole,
  createStaffTag,
  deleteStaffLabel,
  renameStaffRole,
  staffLabels,
  updateStaffTag,
} from '../../server/domain/staff-labels'
import { COORDINATOR_ROLE, GROUP_LEAD_ROLE } from '../../shared/utils/constants'
import { makeAdmin, makeSession, makeStaff, t, useTestDb } from './helpers'

const db = useTestDb()
const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`

async function profile(userId: string) {
  const [row] = await db.select().from(t.staffProfiles).where(eq(t.staffProfiles.userId, userId))
  return row!
}

describe('roles', () => {
  it('come from migration 0023 with the keys of the old list, and new ones go last', async () => {
    const admin = await makeAdmin(db)
    const before = await staffLabels(db, SYSTEM)
    expect(before.roles.slice(0, 4).map(role => role.id)).toEqual([
      'coordinator',
      'group_lead',
      'activity_lead',
      'other',
    ])
    const name = unique('Fotografo')
    const id = await createStaffRole(db, { name, team: 'staff' }, { userId: admin.id })
    const after = await staffLabels(db, SYSTEM)
    expect(after.roles.at(-1)).toMatchObject({ id, name, people: 0, convocations: 0 })
    await deleteStaffLabel(db, 'role', id, { userId: admin.id })
  })

  it('refuse a name already taken, whatever the case', async () => {
    const admin = await makeAdmin(db)
    const name = unique('Cuoco')
    const id = await createStaffRole(db, { name, team: 'staff' }, { userId: admin.id })
    await expect(
      createStaffRole(db, { name: name.toUpperCase(), team: 'staff' }, { userId: admin.id }),
    ).rejects.toMatchObject({
      statusCode: 409,
    })
    await expect(renameStaffRole(db, 'other', { name }, { userId: admin.id })).rejects.toMatchObject({
      statusCode: 409,
    })
    // Renaming to itself (another case) is fine.
    await renameStaffRole(db, id, { name: name.toUpperCase() }, { userId: admin.id })
    await deleteStaffLabel(db, 'role', id, { userId: admin.id })
  })

  it('deleting one takes it from profiles and convocations, with the count in the audit', async () => {
    const admin = await makeAdmin(db)
    const id = await createStaffRole(db, { name: unique('Bagnino'), team: 'staff' }, { userId: admin.id })
    const { user } = await makeStaff(db, 'approved')
    await db
      .update(t.staffProfiles)
      .set({ roles: [id, 'other'] })
      .where(eq(t.staffProfiles.userId, user.id))
    const session = await makeSession(db)
    await db.insert(t.sessionAvailability).values({ sessionId: session.id, userId: user.id })
    await addConvocations(db, {
      sessionId: session.id,
      people: [{ userId: user.id, role: id }],
      actor: { userId: admin.id },
    })
    expect((await staffLabels(db, SYSTEM)).roles.find(role => role.id === id)).toMatchObject({
      people: 1,
      convocations: 1,
    })

    await deleteStaffLabel(db, 'role', id, { userId: admin.id })
    expect((await profile(user.id)).roles).toEqual(['other'])
    const [convocation] = await db.select().from(t.sessionStaff).where(eq(t.sessionStaff.userId, user.id))
    expect(convocation!.role).toBeNull()
    const [audit] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'staff_role.delete'))
    expect(audit).toMatchObject({ entityId: null, data: { id, people: 1, convocations: [convocation!.id] } })
  })

  it('the coordinator and the group lead cannot be deleted, only renamed', async () => {
    const admin = await makeAdmin(db)
    for (const id of [COORDINATOR_ROLE, GROUP_LEAD_ROLE]) {
      await expect(deleteStaffLabel(db, 'role', id, { userId: admin.id })).rejects.toMatchObject({ statusCode: 409 })
    }
    await renameStaffRole(db, COORDINATOR_ROLE, { name: 'Coordinatore di squadra' }, { userId: admin.id })
    expect((await staffLabels(db, SYSTEM)).roles[0]!.name).toBe('Coordinatore di squadra')
    await renameStaffRole(db, COORDINATOR_ROLE, { name: 'Coordinatore' }, { userId: admin.id })
  })

  it('a role that does not exist is refused on a person and on a convocation', async () => {
    const admin = await makeAdmin(db)
    await expect(checkLabels(db, 'role', ['other', 'chef'])).rejects.toMatchObject({ statusCode: 409 })
    expect(await checkLabels(db, 'role', ['other', 'other'])).toEqual(['other'])
    const { user } = await makeStaff(db, 'approved')
    await expect(
      setStaffRoles(db, { userId: user.id, roles: ['chef'], actor: { userId: admin.id } }),
    ).rejects.toMatchObject({ statusCode: 409 })
    const session = await makeSession(db)
    await expect(
      addConvocations(db, {
        sessionId: session.id,
        people: [{ userId: user.id, role: 'chef' }],
        actor: { userId: admin.id },
      }),
    ).rejects.toMatchObject({ statusCode: 409 })
  })
})

describe('roles of the v-team', () => {
  /** A volunteer, approved. */
  async function makeVolunteer() {
    const { user } = await makeStaff(db, 'approved')
    await db.update(t.staffProfiles).set({ team: 'volunteer' }).where(eq(t.staffProfiles.userId, user.id))
    return user
  }

  it('are only its own: never «Responsabile» nor coordinator', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    expect((await staffLabels(db, SYSTEM)).roles.filter(role => role.team === 'volunteer')).toMatchObject([
      { id: 'volunteer_technical', name: 'V-team tecnico' },
    ])
    const user = await makeVolunteer()
    for (const role of [COORDINATOR_ROLE, GROUP_LEAD_ROLE, 'activity_lead', 'other']) {
      await expect(setStaffRoles(db, { userId: user.id, roles: [role], actor })).rejects.toMatchObject({
        statusCode: 409,
      })
    }
    await setStaffRoles(db, { userId: user.id, roles: ['volunteer_technical'], actor })
    expect((await profile(user.id)).roles).toEqual(['volunteer_technical'])
    // Nor the other way round.
    const { user: staff } = await makeStaff(db, 'approved')
    await expect(setStaffRoles(db, { userId: staff.id, roles: ['volunteer_technical'], actor })).rejects.toMatchObject({
      statusCode: 409,
      message: '«V-team tecnico» non è un ruolo dello staff',
    })
  })

  it('in a session too, where the role can be none', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const user = await makeVolunteer()
    const session = await makeSession(db)
    const add = (role: string | null) =>
      addConvocations(db, { sessionId: session.id, people: [{ userId: user.id, role }], actor })
    await expect(add(COORDINATOR_ROLE)).rejects.toMatchObject({ statusCode: 409 })
    await add('volunteer_technical')
    const row = async () => (await db.select().from(t.sessionStaff).where(eq(t.sessionStaff.userId, user.id)))[0]!
    const { id } = await row()
    await expect(setConvocationRole(db, { id, role: GROUP_LEAD_ROLE, actor })).rejects.toMatchObject({
      statusCode: 409,
    })
    expect((await row()).role).toBe('volunteer_technical')
    await setConvocationRole(db, { id, role: null, actor })
    expect((await row()).role).toBeNull()
  })

  it('a name can be in both teams', async () => {
    const admin = await makeAdmin(db)
    const name = unique('Cucina')
    const ids = [
      await createStaffRole(db, { name, team: 'staff' }, { userId: admin.id }),
      await createStaffRole(db, { name, team: 'volunteer' }, { userId: admin.id }),
    ]
    for (const id of ids) await deleteStaffLabel(db, 'role', id, { userId: admin.id })
  })

  it('a person who passes to the v-team loses the staff’s roles and the group, in the sessions still open', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id }
    const { user } = await makeStaff(db, 'approved')
    await setStaffRoles(db, { userId: user.id, roles: [GROUP_LEAD_ROLE], actor })
    const open = await makeSession(db, { status: 'inviting' })
    const closed = await makeSession(db, { status: 'completed' })
    const values = {
      userId: user.id,
      status: 'accepted' as const,
      role: GROUP_LEAD_ROLE,
      activityGroup: 'red' as const,
    }
    await db.insert(t.sessionStaff).values([open, closed].map(session => ({ ...values, sessionId: session.id })))
    await setStaffTeam(db, { userId: user.id, team: 'volunteer', actor })
    expect((await profile(user.id)).roles).toEqual([])
    const rows = await db.select().from(t.sessionStaff).where(eq(t.sessionStaff.userId, user.id))
    const of = (sessionId: string) => rows.find(row => row.sessionId === sessionId)!
    expect(of(open.id)).toMatchObject({ role: null, activityGroup: null })
    expect(of(closed.id)).toMatchObject({ role: GROUP_LEAD_ROLE, activityGroup: 'red' })
    const [audit] = await db
      .select()
      .from(t.auditLog)
      .where(and(eq(t.auditLog.action, 'staff.team'), eq(t.auditLog.entityId, user.id)))
    expect(audit!.data).toEqual({ from: 'staff', to: 'volunteer', dropped: [GROUP_LEAD_ROLE] })
  })
})

describe('roles of a person', () => {
  it('are the administration’s, audited', async () => {
    const admin = await makeAdmin(db)

    const { user } = await makeStaff(db, 'applied')
    await setStaffRoles(db, { userId: user.id, roles: ['group_lead', 'other'], actor: { userId: admin.id } })
    expect((await profile(user.id)).roles).toEqual(['group_lead', 'other'])
    // The same roles again write nothing.
    await setStaffRoles(db, { userId: user.id, roles: ['other', 'group_lead'], actor: { userId: admin.id } })
    const audits = await db.select().from(t.auditLog).where(eq(t.auditLog.entityId, user.id))
    expect(audits.map(row => row.action)).toEqual(['staff.roles'])
  })
})

describe('tags of the «Valutazione»', () => {
  it('are given to people, shown in the list, the detail and the people to add, and taken away on delete', async () => {
    const admin = await makeAdmin(db)
    const leader = await createStaffTag(db, { name: unique('Leader'), color: 'info' }, { userId: admin.id })
    const top = await createStaffTag(db, { name: unique('Top'), color: 'success' }, { userId: admin.id })
    const { user } = await makeStaff(db, 'approved')
    await db.update(t.staffProfiles).set({ birthDate: '1990-05-01' }).where(eq(t.staffProfiles.userId, user.id))
    await setStaffTags(db, { userId: user.id, tags: [leader, top], actor: { userId: admin.id } })

    const [row] = (await staffList(db)).filter(person => person.userId === user.id)
    expect(row).toMatchObject({ tags: [leader, top], birthDate: '1990-05-01' })
    expect((await staffDetail(db, user.id, SYSTEM)).tags).toEqual([leader, top])
    const session = await makeSession(db)
    await db.insert(t.sessionAvailability).values({ sessionId: session.id, userId: user.id })
    expect((await sessionStaffData(db, session.id, SYSTEM)).available[0]).toMatchObject({
      tags: [leader, top],
      birthDate: '1990-05-01',
    })
    expect((await staffLabels(db, SYSTEM)).tags.find(tag => tag.id === leader)).toMatchObject({
      color: 'info',
      people: 1,
    })

    await updateStaffTag(db, leader, { name: unique('Guida'), color: 'warning' }, { userId: admin.id })
    await deleteStaffLabel(db, 'tag', top, { userId: admin.id })
    expect((await profile(user.id)).tags).toEqual([leader])
    await deleteStaffLabel(db, 'tag', leader, { userId: admin.id })
    expect((await profile(user.id)).tags).toEqual([])
  })

  it('a tag deleted meanwhile is refused', async () => {
    const admin = await makeAdmin(db)
    const { user } = await makeStaff(db, 'approved')
    await expect(
      setStaffTags(db, { userId: user.id, tags: [randomUUID()], actor: { userId: admin.id } }),
    ).rejects.toMatchObject({ statusCode: 409 })
  })
})
