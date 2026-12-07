// The «Anagrafica» (docs/spec.md 3.16): contacts, groups, the bulk import and the bulk actions.
import { and, eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  bulkContacts,
  confirmAddress,
  contactsForExport,
  contactSubscription,
  createContact,
  createContactGroup,
  deleteContactGroup,
  enterRegistry,
  importContacts,
  listContactGroups,
  listContacts,
  renameContactGroup,
  setUnsubscribed,
  updateContact,
} from '../../server/domain/contacts'
import { approveApplications, changeStaffStatus, setStaffTeam } from '../../server/domain/staff'
import { deleteUser, restoreUser } from '../../server/domain/users'
import { contactListQuery } from '../../shared/schemas/contacts'
import { makeAdmin, makeFamily, makeSession, makeStaff, makeUser, t, useTestDb } from './helpers'

const db = useTestDb()
const ctx = { appUrl: 'http://localhost:3080' }

async function setup() {
  const admin = await makeAdmin(db)
  return { userId: admin.id, ip: '127.0.0.1' }
}

const list = (query: Record<string, unknown> = {}) => listContacts(db, contactListQuery.parse(query))
const emails = async (query: Record<string, unknown> = {}) => (await list(query)).items.map(item => item.email)

describe('contacts', () => {
  it('adds a contact with its groups and finds its account by the email', async () => {
    const actor = await setup()
    await makeUser(db, { email: 'mario@example.it', role: 'family' })
    const group = await createContactGroup(db, { name: 'Famiglie 2026' }, actor)
    const id = await createContact(
      db,
      {
        kind: 'family',
        firstName: 'Mario',
        lastName: 'Rossi',
        email: 'mario@example.it',
        groupIds: [group],
        unsubscribed: false,
      },
      actor,
    )
    const [item] = (await list()).items
    expect(item).toMatchObject({ id, kind: 'family', groupIds: [group], accountRole: 'family' })

    await expect(
      createContact(
        db,
        { kind: 'staff', firstName: '', lastName: '', email: 'mario@example.it', groupIds: [], unsubscribed: false },
        actor,
      ),
    ).rejects.toMatchObject({ statusCode: 409 })

    await updateContact(
      db,
      id,
      {
        kind: 'supporter',
        firstName: 'Mario',
        lastName: 'Rossi',
        email: 'mario@example.it',
        groupIds: [],
        unsubscribed: false,
      },
      actor,
    )
    expect((await list()).items[0]).toMatchObject({ kind: 'supporter', groupIds: [], unsubscribed: false })
  })

  it('imports a list once per email, updating the existing ones only when asked', async () => {
    const actor = await setup()
    const group = await createContactGroup(db, { name: 'Newsletter' }, actor)
    await createContact(
      db,
      { kind: 'other', firstName: 'Anna', lastName: '', email: 'anna@example.it', groupIds: [], unsubscribed: false },
      actor,
    )
    const rows = [
      { firstName: 'Mario', lastName: 'Rossi', email: 'mario@example.it', kind: null },
      { firstName: '', lastName: 'Bianchi', email: 'anna@example.it', kind: 'staff' as const },
      { firstName: 'Luca', lastName: '', email: 'luca@example.it', kind: 'volunteer' as const },
    ]
    expect(await importContacts(db, { rows, kind: 'family', groupIds: [group], update: false }, actor)).toEqual({
      created: 2,
      existing: 1,
      updated: 0,
    })
    const items = (await list()).items
    expect(items.map(item => [item.email, item.kind, item.firstName, item.lastName])).toEqual([
      ['mario@example.it', 'family', 'Mario', 'Rossi'],
      ['anna@example.it', 'other', 'Anna', ''],
      ['luca@example.it', 'volunteer', 'Luca', ''],
    ])
    expect(items.every(item => item.groupIds.includes(group))).toBe(true)

    // With `update`, a row without a type keeps the contact's: Mario stays a family, not «Altro».
    expect(await importContacts(db, { rows, kind: 'other', groupIds: [], update: true }, actor)).toEqual({
      created: 0,
      existing: 3,
      updated: 1,
    })
    const anna = (await list({ q: 'anna' })).items[0]
    expect(anna).toMatchObject({ kind: 'staff', firstName: 'Anna', lastName: 'Bianchi' })
    expect((await list({ q: 'mario' })).items[0]).toMatchObject({ kind: 'family' })
  })

  it('filters by name, type and group, and acts on the ones ticked or on every one found', async () => {
    const actor = await setup()
    const donors = await createContactGroup(db, { name: 'Donatori' }, actor)
    const rows = ['a', 'b', 'c', 'd'].map((letter, index) => ({
      firstName: `Nome ${letter}`,
      lastName: `Cognome ${letter}`,
      email: `${letter}@example.it`,
      kind: index < 2 ? ('supporter' as const) : ('family' as const),
    }))
    await importContacts(db, { rows, kind: 'other', groupIds: [], update: false }, actor)
    expect(await emails({ kind: 'supporter' })).toEqual(['a@example.it', 'b@example.it'])
    expect(await emails({ q: 'cognome c' })).toEqual(['c@example.it'])

    expect(
      await bulkContacts(
        db,
        { selection: { filter: { kind: 'supporter' } }, action: 'add_to_group', groupId: donors },
        actor,
      ),
    ).toBe(2)
    expect(await emails({ group: donors })).toEqual(['a@example.it', 'b@example.it'])
    expect(await emails({ group: 'none' })).toEqual(['c@example.it', 'd@example.it'])

    const [a] = (await list({ q: 'a@' })).items
    expect(
      await bulkContacts(db, { selection: { ids: [a!.id] }, action: 'remove_from_group', groupId: donors }, actor),
    ).toBe(1)
    expect(await bulkContacts(db, { selection: { filter: {} }, action: 'set_kind', kind: 'family' }, actor)).toBe(2)
    expect((await contactsForExport(db, { group: donors })).map(row => [row.email, row.groups])).toEqual([
      ['b@example.it', 'Donatori'],
    ])
    expect(await bulkContacts(db, { selection: { filter: { q: 'a@' } }, action: 'delete' }, actor)).toBe(1)
    // Deleted with others or alone, the email stays in the log, to show the deletion.
    const [deleted] = await db
      .select({ data: t.auditLog.data })
      .from(t.auditLog)
      .where(and(eq(t.auditLog.action, 'contact.bulk'), sql`${t.auditLog.data} ->> 'action' = 'delete'`))
    expect(deleted!.data).toMatchObject({ count: 1, emails: [expect.stringContaining('a@')] })
    expect((await list()).total).toBe(3)
  })

  it('renames and deletes groups; their contacts stay', async () => {
    const actor = await setup()
    const group = await createContactGroup(db, { name: 'Scuole' }, actor)
    await expect(createContactGroup(db, { name: 'scuole' }, actor)).rejects.toMatchObject({ statusCode: 409 })
    await createContact(
      db,
      { kind: 'partner', firstName: '', lastName: '', email: 's@example.it', groupIds: [group], unsubscribed: false },
      actor,
    )
    await renameContactGroup(db, group, { name: 'Scuole e enti' }, actor)
    expect(await listContactGroups(db)).toEqual([{ id: group, name: 'Scuole e enti', count: 1 }])
    await deleteContactGroup(db, group, actor)
    expect(await listContactGroups(db)).toEqual([])
    expect((await list()).items[0]?.groupIds).toEqual([])
    const audits = await db.select({ action: t.auditLog.action }).from(t.auditLog)
    expect(audits.map(row => row.action)).toEqual(
      expect.arrayContaining(['contact_group.create', 'contact_group.rename', 'contact_group.delete']),
    )
  })
})

