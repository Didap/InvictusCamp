// The releases of a family (liberatoria, docs/spec.md 3.8), one per person, of the kind of who signs it (cardSigner):
// `adult` the holder's own, or that of an adult who signs their own (`self`), `guardian` the holder's for a minor or
// for whom they represent as guardian. Prepared once the family confirmed its data (emergency contacts, the choice on
// photos) and the cards of who signs and of who takes part are complete, in the text the administration keeps in
// release_texts for that kind (the Fondazione's until the first save); the holder signs theirs in Documenti, who
// signs their own does it without an account, by the link of the email of their card. When the data of a person
// changes their release is made again with the text in force and the old one archived (its pending signature
// cancelled). A new text alone changes nothing: the administration asks for it (renewReleases). The release of
// before, one per family (no member), stays in force until each person has theirs. No health data in it. Explicit
// imports only, so the database tests can load it.
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { FOUNDATION } from '../../shared/content/foundation'
import { EMERGENCY_CONTACTS, PHOTO_USES, type PhotoUse } from '../../shared/content/family-form'
import { releaseBlocks, releaseTitle, type ReleaseInput } from '../../shared/content/release'
import { DEFAULT_RELEASE_TEXTS } from '../../shared/content/release-texts'
import type { ReleaseTextSaveValues } from '../../shared/schemas/releases'
import type { ReleaseTextDto, SelfSignedReleaseDto } from '../../shared/types/families'
import type { ReleaseKind } from '../../shared/utils/constants'
import { cardSigner, formatTown, fullName, isCardToComplete } from '../../shared/utils/format'
import { documents, emailLog, families, familyMembers, releaseTexts, signatureRequests, users } from '../db/schema'
import { SELF_RELEASE_KEYS } from '../emails/signatures'
import type { EmailContext, EmailMessage } from '../emails/types'
import { writeAudit } from './audit'
import { sha256 } from './crypto'
import { SYSTEM } from './admin-areas'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import { cardChecks, cardChecksByFamily, type Actor } from './families'
import { documentPdf } from './document-pdf'
import { signatureRequestEmails } from './signature-requests'
import { createGeneratedDocument, remindRequests, setDocumentArchived } from './signatures'

type ReleaseTextState = Omit<ReleaseTextDto, 'inForce' | 'outdated' | 'outdatedSigned'>
type Card = Awaited<ReturnType<typeof cardChecks>>[number]
/** The text the releases of a kind are written with, and its digest. */
interface Template {
  kind: ReleaseKind
  body: string
  digest: string
}

/** What the releases read of a family: its answers, the residence and contacts of the holder. */
const FAMILY_COLUMNS = {
  id: families.id,
  userId: families.userId,
  formStatus: families.formStatus,
  formAnswers: families.formAnswers,
  healthDataConsentAt: families.healthDataConsentAt,
  address: families.address,
  postalCode: families.postalCode,
  city: families.city,
  province: families.province,
  phone: families.phone,
  email: users.email,
  accountPhone: users.phone,
}
const familiesQuery = (db: DbOrTx) =>
  db.select(FAMILY_COLUMNS).from(families).innerJoin(users, eq(users.id, families.userId))
type Family = Awaited<ReturnType<typeof familiesQuery>>[number]

/** Keeps a save of a text and a renewal apart, also before the first save (no row to lock yet). */
const lockKey = (kind: ReleaseKind) => sql`hashtext(${`release_text:${kind}`})`
const templateOf = (kind: ReleaseKind, body: string): Template => ({ kind, body, digest: sha256(body) })
const dataDigest = (input: ReleaseInput) => sha256(JSON.stringify(input))

const DESCRIPTION = 'Preparata dal gestionale con i dati della famiglia: si firma con il codice che arriva via email.'

