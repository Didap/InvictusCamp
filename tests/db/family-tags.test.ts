// The tags of the families against a real database: the administration creates, renames and deletes them, gives them
// to families and filters the list by them (with or without). Names are unique per test: `family_tags` survives
// truncateAll (migration 0056 fills it).
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { listFamilies } from '../../server/domain/families'
import { inviteUser } from '../../server/domain/users'
import {
  createFamilyTag,
  deleteFamilyTag,
  giveWaitingTags,
  listFamilyTags,
  setFamilyTags,
  updateFamilyTag,
} from '../../server/domain/family-tags'
import { adminFamilyListQuerySchema } from '../../shared/schemas/families'
import { makeAdmin, makeFamily, t, useTestDb } from './helpers'

const db = useTestDb()
const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`
const query = (values: Record<string, string> = {}) => adminFamilyListQuerySchema.parse(values)

async function tagsOf(familyId: string) {
  const [row] = await db.select({ tags: t.families.tags }).from(t.families).where(eq(t.families.id, familyId))
  return row!.tags
}

describe('family tags', () => {
  it('come from migration 0056 and new ones go last, unique whatever the case', async () => {
    const actor = { userId: (await makeAdmin(db)).id }
    const before = await listFamilyTags(db)
    expect(before.slice(0, 2).map(tag => tag.name)).toEqual(['Già venuta', 'Inserita e non più venuta'])
    const name = unique('Da richiamare')
    const id = await createFamilyTag(db, { name, color: 'info' }, actor)
    expect((await listFamilyTags(db)).at(-1)).toMatchObject({ id, name, color: 'info', families: 0 })
    await expect(createFamilyTag(db, { name: name.toUpperCase(), color: 'info' }, actor)).rejects.toMatchObject({
      statusCode: 409,
    })
    await updateFamilyTag(db, id, { name: `${name} bis`, color: 'warning' }, actor)
    expect((await listFamilyTags(db)).find(tag => tag.id === id)).toMatchObject({
      name: `${name} bis`,
      color: 'warning',
    })
    await deleteFamilyTag(db, id, actor)
  })

  it('are given to families, filter the list and leave them when deleted', async () => {
    const actor = { userId: (await makeAdmin(db)).id }
    const came = await createFamilyTag(db, { name: unique('Venuta'), color: 'success' }, actor)
    const other = await createFamilyTag(db, { name: unique('Altro'), color: 'neutral' }, actor)
    const rossi = await makeFamily(db, { name: 'Famiglia Rossi' })
    const bianchi = await makeFamily(db, { name: 'Famiglia Bianchi' })

    // Repeats go; a tag that does not exist is a 409; an unknown family a 404.
    const saved = await setFamilyTags(db, { familyId: rossi.family.id, tags: [came, came, other], actor })
    expect(saved).toEqual([came, other])
    await expect(setFamilyTags(db, { familyId: rossi.family.id, tags: [randomUUID()], actor })).rejects.toMatchObject({
      statusCode: 409,
    })
    await expect(setFamilyTags(db, { familyId: randomUUID(), tags: [], actor })).rejects.toMatchObject({
      statusCode: 404,
    })
    const audits = await db.select().from(t.auditLog).where(eq(t.auditLog.entityId, rossi.family.id))
    expect(audits.filter(row => row.action === 'family.tags')).toHaveLength(1)

    const ids = async (tag: string) => (await listFamilies(db, query({ tag }))).items.map(item => item.id)
    expect(await ids(came)).toEqual([rossi.family.id])
    expect(await ids(`!${came}`)).toEqual([bianchi.family.id])
    expect((await listFamilies(db, query({ q: 'Rossi' }))).items[0]!.tags).toEqual([came, other])
    expect((await listFamilyTags(db)).find(tag => tag.id === came)?.families).toBe(1)

    await deleteFamilyTag(db, came, actor)
    expect(await tagsOf(rossi.family.id)).toEqual([other])
    await deleteFamilyTag(db, other, actor)
    expect(await tagsOf(rossi.family.id)).toEqual([])
  })

  it('wait for an email until its family exists, then go to it once', async () => {
    const actor = { userId: (await makeAdmin(db)).id }
    const came = await createFamilyTag(db, { name: unique('Venuta'), color: 'success' }, actor)
    await db.insert(t.familyTagEmails).values({ email: 'rossi@test.local', tagId: came })

    // The invitation (as the registration) makes the family, which gets the tag; the email stops waiting.
    const { user } = await inviteUser(
      db,
      { appUrl: 'https://gestionale.test' },
      { role: 'family', email: 'Rossi@test.local', firstName: 'Anna', lastName: 'Rossi' },
      actor,
    )
    const [family] = await db.select().from(t.families).where(eq(t.families.userId, user.id))
    expect(family!.tags).toEqual([came])
    expect(await db.select().from(t.familyTagEmails).where(eq(t.familyTagEmails.tagId, came))).toEqual([])
    const audits = await db.select().from(t.auditLog).where(eq(t.auditLog.entityId, family!.id))
    expect(audits.find(row => row.action === 'family.tags')).toMatchObject({ actorUserId: null })

    // Nothing waiting: nothing changes. A tag waiting later adds to those the family has.
    await giveWaitingTags(db, family!.id, 'rossi@test.local')
    expect(await tagsOf(family!.id)).toEqual([came])
    const other = await createFamilyTag(db, { name: unique('Altro'), color: 'neutral' }, actor)
    await db.insert(t.familyTagEmails).values({ email: 'rossi@test.local', tagId: other })
    await giveWaitingTags(db, family!.id, 'Rossi@test.local')
    expect(await tagsOf(family!.id)).toEqual([came, other])
    await deleteFamilyTag(db, other, actor)
    // Deleting a tag takes it off the waiting list too.
    await db.insert(t.familyTagEmails).values({ email: 'bianchi@test.local', tagId: came })
    await deleteFamilyTag(db, came, actor)
    expect(await db.select().from(t.familyTagEmails).where(eq(t.familyTagEmails.tagId, came))).toEqual([])
  })
})
