// The releases of a family (liberatoria, docs/spec.md 3.8), one per person, of the kind of who signs it (cardSigner):
// `adult` the holder's own, `guardian` the holder's for a minor or for whom they represent as guardian. Prepared once
// the family confirmed its data (emergency contacts, the choice on photos) and the cards of who signs and of who takes
// part are complete, in the text the administration keeps in release_texts for that kind (the Fondazione's until
// the first save); the holder signs it in Documenti. When the data of a person changes their release is made again
// with the text in force and the old one archived (its pending signature cancelled). A new text alone changes
// nothing: the administration asks for it (renewReleases). The release of before, one per family (no member),
// stays in force until each person has theirs. Who signs alone (`self`) has none yet: their release needs a
// signature without an account. No health data in it. Explicit imports only, so the database tests can load it.
import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { EMERGENCY_CONTACTS, PHOTO_USES, type PhotoUse } from '../../shared/content/family-form'
import { releaseBlocks, releaseTitle, type ReleaseInput } from '../../shared/content/release'
import { DEFAULT_RELEASE_TEXTS } from '../../shared/content/release-texts'
import type { ReleaseTextSaveValues } from '../../shared/schemas/releases'
import type { ReleaseTextDto } from '../../shared/types/families'
import { RELEASE_KINDS, type ReleaseKind } from '../../shared/utils/constants'
import { cardSigner, formatTown, fullName, isCardToComplete } from '../../shared/utils/format'
import { documents, families, releaseTexts, signatureRequests, users } from '../db/schema'
import type { EmailContext, EmailMessage } from '../emails/types'
import { writeAudit } from './audit'
import { sha256 } from './crypto'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import { cardChecks, cardChecksByFamily, type Actor } from './families'
import { releasePdf } from './release-pdf'
import { signatureRequestEmails } from './signature-requests'
import { createGeneratedDocument, setDocumentArchived } from './signatures'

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

const SUBTITLES: Record<ReleaseKind, (input: ReleaseInput) => string> = {
  adult: () => 'Modulo per maggiorenni · Invictus Camp · Fondazione Vanni Longo',
  guardian: input => `Modulo per minori e persone con tutore · firma ${input.signer.name}`,
}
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

async function templates(db: DbOrTx): Promise<Record<ReleaseKind, Template>> {
  const texts = await Promise.all(RELEASE_KINDS.map(kind => getReleaseText(db, kind)))
  return Object.fromEntries(texts.map(text => [text.kind, templateOf(text.kind, text.body)])) as Record<
    ReleaseKind,
    Template
  >
}

/** The answer to a question of the family's data, as text: '' when not answered. */
function answer(family: Family, id: string): string {
  const value = family.formAnswers[id]
  return typeof value === 'string' ? value.trim() : ''
}

const holderOf = (cards: Card[]) => cards.find(card => card.userId !== null)
const signerOf = (card: Card) => cardSigner({ ...card, holder: card.userId !== null })

/**
 * What the release of each person is written from, by card: none while the family has not confirmed its data or
 * the holder's card is to complete, none for a card to complete or of someone who signs alone.
 */
function releasePlan(family: Family, cards: Card[]): Map<string, ReleaseInput> {
  const plan = new Map<string, ReleaseInput>()
  const photoUse = answer(family, 'photoUse') as PhotoUse
  if (family.formStatus !== 'submitted' || !PHOTO_USES.includes(photoUse)) return plan
  const [name1, phone1, name2, phone2] = EMERGENCY_CONTACTS.questions.map(question => answer(family, question.id))
  const holder = holderOf(cards)
  if (!name1 || !phone1 || !holder || isCardToComplete(holder)) return plan

  const person = (card: Card) => ({
    name: fullName(card),
    birthDate: card.birthDate,
    birthPlace: card.birthPlace ?? '',
    fiscalCode: card.fiscalCode ?? '',
  })
  const signer = {
    ...person(holder),
    residence: [family.address, formatTown(family)].filter(Boolean).join(', '),
    phone: family.phone || family.accountPhone || '',
    email: family.email,
  }
  const contacts = [{ name: name1, phone: phone1 }, ...(name2 && phone2 ? [{ name: name2, phone: phone2 }] : [])]
  for (const card of cards) {
    const signs = signerOf(card)
    if (signs === 'self' || isCardToComplete(card)) continue
    plan.set(card.id, {
      kind: signs === 'holder' ? 'adult' : 'guardian',
      signer,
      participant: signs === 'holder' ? null : person(card),
      contacts,
      photoUse,
      healthConsent: family.healthDataConsentAt !== null,
    })
  }
  return plan
}

/**
 * Prepares (or redoes) the release of each person whose data is complete; returns the emails asking to sign them.
 * A release in force stays while the data of its person is the same, whatever its text; in a renewal (`renewWith`,
 * the text in force of a kind) a release of that kind stays only if it is written with that text too.
 */
export async function familyReleases(
  db: DbOrTx,
  input: {
    familyId: string
    ctx: EmailContext
    uploadsDir: string
    actor: { userId: string; ip?: string | null }
    renewWith?: Template
  },
): Promise<EmailMessage[]> {
  // Locked: two saves at once would both see the releases in force and both make new ones.
  const [family] = await familiesQuery(db).where(eq(families.id, input.familyId)).for('update', { of: families })
  if (!family) return []
  const cards = await cardChecks(db, family.id)
  const plan = releasePlan(family, cards)
  const current = await db
    .select({ id: documents.id, memberId: documents.memberId, digest: documents.sourceDigest })
    .from(documents)
    .where(and(eq(documents.familyId, family.id), isNull(documents.archivedAt)))
  if (!plan.size && !current.length) return []

  const inForce = new Set<string>()
  for (const release of current) {
    if (!release.memberId) continue
    const data = plan.get(release.memberId)
    const [dataPart, textPart] = release.digest?.split('.') ?? []
    const renewed = input.renewWith && data?.kind === input.renewWith.kind && textPart !== input.renewWith.digest
    if (data && dataPart === dataDigest(data) && !renewed) inForce.add(release.memberId)
    // The release no longer matches its person: it goes, and a new one comes once the data is complete.
    else await setDocumentArchived(db, { documentId: release.id, archived: true, actor: input.actor })
  }

  const texts = plan.size > inForce.size ? await templates(db) : null
  const requestIds: string[] = []
  for (const [memberId, data] of plan) {
    if (inForce.has(memberId)) continue
    const template = input.renewWith?.kind === data.kind ? input.renewWith : texts![data.kind]
    const created = await createGeneratedDocument(db, input.uploadsDir, {
      owner: { familyId: family.id, memberId },
      signerId: family.userId,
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
      data: { documentId: created.documentId, memberId, kind: data.kind },
      ip: input.actor.ip ?? null,
    })
  }

  // The release of before covers the family until each person has theirs, who signs alone too.
  const before = current.find(release => !release.memberId)
  if (before && cards.every(card => inForce.has(card.id))) {
    await setDocumentArchived(db, { documentId: before.id, archived: true, actor: input.actor })
  }
  return signatureRequestEmails(db, input.ctx, requestIds)
}

/** The PDF of a release: who takes part in the head, the text filled with the data. */
export function releaseFile(body: string, data: ReleaseInput): Promise<Uint8Array> {
  const name = (data.participant ?? data.signer).name
  return releasePdf(releaseTitle(name), {
    name,
    subtitle: SUBTITLES[data.kind](data),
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
    const data = plans.get(release.familyId!)?.get(release.memberId!)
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
 * with it, signed or not, and the holder asked to sign it. Refused (409) when the text changed since the
 * administration looked at it.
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