describe('the contacts of the accounts', () => {
  it('a family enters with its address confirmed, once; staff and v-team when approved', async () => {
    const family = await makeFamily(db)
    await db.update(t.users).set({ emailVerifiedAt: null }).where(eq(t.users.id, family.user.id))
    await enterRegistry(db, [family.user.id])
    expect(await emails()).toEqual([])
    await confirmAddress(db, family.user.id)
    expect((await list()).items).toMatchObject([{ kind: 'family', email: family.user.email, accountRole: 'family' }])
    // Deleted by the administration: confirming again (a password reset) does not bring it back.
    await db.delete(t.contacts)
    await confirmAddress(db, family.user.id)
    expect(await emails()).toEqual([])

    const actor = await setup()
    const candidate = await makeStaff(db, 'applied')
    const volunteer = await makeStaff(db, 'applied')
    await db.update(t.staffProfiles).set({ team: 'volunteer' }).where(eq(t.staffProfiles.userId, volunteer.user.id))
    await confirmAddress(db, candidate.user.id)
    expect(await emails()).toEqual([])
    await approveApplications(db, ctx, { userIds: [candidate.user.id], actor })
    await changeStaffStatus(db, ctx, { userId: volunteer.user.id, status: 'approved', actor })
    const byEmail = new Map((await list()).items.map(item => [item.email, item.kind]))
    expect(byEmail).toEqual(
      new Map([
        [candidate.user.email, 'staff'],
        [volunteer.user.email, 'volunteer'],
      ]),
    )
    await setStaffTeam(db, { userId: candidate.user.id, team: 'volunteer', actor })
    expect(await emails({ kind: 'volunteer' })).toContain(candidate.user.email)
  })
})

