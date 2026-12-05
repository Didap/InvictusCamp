// The release of a family (docs/spec.md 3.8): prepared when every card is complete, made again when the data
// changes, the old one archived with its signature cancelled.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, eq, isNull } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { familyRelease, releaseTextDto, renewReleases, saveReleaseText } from '../../server/domain/releases'
import { assignDocument, documentDetail, listDocuments, setDocumentArchived } from '../../server/domain/signatures'
import { saveForm } from '../../server/domain/questionnaires'
import { FORMS } from '../../shared/content/forms'
import { formSaveSchema } from '../../shared/schemas/questionnaires'
import type { FormAnswers } from '../../shared/types/forms'
import { formQuestions } from '../../shared/utils/forms'
import { holderCardOf, makeAdmin, makeFamily, t, useTestDb } from './helpers'

const db = useTestDb()
const uploadsDir = mkdtempSync(join(tmpdir(), 'invictus-release-'))
const ctx = { appUrl: 'http://localhost:3080' }

describe('release', () => {
  it('is prepared once the cards are complete, and made again when the data changes', async () => {
    const { user, family } = await makeFamily(db, {
      name: 'Famiglia Rossi',
      formStatus: 'submitted',
      formAnswers: { photoUse: 'private' },
    })
    const actor = { userId: user.id, ip: null }
    const input = { familyId: family.id, ctx, uploadsDir, actor }
    const [anna] = await db
      .insert(t.familyMembers)
      .values({
        familyId: family.id,
        firstName: 'Anna',
        lastName: 'Rossi',
        relationship: 'parent',
        isReferent: true,
        ...holderCardOf(user),
      })
      .returning()
    // An adult without the birth date: not complete yet.
    expect(await familyRelease(db, input)).toEqual([])

    await db.update(t.familyMembers).set({ birthDate: '1985-04-12' }).where(eq(t.familyMembers.id, anna!.id))
    const [email] = await familyRelease(db, input)
    expect(email).toMatchObject({ template: 'signature.request', to: user.email })
    const [document] = await db.select().from(t.documents).where(eq(t.documents.familyId, family.id))
    expect(document).toMatchObject({ title: 'Liberatoria · Famiglia Rossi', category: 'consent', archivedAt: null })
    // A card filled in before the release asked for codice fiscale and birthplace: the release in force stays.
    await db.update(t.familyMembers).set({ birthPlace: null, fiscalCode: null }).where(eq(t.familyMembers.id, anna!.id))
    expect(await familyRelease(db, input)).toEqual([])
    expect((await db.select().from(t.documents).where(eq(t.documents.familyId, family.id)))[0]!.archivedAt).toBeNull()
    // A release is the family's own: never assigned to anyone else, never restored once replaced.
    await expect(
      assignDocument(db, ctx, { documentId: document!.id, target: { type: 'all_families' }, actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
    // The administration sees it as the gestionale's, so it offers none of those actions.
    expect(await documentDetail(db, document!.id)).toMatchObject({
      generated: true,
      owner: 'family',
      familyId: family.id,
      requests: [{ document: { generated: true } }],
    })

    // Nothing changed: nothing new.
    expect(await familyRelease(db, input)).toEqual([])

    // An answer changes: a new release, the old one archived and its signature cancelled.
    await db
      .update(t.families)
      .set({ formAnswers: { photoUse: 'promotional' } })
      .where(eq(t.families.id, family.id))
    expect(await familyRelease(db, input)).toHaveLength(1)
    const [old] = await db.select().from(t.documents).where(eq(t.documents.id, document!.id))
    expect(old!.archivedAt).not.toBeNull()
    const [request] = await db
      .select()
      .from(t.signatureRequests)
      .where(eq(t.signatureRequests.documentId, document!.id))
    expect(request!.status).toBe('cancelled')
    // Still the family's in «Liberatorie e schede personali»: from the document, since nobody is asked any more.
    expect((await listDocuments(db)).find(item => item.id === document!.id)).toMatchObject({
      owner: 'family',
      audiences: [],
    })
    await expect(setDocumentArchived(db, { documentId: document!.id, archived: false, actor })).rejects.toMatchObject({
      statusCode: 409,
    })

    // A new empty card: the release in force goes, none comes until the card is filled in.
    await db.insert(t.familyMembers).values({ familyId: family.id, kind: 'young' })
    expect(await familyRelease(db, input)).toEqual([])
    const active = await db
      .select()
      .from(t.documents)
      .where(and(eq(t.documents.familyId, family.id), isNull(t.documents.archivedAt)))
    expect(active).toEqual([])
  })

  it('writes a name the standard fonts cannot, and waits for both answers', async () => {
    const { user, family } = await makeFamily(db, { name: 'Famiglia Nguyễn', formStatus: 'submitted', formAnswers: {} })
    await db.insert(t.familyMembers).values({
      familyId: family.id,
      firstName: 'Łukasz',
      lastName: 'Nguyễn',
      relationship: 'parent',
      birthDate: '1980-01-01',
      ...holderCardOf(user),
    })
    const input = { familyId: family.id, ctx, uploadsDir, actor: { userId: user.id, ip: null } }
    expect(await familyRelease(db, input)).toEqual([])
    await db
      .update(t.families)
      .set({ formAnswers: { photoUse: 'none' } })
      .where(eq(t.families.id, family.id))
    expect(await familyRelease(db, input)).toHaveLength(1)
  })

  it('takes the text of the camp, and renews on request the releases written with another one', async () => {
    const { user, family } = await makeFamily(db, {
      name: 'Famiglia Bianchi',
      formStatus: 'submitted',
      formAnswers: { photoUse: 'private' },
    })
    await db.insert(t.familyMembers).values({
      familyId: family.id,
      firstName: 'Sara',
      lastName: 'Bianchi',
      relationship: 'parent',
      birthDate: '1982-03-04',
      isReferent: true,
      ...holderCardOf(user),
    })
    const actor = { userId: user.id, ip: null }
    expect(await familyRelease(db, { familyId: family.id, ctx, uploadsDir, actor })).toHaveLength(1)
    const [draft] = await db.select().from(t.documents).where(eq(t.documents.familyId, family.id))
    await db
      .update(t.signatureRequests)
      .set({ status: 'signed', signedAt: new Date() })
      .where(eq(t.signatureRequests.documentId, draft!.id))
    expect(await releaseTextDto(db)).toMatchObject({ revision: 0, inForce: 1, outdated: 0 })

    const saved = await saveReleaseText(db, {
      values: {
        revision: 0,
        body: '{referente} firma per {componenti}.\n\nFoto: {foto}. Pubblicazione: {pubblicazione}.',
      },
      actor,
    })
    // The release in force stays until it is renewed: written with the draft, already signed. A save of the
    // family that changes nothing does not redo it either.
    expect(saved).toMatchObject({ revision: 1, inForce: 1, outdated: 1, outdatedSigned: 1 })
    expect(await familyRelease(db, { familyId: family.id, ctx, uploadsDir, actor })).toEqual([])
    await expect(saveReleaseText(db, { values: { revision: 0, body: 'Un altro testo' }, actor })).rejects.toMatchObject(
      { statusCode: 409 },
    )
    await expect(renewReleases(db, { revision: 0, ctx, uploadsDir, actor })).rejects.toMatchObject({
      statusCode: 409,
    })

    const { renewed, emails } = await renewReleases(db, { revision: 1, ctx, uploadsDir, actor })
    expect(renewed).toBe(1)
    expect(emails).toEqual([expect.objectContaining({ template: 'signature.request', to: user.email })])
    const [old] = await db.select().from(t.documents).where(eq(t.documents.id, draft!.id))
    expect(old!.archivedAt).not.toBeNull()
    expect(await releaseTextDto(db)).toMatchObject({ revision: 1, inForce: 1, outdated: 0 })
    // In force with the text of the camp: nothing to redo.
    expect(await familyRelease(db, { familyId: family.id, ctx, uploadsDir, actor })).toEqual([])
  })
})

describe('release and the question on photos', () => {
  async function familyWith(formAnswers: FormAnswers) {
    const { user, family } = await makeFamily(db, { name: 'Famiglia Verdi', formStatus: 'submitted', formAnswers })
    await db.insert(t.familyMembers).values({
      familyId: family.id,
      firstName: 'Anna',
      lastName: 'Verdi',
      relationship: 'parent',
      birthDate: '1985-04-12',
      isReferent: true,
      ...holderCardOf(user),
    })
    const input = { familyId: family.id, ctx, uploadsDir, actor: { userId: user.id, ip: null } }
    const inForce = async () =>
      (
        await db
          .select({ id: t.documents.id })
          .from(t.documents)
          .where(and(eq(t.documents.familyId, family.id), isNull(t.documents.archivedAt)))
      ).map(row => row.id)
    const answer = (answers: FormAnswers) =>
      db.update(t.families).set({ formAnswers: answers }).where(eq(t.families.id, family.id))
    return { user, family, input, inForce, answer }
  }

  it('keeps the release of who answered the two questions of before, until it answers the new one', async () => {
    const { input, inForce, answer } = await familyWith({ photoConsent: true, publicationConsent: false })
    expect(await familyRelease(db, input)).toHaveLength(1)
    const [release] = await inForce()
    // Nothing changed: not redone, and not among those with a text of before.
    expect(await familyRelease(db, input)).toEqual([])
    expect(await inForce()).toEqual([release])
    expect(await releaseTextDto(db)).toMatchObject({ inForce: 1, outdated: 0 })
    // The new answer makes it again.
    await answer({ photoConsent: true, publicationConsent: false, photoUse: 'private' })
    expect(await familyRelease(db, input)).toHaveLength(1)
    expect(await inForce()).not.toEqual([release])
    // An answer the release does not know is not the one of before.
    await answer({ photoConsent: true, publicationConsent: false, photoUse: 'newspapers' })
    expect(await familyRelease(db, input)).toEqual([])
    expect(await inForce()).toEqual([])
    // Without any of them there is no release.
    await answer({})
    expect(await familyRelease(db, input)).toEqual([])
    expect(await inForce()).toEqual([])
  })

  it('carries the words of the option; new words alone redo nothing until the administration asks', async () => {
    const admin = await makeAdmin(db)
    const { input, inForce } = await familyWith({ photoUse: 'private' })
    await familyRelease(db, input)
    const [release] = await inForce()
    const form = structuredClone(FORMS.family.content.sections)
    const options = formQuestions(form).find(item => item.id === 'photoUse')!.options!
    const save = async (revision: number) =>
      saveForm(db, {
        values: formSaveSchema.parse({ key: 'family', revision, sections: form }),
        actor: { userId: admin.id, ip: null },
      })
    // Words of an option this family did not choose: its release has nothing of them.
    options.find(option => option.id === 'none')!.label = 'Niente foto'
    await save(0)
    expect(await releaseTextDto(db)).toMatchObject({ inForce: 1, outdated: 0 })
    options.find(option => option.id === 'private')!.description = 'Restano tra le famiglie.'
    await save(1)
    expect((await releaseTextDto(db)).words.private).toBe('«Uso privato»: restano tra le famiglie.')
    expect(await releaseTextDto(db)).toMatchObject({ inForce: 1, outdated: 1 })
    expect(await familyRelease(db, input)).toEqual([])
    expect(await inForce()).toEqual([release])
    const { renewed } = await renewReleases(db, { ...input, revision: 0 })
    expect(renewed).toBe(1)
    expect(await releaseTextDto(db)).toMatchObject({ inForce: 1, outdated: 0 })
  })
})
