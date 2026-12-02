import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { issueToken, peekToken } from '../../server/domain/tokens'
import { promoteToAdmin } from '../../server/domain/users'
import { makeAdmin, makeDocument, makeFamily, makeFile, makeSession, makeUser, t, useTestDb } from './helpers'

const db = useTestDb()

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
      .values({ title: 'Liberatoria', category: 'contract', fileId: releaseFile.id, familyId: family.id })
      .returning()
    await db.insert(t.documentViews).values({ documentId: document.id, userId: user.id })
    const token = await issueToken(db, user.id, 'invite')
    const kept = await makeFile(db, { ownerUserId: other.user.id })

    const { storageKeys } = await promoteToAdmin(db, user.id, { userId: admin.id })

    const [after] = await db.select().from(t.users).where(eq(t.users.id, user.id))
    expect(after).toMatchObject({ role: 'admin', email: user.email, passwordHash: user.passwordHash })
    expect(after!.passwordChangedAt).not.toBeNull()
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
