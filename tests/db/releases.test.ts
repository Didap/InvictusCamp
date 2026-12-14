// The releases of a family (docs/spec.md 3.8): one per person, of the kind of who signs it, prepared when the data is
// complete, made again when the data of its person changes (the old one archived, its signature cancelled), the
// release of before kept until each person has theirs; the two texts saved and renewed one kind at a time; a release
// signed only with its four boxes ticked.
import { SYSTEM } from '../../server/domain/admin-areas'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, eq, isNull } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { removeFamilyMember } from '../../server/domain/families'
import { textPdf } from '../../server/domain/pdf'
import { documentViewLog } from '../../server/domain/document-views'
import {
  familyReleases,
  releaseTextDto,
  renewReleases,
  resendSelfSignedRelease,
  saveReleaseText,
  selfSignedReleases,
} from '../../server/domain/releases'
import { signatureLinkPath, signatureLinkToken } from '../../server/domain/signature-links'
import { rewriteAccessEmail } from '../../server/domain/access-emails'
import { claimEmailSlots } from '../../server/domain/email-quota'
import {
  accountSignatureRows,
  assignDocument,
  createGeneratedDocument,
  documentDetail,
  ensureSignedCopy,
  issueSignatureCode,
  listDocuments,
  remindRequests,
  requireSignerRequest,
  signRequest,
  signaturePage,
} from '../../server/domain/signatures'
import { RELEASE_APPROVAL_IDS } from '../../shared/utils/constants'
import { DEFAULT_RELEASE_TEXTS } from '../../shared/content/release-texts'
import { ADULT_RELEASE_DATA, RELEASE_DATA, holderCardOf, makeAdmin, makeFamily, t, useTestDb } from './helpers'

const db = useTestDb()
const uploadsDir = mkdtempSync(join(tmpdir(), 'invictus-release-'))
const KEY = 'chiave-dei-link-di-prova'
const ctx = { appUrl: 'http://localhost:3080', signatureLinkKey: KEY }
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