describe('a deleted account', () => {
  it('leaves the registry, unless it has a type of its own, and enters again when restored', async () => {
    const actor = await setup()
    const session = await makeSession(db)
    const { user, family } = await makeFamily(db)
    await db.update(t.users).set({ passwordHash: 'x' }).where(eq(t.users.id, user.id))
    // A session to keep it: deleted, not erased.
    await db
      .insert(t.sessionFamilies)
      .values({ sessionId: session.id, familyId: family.id, kind: 'slot', status: 'confirmed' })
    const partner = await makeStaff(db)
    await db.insert(t.sessionStaff).values({ sessionId: session.id, userId: partner.user.id, status: 'declined' })
    await enterRegistry(db, [user.id, partner.user.id])
    await db.update(t.contacts).set({ kind: 'partner' }).where(eq(t.contacts.email, partner.user.email))
    expect((await emails()).sort()).toEqual([user.email, partner.user.email].sort())

    for (const id of [user.id, partner.user.id]) await deleteUser(db, ctx, id, { erase: false }, actor)
    expect(await emails()).toEqual([partner.user.email])
    await enterRegistry(db, [user.id])
    expect(await emails()).toEqual([partner.user.email])
    await restoreUser(db, user.id, actor)
    expect((await emails()).sort()).toEqual([user.email, partner.user.email].sort())
  })
})

describe('unsubscribing', () => {
  const row = (email: string) => ({ firstName: 'Mario', lastName: 'Rossi', email, kind: null })

  it('from the link, audited once, and back; an import changes nothing', async () => {
    const actor = await setup()
    await importContacts(db, { rows: [row('mario@example.it')], kind: 'family', groupIds: [], update: false }, actor)
    const id = (await list()).items[0]!.id
    expect(await contactSubscription(db, id)).toEqual({ email: 'm•••@example.it', unsubscribed: false })
    await setUnsubscribed(db, id, true, { ip: '127.0.0.1' })
    await setUnsubscribed(db, id, true, { ip: '127.0.0.1' })
    await importContacts(db, { rows: [row('mario@example.it')], kind: 'family', groupIds: [], update: true }, actor)
    expect(await contactSubscription(db, id)).toMatchObject({ unsubscribed: true })
    expect((await list()).items[0]!.unsubscribed).toBe(true)
    expect((await contactsForExport(db, {}))[0]!.unsubscribed).toBe(true)
    // A form opened before the click does not undo it: it sends the choice only when changed.
    await updateContact(
      db,
      id,
      { kind: 'family', firstName: 'M', lastName: '', email: 'mario@example.it', groupIds: [] },
      actor,
    )
    expect(await contactSubscription(db, id)).toMatchObject({ unsubscribed: true })
    await setUnsubscribed(db, id, false, {})
    expect(await contactSubscription(db, id)).toMatchObject({ unsubscribed: false })
    const audited = await db.select().from(t.auditLog).where(eq(t.auditLog.entityId, id))
    expect(audited.map(entry => [entry.action, entry.actorUserId]).sort()).toEqual([
      ['contact.resubscribe', null],
      ['contact.unsubscribe', null],
    ])
    await expect(contactSubscription(db, actor.userId)).rejects.toMatchObject({ statusCode: 404 })
  })

  it('is remembered for the address when the contact is deleted and imported again', async () => {
    const actor = await setup()
    const input = { rows: [row('mario@example.it')], kind: 'family' as const, groupIds: [], update: false }
    await importContacts(db, input, actor)
    await setUnsubscribed(db, (await list()).items[0]!.id, true, {})
    await bulkContacts(db, { action: 'delete', selection: { filter: {} } }, actor)
    await importContacts(db, input, actor)
    expect((await list()).items).toMatchObject([{ email: 'mario@example.it', unsubscribed: true }])
  })
})
