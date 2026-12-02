// The releases of a family (docs/spec.md 3.8): one per person, of the kind of who signs it, prepared when the data is
// complete, made again when the data of its person changes (the old one archived, its signature cancelled), the
// release of before kept until each person has theirs; the two texts saved and renewed one kind at a time; a release
// signed only with its four boxes ticked.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, eq, isNull } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { removeFamilyMember } from '../../server/domain/families'
import { textPdf } from '../../server/domain/pdf'
import { familyReleases, releaseTextDto, renewReleases, saveReleaseText } from '../../server/domain/releases'
import {
  assignDocument,
  createGeneratedDocument,
  documentDetail,
  issueSignatureCode,
  signRequest,
} from '../../server/domain/signatures'
import { RELEASE_APPROVAL_IDS } from '../../shared/content/release'
import { DEFAULT_RELEASE_TEXTS } from '../../shared/content/release-texts'
import { ADULT_RELEASE_DATA, RELEASE_DATA, holderCardOf, makeAdmin, makeFamily, t, useTestDb } from './helpers'

const db = useTestDb()
const uploadsDir = mkdtempSync(join(tmpdir(), 'invictus-release-'))
const ctx = { appUrl: 'http://localhost:3080' }
const CONTACTS = { emergencyName1: 'Marco Rossi', emergencyPhone1: '333 1112223' }

/** A family that confirmed its data, with the holder's card complete. */
async function makeRossi(answers: Record<string, string> = { photoUse: 'private', ...CONTACTS }) {
  const { user, family } = await makeFamily(db, {
    name: 'Famiglia Rossi',
    formStatus: 'submitted',
    formAnswers: answers,
  })
  const [anna] = await db
    .insert(t.familyMembers)
    .values({
      familyId: family.id,
      firstName: 'Anna',
      lastName: 'Rossi',
      birthDate: '1985-04-12',
      relationship: 'parent',
      isReferent: true,
      ...holderCardOf(user),
    })
    .returning()
  const actor = { userId: user.id, ip: null }
  return { user, family, anna: anna!, actor, input: { familyId: family.id, ctx, uploadsDir, actor } }
}

/** A child with a condition: the holder signs their release. */
async function addChild(familyId: string, values: Partial<typeof t.familyMembers.$inferInsert> = {}) {
  const [card] = await db
    .insert(t.familyMembers)
    .values({
      familyId,
      firstName: 'Luca',
      lastName: 'Rossi',
      birthDate: '2015-06-21',
      kind: 'young',
      hasDisability: true,
      position: 1,
      ...RELEASE_DATA,
      ...values,
    })
    .returning()
  return card!
}

const inForce = (familyId: string) =>
  db
    .select()
    .from(t.documents)
    .where(and(eq(t.documents.familyId, familyId), isNull(t.documents.archivedAt)))
const titles = async (familyId: string) => (await inForce(familyId)).map(release => release.title).sort()