/** The text of a kind as it is now; `lock` keeps saves and renewals of that kind apart until the commit. */
async function getReleaseText(db: DbOrTx, kind: ReleaseKind, lock = false): Promise<ReleaseTextState> {
  if (lock) await db.execute(sql`select pg_advisory_xact_lock(${lockKey(kind)})`)
  const [row] = await db
    .select({
      body: releaseTexts.body,
      revision: releaseTexts.revision,
      updatedAt: releaseTexts.updatedAt,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(releaseTexts)
    .leftJoin(users, eq(users.id, releaseTexts.updatedBy))
    .where(eq(releaseTexts.key, kind))
    .limit(1)
  if (!row) return { kind, body: DEFAULT_RELEASE_TEXTS[kind], revision: 0, updatedAt: null, updatedByName: null }
  return {
    kind,
    body: row.body,
    revision: row.revision,
    updatedAt: row.updatedAt.toISOString(),
    updatedByName: fullName(row) || null,
  }
}

/** The answer to a question of the family's data, as text: '' when not answered. */
function answer(family: Family, id: string): string {
  const value = family.formAnswers[id]
  return typeof value === 'string' ? value.trim() : ''
}

/** The release of a person as planned: what it is written from, and whether they sign it alone, without an account. */
interface Planned {
  data: ReleaseInput
  selfSigned: boolean
}

/**
 * What the release of each person is written from, by card: none while the family has not confirmed its data or
 * the holder's card is to complete, none for a card to complete. Who signs their own (`self`) is «il sottoscritto»
 * of theirs, with the residence of the family and the phone and email of their card.
 */
function releasePlan(family: Family, cards: Card[]): Map<string, Planned> {
  const plan = new Map<string, Planned>()
  const photoUse = answer(family, 'photoUse') as PhotoUse
  if (family.formStatus !== 'submitted' || !PHOTO_USES.includes(photoUse)) return plan
  const [name1, phone1, name2, phone2] = EMERGENCY_CONTACTS.questions.map(question => answer(family, question.id))
  const holder = cards.find(card => card.userId !== null)
  if (!name1 || !phone1 || !holder || isCardToComplete(holder)) return plan

  const person = (card: Card) => ({
    name: fullName(card),
    birthDate: card.birthDate,
    birthPlace: card.birthPlace ?? '',
    fiscalCode: card.fiscalCode ?? '',
  })
  const residence = [family.address, formatTown(family)].filter(Boolean).join(', ')
  const holderSigner = {
    ...person(holder),
    residence,
    phone: family.phone || family.accountPhone || '',
    email: family.email,
  }
  const contacts = [{ name: name1, phone: phone1 }, ...(name2 && phone2 ? [{ name: name2, phone: phone2 }] : [])]
  for (const card of cards) {
    if (isCardToComplete(card)) continue
    const signs = cardSigner({ ...card, holder: card === holder })
    const selfSigned = signs === 'self'
    plan.set(card.id, {
      data: {
        kind: signs === 'guardian' ? 'guardian' : 'adult',
        signer: selfSigned
          ? { ...person(card), residence, phone: card.phone ?? '', email: card.email ?? '' }
          : holderSigner,
        participant: signs === 'guardian' ? person(card) : null,
        contacts,
        photoUse,
        healthConsent: family.healthDataConsentAt !== null,
      },
      selfSigned,
    })
  }
  return plan
}

/**
 * What to do with the releases already signed whose data changed: redo them and ask to sign again, keep them signed
 * as they are, or refuse the change (409, reason `releases_signed`, with their titles) so the family decides.
 */
export type SignedReleases = 'redo' | 'keep' | 'ask'
export const SIGNED_RELEASES_REASON = 'releases_signed'

/**
 * Prepares (or redoes) the release of each person whose data is complete; returns the emails asking to sign them.
 * A release in force stays while the data of its person is the same, whatever its text; in a renewal (`renewWith`,
 * the text in force of a kind) a release of that kind stays only if it is written with that text too. A signed one
 * whose data changed follows `signed` (redone by default); kept, it takes the new data as its own, so it is not
 * asked about again.
 */
export async function familyReleases(
  db: DbOrTx,
  input: {
    familyId: string
    ctx: EmailContext
    uploadsDir: string
    actor: { userId: string; ip?: string | null }
    renewWith?: Template
    signed?: SignedReleases
  },
): Promise<EmailMessage[]> {
  // Locked: two saves at once would both see the releases in force and both make new ones.
  const [family] = await familiesQuery(db).where(eq(families.id, input.familyId)).for('update', { of: families })
  if (!family) return []
  const cards = await cardChecks(db, family.id)
  const plan = releasePlan(family, cards)
  const current = await db
    .select({
      id: documents.id,
      memberId: documents.memberId,
      digest: documents.sourceDigest,
      title: documents.title,
      // Signed, and whether by who signs their own (without an account): null while not signed.
      signedBySelf: sql<boolean | null>`(${db
        .select({ self: sql`${signatureRequests.userId} is null` })
        .from(signatureRequests)
        .where(and(eq(signatureRequests.documentId, documents.id), eq(signatureRequests.status, 'signed')))
        .limit(1)})`,
    })
    .from(documents)
    .where(and(eq(documents.familyId, family.id), isNull(documents.archivedAt)))
  if (!plan.size && !current.length) return []

  // A renewal asks to sign the new text: nothing signed on the old one is kept.
  const signedChoice = input.renewWith ? 'redo' : (input.signed ?? 'redo')
  const releases = current.flatMap(release => {
    if (!release.memberId) return []
    const planned = plan.get(release.memberId)
    const data = planned?.data
    const [dataPart, textPart] = release.digest?.split('.') ?? []
    const renewed = input.renewWith && data?.kind === input.renewWith.kind && textPart !== input.renewWith.digest
    const digest = data && dataDigest(data)
    // Kept only for the same signer: one who now signs their own, or no longer, needs a release of their own.
    const keepable = textPart !== undefined && planned?.selfSigned === release.signedBySelf
    const state = data && dataPart === digest && !renewed ? 'same' : data && keepable ? 'signed' : 'gone'
    return [{ ...release, memberId: release.memberId, state, newDigest: `${digest}.${textPart}` }]
  })
  const changedSigned = releases.filter(release => release.state === 'signed')
  if (changedSigned.length && signedChoice === 'ask') {
    throw new DomainError(
      409,
      'Questa modifica cambia dati scritti in liberatorie già firmate: scegli se mantenere le firme o firmarle di nuovo.',
      { reason: SIGNED_RELEASES_REASON, titles: changedSigned.map(release => release.title) },
    )
  }

  const inForce = new Set<string>()
  for (const release of releases) {
    if (release.state === 'same') inForce.add(release.memberId)
    else if (release.state === 'signed' && signedChoice === 'keep') {
      // Kept signed as it is: it now stands for the data of its person, so the next change does not ask again.
      await db.update(documents).set({ sourceDigest: release.newDigest }).where(eq(documents.id, release.id))
      await writeAudit(db, {
        actorUserId: input.actor.userId,
        action: 'family.release_kept',
        entityType: 'family',
        entityId: family.id,
        data: { documentId: release.id, memberId: release.memberId },
        ip: input.actor.ip ?? null,
      })
      inForce.add(release.memberId)
    }
    // The release no longer matches its person: it goes, and a new one comes once the data is complete.
    else await setDocumentArchived(db, { documentId: release.id, archived: true, areas: SYSTEM, actor: input.actor })
  }

  // The text of each kind, read the first time a release of that kind is made.
  const texts: Partial<Record<ReleaseKind, Template>> = input.renewWith
    ? { [input.renewWith.kind]: input.renewWith }
    : {}
  const requestIds: string[] = []
  for (const [memberId, { data, selfSigned }] of plan) {
    if (inForce.has(memberId)) continue
    const template = (texts[data.kind] ??= templateOf(data.kind, (await getReleaseText(db, data.kind)).body))
    const created = await createGeneratedDocument(db, input.uploadsDir, {
      owner: { familyId: family.id, memberId },
      accountId: family.userId,
      selfSigned,
      title: releaseTitle((data.participant ?? data.signer).name),
      description: DESCRIPTION,
      category: 'consent',
      pdf: await releaseFile(template.body, data),
      sourceDigest: `${dataDigest(data)}.${template.digest}`,
    })
    inForce.add(memberId)
    requestIds.push(...created.requestIds)
    await writeAudit(db, {
      actorUserId: input.actor.userId,
      action: 'family.release',
      entityType: 'family',
      entityId: family.id,
      data: { documentId: created.documentId, memberId, kind: data.kind, ...(selfSigned ? { selfSigned } : {}) },
      ip: input.actor.ip ?? null,
    })
  }

  // The release of before covers the family until each person has theirs, who signs alone too.
  const before = current.find(release => !release.memberId)
  if (before && cards.every(card => inForce.has(card.id))) {
    await setDocumentArchived(db, { documentId: before.id, archived: true, areas: SYSTEM, actor: input.actor })
  }
  return signatureRequestEmails(db, input.ctx, requestIds)
}

/** The requests of the releases in force of who signs their own in a family, without an account. */
const selfSignedOf = (familyId: string) =>
  and(eq(familyMembers.familyId, familyId), isNull(documents.archivedAt), ne(signatureRequests.status, 'cancelled'))

/** An email with the link that never left: refused, taken back, or its automatic email switched off. */
const NOT_LEFT = new Set(['failed', 'withdrawn', 'disabled'])

/**
 * GET /api/family/releases: the releases in force of who signs their own, in the order of the cards; of those to sign,
 * when their link last left, or that it did not: the log of the emails to their address since the request.
 */
export async function selfSignedReleases(db: DbOrTx, familyId: string): Promise<SelfSignedReleaseDto[]> {
  const rows = await db
    .select({
      id: signatureRequests.id,
      status: signatureRequests.status,
      requestedAt: signatureRequests.requestedAt,
      remindedAt: signatureRequests.remindedAt,
      signedAt: signatureRequests.signedAt,
      title: documents.title,
      firstName: familyMembers.firstName,
      lastName: familyMembers.lastName,
      email: familyMembers.email,
    })
    .from(signatureRequests)
    .innerJoin(familyMembers, eq(familyMembers.id, signatureRequests.memberId))
    .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
    .where(selfSignedOf(familyId))
    .orderBy(asc(familyMembers.position))
  const pending = rows.filter(row => row.status === 'pending')
  const since = pending.map(row => row.requestedAt).sort((a, b) => a.getTime() - b.getTime())[0]
  const sent = since
    ? await db
        .select({
          to: emailLog.toEmail,
          requestId: emailLog.signatureRequestId,
          status: emailLog.status,
          at: emailLog.createdAt,
          sentAt: emailLog.sentAt,
        })
        .from(emailLog)
        .where(
          and(
            inArray(emailLog.template, [...SELF_RELEASE_KEYS]),
            inArray(
              emailLog.toEmail,
              pending.flatMap(row => row.email ?? []),
            ),
            gte(emailLog.createdAt, since),
          ),
        )
        .orderBy(desc(emailLog.createdAt))
    : []
  return rows.map(row => {
    // The last email of this request: by the request, or by its address for those logged before the log knew it.
    const last = sent.find(
      email => (email.requestId ? email.requestId === row.id : email.to === row.email) && email.at >= row.requestedAt,
    )
    return {
      id: row.id,
      name: fullName(row),
      email: row.email ?? '',
      title: row.title,
      status: row.status === 'signed' ? 'signed' : 'pending',
      // When it left: a link that waited in the queue left after it was asked for.
      linkSentAt: (last?.sentAt ?? last?.at ?? row.remindedAt ?? row.requestedAt).toISOString(),
      link: last?.status === 'queued' ? 'waiting' : last && NOT_LEFT.has(last.status) ? 'failed' : 'sent',
      signedAt: row.signedAt?.toISOString() ?? null,
    }
  })
}

/**
 * «Manda di nuovo il link»: the holder sends again to who signs their own the link of their release still to sign, the
 * same as before (a reminder, audited `signature.remind`). 404 for a request of another family or no longer in force.
 */
export async function resendSelfSignedRelease(
  db: DbOrTx,
  ctx: EmailContext,
  input: { familyId: string; requestId: string; actor: Actor },
): Promise<EmailMessage[]> {
  const [row] = await db
    .select({ status: signatureRequests.status })
    .from(signatureRequests)
    .innerJoin(familyMembers, eq(familyMembers.id, signatureRequests.memberId))
    .innerJoin(documents, eq(documents.id, signatureRequests.documentId))
    .where(and(eq(signatureRequests.id, input.requestId), selfSignedOf(input.familyId)))
    .limit(1)
  if (!row) throw new DomainError(404, 'Liberatoria non trovata')
  if (row.status !== 'pending') throw new DomainError(409, 'La liberatoria è già firmata: non serve mandare il link')
  return remindRequests(db, ctx, { requestId: input.requestId, areas: SYSTEM, actor: input.actor })
}

/** The PDF of a release (a document-pdf.ts): who takes part in the head, the text filled with the data. */
export function releaseFile(body: string, data: ReleaseInput): Promise<Uint8Array> {
  const name = (data.participant ?? data.signer).name
  return documentPdf(releaseTitle(name), {
    kicker: 'Liberatoria',
    name,
    subtitle:
      data.kind === 'adult'
        ? `Modulo per maggiorenni · Invictus Camp · ${FOUNDATION.name}`
        : `Modulo per minori e persone con tutore · firma ${data.signer.name}`,
    blocks: releaseBlocks(body, data),
  })
}

/**
 * The releases in force of a kind, and among them those a renewal would write again: their person's data is
 * complete and the release is not written with this text (or no longer with its data).
 */
async function releasesInForce(db: DbOrTx, template: Template) {
  const releases = await db
    .select({
      familyId: documents.familyId,
      memberId: documents.memberId,
      digest: documents.sourceDigest,
      signed: sql<boolean>`exists (select 1 from ${signatureRequests} where ${signatureRequests.documentId} = ${documents.id} and ${signatureRequests.status} = 'signed')`,
    })
    .from(documents)
    .where(and(isNotNull(documents.memberId), isNull(documents.archivedAt)))
  const familyIds = [...new Set(releases.map(release => release.familyId!))]
  if (!familyIds.length) return { inForce: 0, outdated: [] }
  const [rows, cards] = await Promise.all([
    familiesQuery(db).where(inArray(families.id, familyIds)),
    cardChecksByFamily(db, familyIds),
  ])
  const plans = new Map(rows.map(family => [family.id, releasePlan(family, cards.get(family.id) ?? [])]))
  const ofKind = releases.flatMap(release => {
    const data = plans.get(release.familyId!)?.get(release.memberId!)?.data
    return data?.kind === template.kind ? [{ ...release, data }] : []
  })
  const outdated = ofKind.filter(release => release.digest !== `${dataDigest(release.data)}.${template.digest}`)
  return { inForce: ofKind.length, outdated }
}

/** The text of a kind with the state of its releases in force, for the editor. */
export async function releaseTextDto(db: DbOrTx, kind: ReleaseKind): Promise<ReleaseTextDto> {
  const text = await getReleaseText(db, kind)
  const { inForce, outdated } = await releasesInForce(db, templateOf(kind, text.body))
  return {
    ...text,
    inForce,
    outdated: outdated.length,
    outdatedSigned: outdated.filter(release => release.signed).length,
  }
}

/**
 * Saves the text of a kind: refused (409) when someone saved after it was loaded. The releases in force stay as
 * they are until a renewal; a person whose data changes gets the new release with this text.
 */
export async function saveReleaseText(
  db: DbOrTx,
  input: { values: ReleaseTextSaveValues; actor: Actor },
): Promise<ReleaseTextDto> {
  const { kind, body } = input.values
  const current = await getReleaseText(db, kind, true)
  const conflict = () =>
    new DomainError(
      409,
      'Qualcun altro ha salvato il testo mentre lo modificavi. Ricarica la pagina per vedere la sua versione.',
    )
  if (input.values.revision !== current.revision) throw conflict()
  const [row] =
    current.revision === 0
      ? await db
          .insert(releaseTexts)
          .values({ key: kind, body, updatedBy: input.actor.userId })
          .onConflictDoNothing()
          .returning({ revision: releaseTexts.revision })
      : await db
          .update(releaseTexts)
          .set({ body, revision: sql`${releaseTexts.revision} + 1`, updatedBy: input.actor.userId })
          .where(and(eq(releaseTexts.key, kind), eq(releaseTexts.revision, current.revision)))
          .returning({ revision: releaseTexts.revision })
  if (!row) throw conflict()
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'release_text.update',
    entityType: 'release_text',
    // The text before this save: the saved rows tell every version.
    data: { key: kind, revision: row.revision, previous: current.body },
    ip: input.actor.ip,
  })
  return releaseTextDto(db, kind)
}

/**
 * «Chiedi la firma sul nuovo testo»: every release in force of a kind not written with its text is made again
 * with it, signed or not, and who signs it (the holder, or who signs their own) asked to sign it. Refused (409) when
 * the text changed since the administration looked at it.
 */
export async function renewReleases(
  db: DbOrTx,
  input: { kind: ReleaseKind; revision: number; ctx: EmailContext; uploadsDir: string; actor: Actor },
): Promise<{ renewed: number; emails: EmailMessage[] }> {
  const text = await getReleaseText(db, input.kind, true)
  if (input.revision !== text.revision) {
    throw new DomainError(409, 'Il testo è cambiato mentre lo guardavi. Ricarica la pagina e riprova.')
  }
  const template = templateOf(input.kind, text.body)
  const { outdated } = await releasesInForce(db, template)
  const emails: EmailMessage[] = []
  for (const familyId of new Set(outdated.map(release => release.familyId!))) {
    emails.push(...(await familyReleases(db, { ...input, familyId, renewWith: template })))
  }
  return { renewed: outdated.length, emails }
}