/** An adult brother: he signs his own release, without an account, by the link of the email of his card. */
const addMarco = (familyId: string) =>
  addChild(familyId, {
    firstName: 'Marco',
    birthDate: '1990-01-01',
    kind: 'adult',
    hasDisability: false,
    relationship: 'sibling',
    position: 2,
    ...ADULT_RELEASE_DATA,
  })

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
      assignDocument(db, ctx, { areas: SYSTEM, documentId: lucas.id, target: { type: 'all_families' }, actor }),
    ).rejects.toMatchObject({ statusCode: 409 })
    expect(await documentDetail(db, lucas.id, SYSTEM)).toMatchObject({
      generated: true,
      owner: 'family',
      familyId: family.id,
    })

    // Nothing changed: nothing new.
    expect(await familyReleases(db, input)).toEqual([])

    // The data of one person changes: only their release is made again, the old one archived and its request cancelled.
    await db.update(t.familyMembers).set({ fiscalCode: 'RSSLCU15H21L049Y' }).where(eq(t.familyMembers.id, luca.id))
    expect(await familyReleases(db, input)).toHaveLength(1)
    const [old] = await db.select().from(t.documents).where(eq(t.documents.id, lucas.id))
    expect(old!.archivedAt).not.toBeNull()
    const [cancelled] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.documentId, lucas.id))
    expect(cancelled!.status).toBe('cancelled')
    // Still the family's in «Liberatorie e schede personali»: from the document, since nobody is asked any more.
    expect((await listDocuments(db, {}, SYSTEM)).find(item => item.id === lucas.id)).toMatchObject({
      owner: 'family',
      audiences: [],
    })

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

  it('keep the release of before until each person has theirs, who signs alone too', async () => {
    const { user, family, anna, actor, input } = await makeRossi()
    // The release of before: one for the family, no person.
    const before = await createGeneratedDocument(db, uploadsDir, {
      owner: { familyId: family.id, memberId: anna.id },
      accountId: user.id,
      title: 'Liberatoria · Famiglia Rossi',
      description: 'Di prima',
      category: 'consent',
      pdf: await textPdf('Liberatoria', ['Testo di prima'], 'Di prima'),
      sourceDigest: 'a.b',
    })
    await db.update(t.documents).set({ memberId: null }).where(eq(t.documents.id, before.documentId))
    // An adult sibling signs their own, without an account; Luca is to complete.
    const marco = await addMarco(family.id)
    const luca = await addChild(family.id, { fiscalCode: null })

    // Anna's to the holder, Marco's to the email of his card.
    const emails = await familyReleases(db, input)
    expect(emails.map(email => email.to).sort()).toEqual([ADULT_RELEASE_DATA.email, user.email].sort())
    expect(await titles(family.id)).toEqual([
      'Liberatoria · Anna Rossi',
      'Liberatoria · Famiglia Rossi',
      'Liberatoria · Marco Rossi',
    ])

    // Luca has his: everyone has theirs, Marco too, and the release of before goes.
    await db.update(t.familyMembers).set({ fiscalCode: 'RSSLCU15H21L049Y' }).where(eq(t.familyMembers.id, luca.id))
    expect(await familyReleases(db, input)).toHaveLength(1)
    expect(await titles(family.id)).toEqual([
      'Liberatoria · Anna Rossi',
      'Liberatoria · Luca Rossi',
      'Liberatoria · Marco Rossi',
    ])
    const [archived] = await db.select().from(t.documents).where(eq(t.documents.id, before.documentId))
    expect(archived!.archivedAt).not.toBeNull()

    // A card removed takes its release out of force; the document stays, archived.
    await removeFamilyMember(db, { familyId: family.id, memberId: luca.id, actor })
    expect(await titles(family.id)).toEqual(['Liberatoria · Anna Rossi', 'Liberatoria · Marco Rossi'])
    expect(await familyReleases(db, input)).toEqual([])
    // So is Marco's: his request still to sign is cancelled, and stays without the card.
    await removeFamilyMember(db, { familyId: family.id, memberId: marco.id, actor })
    expect(await titles(family.id)).toEqual(['Liberatoria · Anna Rossi'])
    const left = await db.select().from(t.signatureRequests).where(isNull(t.signatureRequests.userId))
    expect(left.map(request => [request.memberId, request.status])).toEqual([[null, 'cancelled']])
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

  it('already signed, when their data changes, are asked about, kept as they are or made again', async () => {
    const { family, anna, input } = await makeRossi()
    await addChild(family.id)
    await familyReleases(db, input)
    const annas = (await inForce(family.id)).find(release => release.memberId === anna.id)!
    await db.update(t.signatureRequests).set({ status: 'signed' }).where(eq(t.signatureRequests.documentId, annas.id))
    const photos = (photoUse: string) =>
      db
        .update(t.families)
        .set({ formAnswers: { photoUse, ...CONTACTS } })
        .where(eq(t.families.id, family.id))
    const ids = async () => (await inForce(family.id)).map(release => release.id).sort()
    const before = await ids()

    // Asked: refused with the titles of the signed ones, and nothing done.
    await photos('promotional')
    await expect(familyReleases(db, { ...input, signed: 'ask' })).rejects.toMatchObject({
      statusCode: 409,
      data: { reason: 'releases_signed', titles: ['Liberatoria · Anna Rossi'] },
    })
    expect(await ids()).toEqual(before)

    // Kept: Anna's stays signed, Luca's (not signed) is made again; the next change of nothing asks nothing.
    expect(await familyReleases(db, { ...input, signed: 'keep' })).toHaveLength(1)
    expect((await ids()).includes(annas.id)).toBe(true)
    expect(await familyReleases(db, { ...input, signed: 'ask' })).toEqual([])
    const [kept] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'family.release_kept'))
    expect(kept!.data).toMatchObject({ documentId: annas.id, memberId: anna.id })

    // Made again: the signed one is archived and both are asked to sign.
    await photos('private')
    expect(await familyReleases(db, { ...input, signed: 'redo' })).toHaveLength(2)
    expect((await ids()).includes(annas.id)).toBe(false)
  })

  it('already signed are not kept when who signs them changes', async () => {
    const { family, input } = await makeRossi()
    const marco = await addMarco(family.id)
    await familyReleases(db, input)
    const marcos = (await inForce(family.id)).find(release => release.memberId === marco.id)!
    await db.update(t.signatureRequests).set({ status: 'signed' }).where(eq(t.signatureRequests.documentId, marcos.id))

    // Marco's birth date was wrong, he is a minor: the holder signs his release, so it is made again without asking.
    await db.update(t.familyMembers).set({ birthDate: '2012-01-01' }).where(eq(t.familyMembers.id, marco.id))
    expect(await familyReleases(db, { ...input, signed: 'ask' })).toHaveLength(1)
    expect((await inForce(family.id)).map(release => release.id)).not.toContain(marcos.id)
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

describe('who signs their own release without an account', () => {
  /** The Rossi family with Marco, an adult brother; his release and request once prepared. */
  async function withMarco() {
    const rossi = await makeRossi()
    const marco = await addMarco(rossi.family.id)
    const emails = await familyReleases(db, rossi.input)
    const [request] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.memberId, marco.id))
    const [holderRequest] = await db
      .select()
      .from(t.signatureRequests)
      .where(eq(t.signatureRequests.userId, rossi.user.id))
    return { ...rossi, marco, emails, request: request!, holderRequest: holderRequest! }
  }
  const link = (requestId: string, token = signatureLinkToken(KEY, requestId)) => ({ linkToken: token, linkKey: KEY })

  it('gets the release of an adult, asked to the email of the card with the link, made again when the data changes', async () => {
    const { user, family, marco, emails, request } = await withMarco()
    // His request has no account: it is his card's.
    expect(request).toMatchObject({ userId: null, memberId: marco.id, status: 'pending' })
    const [release] = await db.select().from(t.documents).where(eq(t.documents.id, request.documentId))
    expect(release).toMatchObject({ familyId: family.id, memberId: marco.id, title: 'Liberatoria · Marco Rossi' })
    const audits = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'family.release'))
    expect(audits.map(row => row.data)).toContainEqual(
      expect.objectContaining({ memberId: marco.id, kind: 'adult', selfSigned: true }),
    )

    // The holder's email asks her to sign hers; Marco's carries his link, never stored, and names the family.
    const holders = emails.filter(email => email.to === user.email)
    expect(holders.map(email => email.template)).toEqual(['signature.request'])
    const [his] = emails.filter(email => email.to === ADULT_RELEASE_DATA.email)
    expect(his).toMatchObject({
      template: 'release.self',
      toUserId: null,
      sensitive: true,
      signatureRequestId: request.id,
    })
    expect(his!.html).toContain(signatureLinkPath(KEY, request.id))
    expect(his!.text).toContain('la famiglia Rossi partecipa a Invictus Camp')

    // His email changes: his release is made again, the old request cancelled and its link no longer opens anything.
    await db.update(t.familyMembers).set({ email: 'marco@example.com' }).where(eq(t.familyMembers.id, marco.id))
    const again = await familyReleases(db, {
      familyId: family.id,
      ctx,
      uploadsDir,
      actor: { userId: user.id, ip: null },
    })
    expect(again.map(email => [email.to, email.template])).toEqual([['marco@example.com', 'release.self']])
    const [old] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.id, request.id))
    expect(old!.status).toBe('cancelled')
    await expect(signaturePage(db, request.id, link(request.id))).rejects.toMatchObject({ statusCode: 404 })
    const [fresh] = await db
      .select()
      .from(t.signatureRequests)
      .where(and(eq(t.signatureRequests.memberId, marco.id), eq(t.signatureRequests.status, 'pending')))
    expect((await signaturePage(db, fresh!.id, link(fresh!.id))).email).toBe('marco@example.com')
  })

  it('opens only with the token of its own request, and signs with the code sent to the email of the card', async () => {
    const { user, request, holderRequest } = await withMarco()
    const page = await signaturePage(db, request.id, link(request.id))
    expect(page).toMatchObject({
      status: 'pending',
      release: true,
      email: ADULT_RELEASE_DATA.email,
      accountName: 'Marco Rossi',
    })

    // A wrong token, the token of another request, the holder's account: 404.
    await expect(signaturePage(db, request.id, link(request.id, 'x'.repeat(43)))).rejects.toMatchObject({
      statusCode: 404,
    })
    await expect(
      signaturePage(db, request.id, link(request.id, signatureLinkToken(KEY, holderRequest.id))),
    ).rejects.toMatchObject({ statusCode: 404 })
    await expect(signaturePage(db, request.id, { userId: user.id })).rejects.toMatchObject({ statusCode: 404 })
    // Nor does a link open a request of an account.
    await expect(signaturePage(db, holderRequest.id, link(holderRequest.id))).rejects.toMatchObject({
      statusCode: 404,
    })
    await expect(requireSignerRequest(db, request.id, link(request.id, 'sbagliato'))).rejects.toMatchObject({
      statusCode: 404,
    })

    const { code, message } = await issueSignatureCode(db, ctx, { requestId: request.id, ...link(request.id) })
    expect(message).toMatchObject({ to: ADULT_RELEASE_DATA.email, toUserId: null, template: 'signature.otp' })
    const outcome = await signRequest(db, ctx, uploadsDir, {
      requestId: request.id,
      ...link(request.id),
      code,
      name: 'Marco Rossi',
      approvals: RELEASE_APPROVAL_IDS,
      ip: '127.0.0.1',
      userAgent: 'Vitest',
    })
    expect(outcome).toMatchObject({ ok: true })
    if (!outcome.ok) return
    // The confirmation goes back to his email, with his link: an access link.
    expect(outcome.message).toMatchObject({ to: ADULT_RELEASE_DATA.email, toUserId: null, sensitive: true })
    expect(outcome.message.html).toContain(`?t=${signatureLinkToken(KEY, request.id)}`)
    const [audit] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'signature.sign'))
    expect(audit).toMatchObject({ actorUserId: null })
    expect(audit!.data).toMatchObject({ memberId: request.memberId, email: ADULT_RELEASE_DATA.email })

    // Signed: the link shows it and gives the signed copy, a file of the family's account.
    expect(await signaturePage(db, request.id, link(request.id))).toMatchObject({ status: 'signed' })
    const copy = await ensureSignedCopy(db, uploadsDir, request.id)
    expect(copy).toMatchObject({ id: outcome.signedFileId, ownerUserId: user.id, purpose: 'signed_copy' })
  })

  it('keeps the signature when the card goes: the typed name stands for the person', async () => {
    const { user, family, actor, marco, request } = await withMarco()
    const { code } = await issueSignatureCode(db, ctx, { requestId: request.id, ...link(request.id) })
    await signRequest(db, ctx, uploadsDir, {
      requestId: request.id,
      ...link(request.id),
      code,
      name: 'Marco A. Rossi',
      approvals: RELEASE_APPROVAL_IDS,
      ip: '127.0.0.1',
      userAgent: 'Vitest',
    })
    await removeFamilyMember(db, { familyId: family.id, memberId: marco.id, actor })

    // The release is archived; the signature stays with what proves it, no longer tied to a card.
    const [kept] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.id, request.id))
    expect(kept).toMatchObject({ userId: null, memberId: null, status: 'signed', signedName: 'Marco A. Rossi' })
    expect(kept!.documentSha256).not.toBeNull()
    const [release] = await db.select().from(t.documents).where(eq(t.documents.id, request.documentId))
    expect(release!.archivedAt).not.toBeNull()

    // Where the signer is shown: the name typed in the signature, «scheda tolta», on the release and on the family.
    const person = {
      id: request.id,
      name: 'Marco A. Rossi',
      email: '',
      role: 'family',
      team: null,
      familyName: 'Famiglia Rossi',
      withoutAccount: true,
      cardRemoved: true,
    }
    expect((await documentDetail(db, request.documentId, SYSTEM)).requests.map(row => row.person)).toEqual([person])
    const onFamily = (await accountSignatureRows(db, user.id, SYSTEM)).find(row => row.id === request.id)
    expect(onFamily).toMatchObject({ status: 'signed', person })
    expect((await documentViewLog(db, request.documentId, SYSTEM)).viewers.map(viewer => viewer.person.name)).toEqual([
      'Marco A. Rossi',
    ])
    // Nobody opens it by the link any more; the administration still gets the signed copy.
    await expect(signaturePage(db, request.id, link(request.id))).rejects.toMatchObject({ statusCode: 404 })
    expect(await ensureSignedCopy(db, uploadsDir, request.id)).toMatchObject({ ownerUserId: user.id })
  })

  it('waits in the queue without its link and is written again when it leaves, while still to sign', async () => {
    const { request, emails } = await withMarco()
    const his = emails.find(email => email.to === ADULT_RELEASE_DATA.email)!
    // A full day: the link and a reminder of it asked meanwhile wait as one.
    const code = { to: 'c@example.it', template: 'signature.otp', subject: 'Codice', html: 'h', text: 't' }
    await claimEmailSlots(
      db,
      Array.from({ length: 100 }, () => ({ ...code, sensitive: true })),
    )
    expect(await claimEmailSlots(db, [his, { ...his, template: 'release.self_reminder' }])).toMatchObject({
      toSend: [],
      waitingLinks: 2,
    })
    const rows = await db.select().from(t.emailLog).where(eq(t.emailLog.signatureRequestId, request.id))
    expect(rows.map(row => [row.status, row.html, row.textBody])).toEqual([['queued', null, null]])

    const waiting = { template: 'release.self', signatureRequestId: request.id }
    const message = await rewriteAccessEmail(db, ctx, waiting)
    expect(message).toMatchObject({ to: ADULT_RELEASE_DATA.email, template: 'release.self', sensitive: true })
    expect(message!.html).toContain(signatureLinkPath(KEY, request.id))
    expect(await rewriteAccessEmail(db, ctx, { ...waiting, template: 'release.self_reminder' })).toMatchObject({
      template: 'release.self_reminder',
    })
    // No longer in force, archived or cancelled: it does not leave.
    const release = eq(t.documents.id, request.documentId)
    await db.update(t.documents).set({ archivedAt: new Date() }).where(release)
    expect(await rewriteAccessEmail(db, ctx, waiting)).toBeNull()
    await db.update(t.documents).set({ archivedAt: null }).where(release)
    await db.update(t.signatureRequests).set({ status: 'cancelled' }).where(eq(t.signatureRequests.id, request.id))
    expect(await rewriteAccessEmail(db, ctx, waiting)).toBeNull()
  })

  it('is listed for the holder and the administration with the name and email of the card', async () => {
    const admin = await makeAdmin(db)
    const { user, family, marco, request } = await withMarco()

    expect(await selfSignedReleases(db, family.id)).toEqual([
      expect.objectContaining({
        id: request.id,
        name: 'Marco Rossi',
        email: ADULT_RELEASE_DATA.email,
        title: 'Liberatoria · Marco Rossi',
        status: 'pending',
        linkSentAt: request.requestedAt.toISOString(),
        link: 'sent',
        signedAt: null,
      }),
    ])
    // The email with the link was refused: the holder is told, until one leaves.
    const logged = (status: 'failed' | 'simulated' | 'queued', minutes: number) =>
      db.insert(t.emailLog).values({
        template: 'release.self',
        toEmail: ADULT_RELEASE_DATA.email,
        subject: 'La tua liberatoria per Invictus Camp',
        status,
        createdAt: new Date(request.requestedAt.getTime() + minutes * 60_000),
      })
    await logged('failed', 1)
    expect((await selfSignedReleases(db, family.id))[0]).toMatchObject({ link: 'failed' })
    await logged('simulated', 2)
    expect((await selfSignedReleases(db, family.id))[0]).toMatchObject({
      link: 'sent',
      linkSentAt: new Date(request.requestedAt.getTime() + 2 * 60_000).toISOString(),
    })
    // The day's emails were over: it waits in the queue.
    await logged('queued', 3)
    expect((await selfSignedReleases(db, family.id))[0]).toMatchObject({ link: 'waiting' })
    // The account page of the family lists his request too, with his name and email.
    const rows = await accountSignatureRows(db, user.id, SYSTEM)
    expect(rows.map(row => [row.person.email, row.person.withoutAccount])).toEqual(
      expect.arrayContaining([
        [user.email, false],
        [ADULT_RELEASE_DATA.email, true],
      ]),
    )
    expect(rows.find(row => row.id === request.id)!.person).toEqual({
      id: marco.id,
      name: 'Marco Rossi',
      email: ADULT_RELEASE_DATA.email,
      role: 'family',
      team: null,
      familyName: 'Famiglia Rossi',
      withoutAccount: true,
      cardRemoved: false,
    })
    expect((await documentDetail(db, request.documentId, SYSTEM)).requests[0]!.person.withoutAccount).toBe(true)
    const listed = (await listDocuments(db, {}, SYSTEM)).find(item => item.id === request.documentId)!
    expect(listed).toMatchObject({ audiences: ['family'], views: { seen: 0, audience: 1 }, generated: true })
    expect((await documentViewLog(db, request.documentId, SYSTEM)).missing).toEqual([
      expect.objectContaining({ id: marco.id, name: 'Marco Rossi', family: { id: family.id, name: 'Famiglia Rossi' } }),
    ])

    // The holder sends the link again: the reminder, to his email, with the same link. Not for another family.
    const holder = { userId: user.id, ip: null }
    const [reminder] = await resendSelfSignedRelease(db, ctx, {
      familyId: family.id,
      requestId: request.id,
      actor: holder,
    })
    expect(reminder).toMatchObject({ to: ADULT_RELEASE_DATA.email, template: 'release.self_reminder', sensitive: true })
    expect(reminder!.html).toContain(signatureLinkPath(KEY, request.id))
    const [reminded] = await db.select().from(t.signatureRequests).where(eq(t.signatureRequests.id, request.id))
    expect(reminded!.remindedAt).not.toBeNull()
    const other = await makeFamily(db)
    await expect(
      resendSelfSignedRelease(db, ctx, { familyId: other.family.id, requestId: request.id, actor: holder }),
    ).rejects.toMatchObject({ statusCode: 404 })
    // The administration's reminder is the same email.
    const [adminReminder] = await remindRequests(db, ctx, {
      areas: SYSTEM,
      requestId: request.id,
      actor: { userId: admin.id },
    })
    expect(adminReminder).toMatchObject({ to: ADULT_RELEASE_DATA.email, template: 'release.self_reminder' })

    // Signed: so it reads, and there is no link to send any more.
    const { code } = await issueSignatureCode(db, ctx, { requestId: request.id, ...link(request.id) })
    await signRequest(db, ctx, uploadsDir, {
      requestId: request.id,
      ...link(request.id),
      code,
      name: 'Marco Rossi',
      approvals: RELEASE_APPROVAL_IDS,
      ip: null,
      userAgent: null,
    })
    expect((await selfSignedReleases(db, family.id))[0]).toMatchObject({ status: 'signed' })
    await expect(
      resendSelfSignedRelease(db, ctx, { familyId: family.id, requestId: request.id, actor: holder }),
    ).rejects.toMatchObject({ statusCode: 409 })
    expect((await listDocuments(db, {}, SYSTEM)).find(item => item.id === request.documentId)!.views).toEqual({
      seen: 1,
      audience: 1,
    })
    // As for an account's request, a disabled family is no longer counted.
    await db.update(t.users).set({ status: 'disabled' }).where(eq(t.users.id, user.id))
    expect((await listDocuments(db, {}, SYSTEM)).find(item => item.id === request.documentId)!.views).toEqual({
      seen: 0,
      audience: 0,
    })
  })
})