describe('releases', () => {
  it('are prepared one per person once the data is complete, and made again when it changes', async () => {
    const { user, family, actor, input } = await makeRossi({ photoUse: 'private' })
    const luca = await addChild(family.id)
    // No emergency contacts yet: nothing.
    expect(await familyReleases(db, input)).toEqual([])

    await db
      .update(t.families)
      .set({ formAnswers: { photoUse: 'private', ...CONTACTS } })
      .where(eq(t.families.id, family.id))
    const emails = await familyReleases(db, input)
    expect(emails.map(email => email.to)).toEqual([user.email, user.email])
    expect(await titles(family.id)).toEqual(['Liberatoria · Anna Rossi', 'Liberatoria · Luca Rossi'])
    const lucas = (await inForce(family.id)).find(release => release.memberId === luca.id)!
    // Both signed by the holder, who has the account.
    const requests = await db.select().from(t.signatureRequests)
    expect(requests.map(request => request.userId)).toEqual([user.id, user.id])

    // A release is the family's own: never assigned to anyone else; the administration sees it as the gestionale's.
    await expect(
      assignDocument(db, ctx, { documentId: lucas.id, target: { type: 'all_families' }, actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
    expect(await documentDetail(db, lucas.id)).toMatchObject({ generated: true })

    // Nothing changed: nothing new.
    expect(await familyReleases(db, input)).toEqual([])

    // The data of one person changes: only their release is made again, the old one archived and its request cancelled.
    await db.update(t.familyMembers).set({ fiscalCode: 'RSSLCU15H21L049Y' }).where(eq(t.familyMembers.id, luca.id))
    expect(await familyReleases(db, input)).toHaveLength(1)
    const [old] = await db.select().from(t.documents).where(eq(t.documents.id, lucas.id))
    expect(old!.archivedAt).not.toBeNull()
    const [cancelled] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.documentId, lucas.id))
    expect(cancelled!.status).toBe('cancelled')

    // The choice on photos is in every release: all of them are made again.
    await db
      .update(t.families)
      .set({ formAnswers: { photoUse: 'promotional', ...CONTACTS } })
      .where(eq(t.families.id, family.id))
    expect(await familyReleases(db, input)).toHaveLength(2)
    expect(await inForce(family.id)).toHaveLength(2)

    // A card to complete again: its release goes, the other stays.
    await db.update(t.familyMembers).set({ fiscalCode: null }).where(eq(t.familyMembers.id, luca.id))
    expect(await familyReleases(db, input)).toEqual([])
    expect(await titles(family.id)).toEqual(['Liberatoria · Anna Rossi'])
  })

  it('keep the release of before until each person has theirs', async () => {
    const { user, family, anna, actor, input } = await makeRossi()
    // The release of before: one for the family, no person.
    const before = await createGeneratedDocument(db, uploadsDir, {
      owner: { familyId: family.id, memberId: anna.id },
      signerId: user.id,
      title: 'Liberatoria · Famiglia Rossi',
      description: 'Di prima',
      category: 'consent',
      pdf: await textPdf('Liberatoria', ['Testo di prima'], 'Di prima'),
      sourceDigest: 'a.b',
    })
    await db.update(t.documents).set({ memberId: null }).where(eq(t.documents.id, before.documentId))
    // An adult sibling signs their own (not yet: it needs the signature without an account); Luca is to complete.
    const [marco] = await db
      .insert(t.familyMembers)
      .values({
        familyId: family.id,
        firstName: 'Marco',
        lastName: 'Rossi',
        birthDate: '1990-01-01',
        relationship: 'sibling',
        position: 2,
        ...ADULT_RELEASE_DATA,
      })
      .returning()
    const luca = await addChild(family.id, { fiscalCode: null })

    expect(await familyReleases(db, input)).toHaveLength(1)
    expect(await titles(family.id)).toEqual(['Liberatoria · Anna Rossi', 'Liberatoria · Famiglia Rossi'])

    // Luca has his: the release of before still covers Marco.
    await db.update(t.familyMembers).set({ fiscalCode: 'RSSLCU15H21L049Y' }).where(eq(t.familyMembers.id, luca.id))
    expect(await familyReleases(db, input)).toHaveLength(1)
    expect(await titles(family.id)).toEqual([
      'Liberatoria · Anna Rossi',
      'Liberatoria · Famiglia Rossi',
      'Liberatoria · Luca Rossi',
    ])

    // Without Marco everyone has theirs: the release of before goes.
    await removeFamilyMember(db, { familyId: family.id, memberId: marco!.id, actor })
    expect(await familyReleases(db, input)).toEqual([])
    expect(await titles(family.id)).toEqual(['Liberatoria · Anna Rossi', 'Liberatoria · Luca Rossi'])

    // A card removed takes its release out of force; the document stays, archived.
    await removeFamilyMember(db, { familyId: family.id, memberId: luca.id, actor })
    expect(await titles(family.id)).toEqual(['Liberatoria · Anna Rossi'])
    expect(await familyReleases(db, input)).toEqual([])
  })

  it('texts are saved and renewed one kind at a time', async () => {
    const admin = await makeAdmin(db)
    const actor = { userId: admin.id, ip: null }
    const { family, input } = await makeRossi()
    await addChild(family.id)
    expect(await familyReleases(db, input)).toHaveLength(2)
    expect(await releaseTextDto(db, 'guardian')).toMatchObject({ revision: 0, inForce: 1, outdated: 0 })

    const body = `${DEFAULT_RELEASE_TEXTS.guardian}<p>Una riga in più.</p>`
    const saved = await saveReleaseText(db, { values: { kind: 'guardian', revision: 0, body }, actor })
    expect(saved).toMatchObject({ kind: 'guardian', revision: 1, inForce: 1, outdated: 1, outdatedSigned: 0 })
    expect(await releaseTextDto(db, 'adult')).toMatchObject({ revision: 0, inForce: 1, outdated: 0 })
    // A new text alone redoes nothing.
    expect(await familyReleases(db, input)).toEqual([])
    await expect(
      saveReleaseText(db, { values: { kind: 'guardian', revision: 0, body: DEFAULT_RELEASE_TEXTS.guardian }, actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
    await expect(renewReleases(db, { kind: 'guardian', revision: 0, ctx, uploadsDir, actor })).rejects.toMatchObject({
      statusCode: 409,
    })

    const { renewed, emails } = await renewReleases(db, { kind: 'guardian', revision: 1, ctx, uploadsDir, actor })
    expect(renewed).toBe(1)
    expect(emails).toHaveLength(1)
    expect(await releaseTextDto(db, 'guardian')).toMatchObject({ revision: 1, inForce: 1, outdated: 0 })
    expect(await familyReleases(db, input)).toEqual([])
  })

  it('are signed only with the four boxes ticked, written in the audit', async () => {
    const { user, family, input } = await makeRossi()
    await familyReleases(db, input)
    const [release] = await inForce(family.id)
    const [request] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.documentId, release!.id))
    const { code } = await issueSignatureCode(db, ctx, { requestId: request!.id, userId: user.id })
    const sign = (approvals: readonly string[]) =>
      signRequest(db, ctx, uploadsDir, {
        requestId: request!.id,
        userId: user.id,
        code,
        name: 'Anna Rossi',
        approvals,
        ip: null,
        userAgent: 'Vitest',
      })
    await expect(sign(RELEASE_APPROVAL_IDS.slice(0, 3))).rejects.toMatchObject({ statusCode: 400 })
    expect(await sign(RELEASE_APPROVAL_IDS)).toMatchObject({ ok: true })
    const [audit] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'signature.sign'))
    expect(audit!.data).toMatchObject({ approvals: RELEASE_APPROVAL_IDS })
  })
})
