// The release of a family (liberatoria, docs/spec.md 3.8): when every card is complete the camp prepares it
// with the members' data and the family's answers, in the text the administration keeps in release_texts
// (the draft of the code until the first save), and asks the account holder to sign it in Documenti. When the
// data changes, the release is made again with the text in force and the old one archived (its pending
// signature cancelled). A new text alone changes nothing: the administration asks for it (renewReleases).
// No health data in it. Explicit imports only, so the database tests can load it.
import { and, eq, isNull, sql } from 'drizzle-orm'
import { PHOTO_USE, PHOTO_USES, type PhotoUse } from '../../shared/content/family-form'
import {
  DEFAULT_RELEASE_TEXT,
  photoUseWords,
  releaseText,
  type PhotoUseWords,
  type ReleaseInput,
  type ReleasePhotos,
} from '../../shared/content/release'
import type { ReleaseTextSaveValues } from '../../shared/schemas/releases'
import type { ReleaseTextDto } from '../../shared/types/families'
import { fullName, isCardUnfilled } from '../../shared/utils/format'
import { formQuestions, isAnswered } from '../../shared/utils/forms'
import { documents, families, releaseTexts, signatureRequests, users } from '../db/schema'
import type { EmailContext, EmailMessage } from '../emails/types'
import { writeAudit } from './audit'
import { sha256 } from './crypto'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import { cardChecks, cardChecksByFamily, type Actor } from './families'
import { textPdf } from './pdf'
import { getForm } from './questionnaires'
import { signatureRequestEmails } from './signature-requests'
import { createGeneratedDocument, setDocumentArchived } from './signatures'

const FAMILY_RELEASE = 'family'
/** Keeps a save of the text and a renewal apart, also before the first save (no row to lock yet). */
const LOCK_KEY = sql`hashtext('release_text:family')`

type ReleaseTextState = Omit<ReleaseTextDto, 'inForce' | 'outdated' | 'outdatedSigned' | 'words'>
type Family = Pick<typeof families.$inferSelect, 'name' | 'formStatus' | 'formAnswers'>
type Card = Awaited<ReturnType<typeof cardChecks>>[number]
/**
 * The text releases are written with, the words of the options on photos included: like the text, a change of them
 * alone redoes nothing. Its digest (the draft has its own footer, so it counts) is without those words for a release
 * written from the answers of before the options, which does not carry them.
 */
type Template = { body: string; revision: number; words: PhotoUseWords; digest: (input: ReleaseInput) => string }

async function templateOf(db: DbOrTx, { body, revision }: { body: string; revision: number }): Promise<Template> {
  const form = await getForm(db, 'family')
  const question = formQuestions(form.content.sections).find(item => item.id === PHOTO_USE.id)
  const words = photoUseWords(question?.options)
  const text = { body, draft: !revision }
  return {
    body,
    revision,
    words,
    digest: input => sha256(JSON.stringify('photoUse' in input ? { ...text, photoUse: words[input.photoUse] } : text)),
  }
}

/** The text of the family release as it is now; `lock` keeps saves and renewals apart until the commit. */
async function getReleaseText(db: DbOrTx, lock = false): Promise<ReleaseTextState> {
  if (lock) await db.execute(sql`select pg_advisory_xact_lock(${LOCK_KEY})`)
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
    .where(eq(releaseTexts.key, FAMILY_RELEASE))
    .limit(1)
  if (!row) return { body: DEFAULT_RELEASE_TEXT, revision: 0, updatedAt: null, updatedByName: null }
  return {
    body: row.body,
    revision: row.revision,
    updatedAt: row.updatedAt.toISOString(),
    updatedByName: fullName(row) || null,
  }
}

/**
 * What the family allows of its photos, once it confirmed its data; otherwise null. A family that answered the two
 * questions of before and not yet the new one keeps those answers: its release stays as it is until then.
 */
function photosOf(family: Family): ReleasePhotos | null {
  if (family.formStatus !== 'submitted') return null
  const { photoUse, photoConsent, publicationConsent } = family.formAnswers
  // An answer the release does not know is not the one of before: the family answers again.
  if (isAnswered(photoUse)) {
    return PHOTO_USES.includes(photoUse as PhotoUse) ? { photoUse: photoUse as PhotoUse } : null
  }
  return typeof photoConsent === 'boolean' && typeof publicationConsent === 'boolean'
    ? { photoConsent, publicationConsent }
    : null
}

/**
 * What the release of a family is written from, with its digest; null while the data is not complete.
 * `documents.sourceDigest` is this digest, a dot, the digest of the text.
 */
function releaseData(family: Family, holder: string, cards: Card[]) {
  const photos = photosOf(family)
  // The release of the family reads names, birth dates and relationships: what the release per person will need
  // (birthplace, codice fiscale, contacts) keeps the cards to complete, never archives a release in force.
  if (!photos || !cards.length || cards.some(isCardUnfilled)) return null
  const input: ReleaseInput = {
    familyName: family.name,
    referent: holder,
    members: cards.map(card => ({ name: fullName(card), birthDate: card.birthDate, relationship: card.relationship })),
    ...photos,
  }
  return { input, digest: sha256(JSON.stringify(input)) }
}

/**
 * Prepares (or redoes) the release once every card is complete; returns the email asking to sign it. A
 * release in force stays while the family's data is the same, whatever its text; in a renewal (`renewWith`,
 * the text in force) it stays only if it is written with that text too.
 */
export async function familyRelease(
  db: DbOrTx,
  input: {
    familyId: string
    ctx: EmailContext
    uploadsDir: string
    actor: { userId: string; ip?: string | null }
    renewWith?: Template
  },
): Promise<EmailMessage[]> {
  // Locked: two saves at once would both see the release in force and both make a new one.
  const [row] = await db
    .select({ family: families, firstName: users.firstName, lastName: users.lastName })
    .from(families)
    .innerJoin(users, eq(users.id, families.userId))
    .where(eq(families.id, input.familyId))
    .for('update', { of: families })
  if (!row) return []
  const { family } = row
  const [current] = await db
    .select({ id: documents.id, digest: documents.sourceDigest })
    .from(documents)
    .where(and(eq(documents.familyId, family.id), isNull(documents.archivedAt)))
  const answered = photosOf(family) !== null
  if (!answered && !current) return []
  const data = answered ? releaseData(family, fullName(row), await cardChecks(db, family.id)) : null
  const [currentData, currentText] = current?.digest?.split('.') ?? []
  if (
    current &&
    data &&
    currentData === data.digest &&
    (!input.renewWith || currentText === input.renewWith.digest(data.input))
  ) {
    return []
  }
  // The release in force no longer matches the family: it goes, and a new one comes once the data is complete.
  if (current) await setDocumentArchived(db, { documentId: current.id, archived: true, actor: input.actor })
  if (!data) return []

  const template = input.renewWith ?? (await templateOf(db, await getReleaseText(db)))
  const text = releaseText(template.body, data.input, template.words)
  const { documentId, requestIds } = await createGeneratedDocument(db, input.uploadsDir, {
    owner: { familyId: family.id },
    signerId: family.userId,
    title: text.title,
    description: 'Preparata dal gestionale con i dati dei componenti e le risposte della famiglia.',
    category: 'consent',
    pdf: await textPdf(
      text.title,
      text.paragraphs,
      template.revision
        ? 'Preparata dal gestionale con i dati dei componenti e le risposte della famiglia.'
        : 'Testo di esempio preparato dal gestionale con i dati dei componenti: il testo definitivo lo dà il camp.',
    ),
    sourceDigest: `${data.digest}.${template.digest(data.input)}`,
  })
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'family.release',
    entityType: 'family',
    entityId: family.id,
    data: { documentId, replaced: current?.id ?? null },
    ip: input.actor.ip ?? null,
  })
  return signatureRequestEmails(db, input.ctx, requestIds)
}

/**
 * The releases in force, and among them those a renewal would write again: the family's data is complete and
 * the release is not written with this text (or no longer with its data).
 */
async function releasesInForce(db: DbOrTx, template: Template) {
  const releases = await db
    .select({
      familyId: families.id,
      digest: documents.sourceDigest,
      name: families.name,
      formStatus: families.formStatus,
      formAnswers: families.formAnswers,
      firstName: users.firstName,
      lastName: users.lastName,
      signed: sql<boolean>`exists (select 1 from ${signatureRequests} where ${signatureRequests.documentId} = ${documents.id} and ${signatureRequests.status} = 'signed')`,
    })
    .from(documents)
    .innerJoin(families, eq(families.id, documents.familyId))
    .innerJoin(users, eq(users.id, families.userId))
    .where(isNull(documents.archivedAt))
  const cards = await cardChecksByFamily(
    db,
    releases.map(release => release.familyId),
  )
  const outdated = releases.filter(release => {
    const data = releaseData(release, fullName(release), cards.get(release.familyId) ?? [])
    return data !== null && `${data.digest}.${template.digest(data.input)}` !== release.digest
  })
  return { inForce: releases.length, outdated }
}

/** The text with the state of the releases in force, for the editor. */
export async function releaseTextDto(db: DbOrTx): Promise<ReleaseTextDto> {
  const text = await getReleaseText(db)
  const template = await templateOf(db, text)
  const { inForce, outdated } = await releasesInForce(db, template)
  return {
    ...text,
    words: template.words,
    inForce,
    outdated: outdated.length,
    outdatedSigned: outdated.filter(release => release.signed).length,
  }
}

/**
 * Saves the text: refused (409) when someone saved after it was loaded. The releases in force stay as they are
 * until a renewal; a family whose data changes gets its new release with this text.
 */
export async function saveReleaseText(
  db: DbOrTx,
  input: { values: ReleaseTextSaveValues; actor: Actor },
): Promise<ReleaseTextDto> {
  const current = await getReleaseText(db, true)
  const conflict = () =>
    new DomainError(
      409,
      'Qualcun altro ha salvato il testo mentre lo modificavi. Ricarica la pagina per vedere la sua versione.',
    )
  if (input.values.revision !== current.revision) throw conflict()
  const { body } = input.values
  const [row] =
    current.revision === 0
      ? await db
          .insert(releaseTexts)
          .values({ key: FAMILY_RELEASE, body, updatedBy: input.actor.userId })
          .onConflictDoNothing()
          .returning({ revision: releaseTexts.revision })
      : await db
          .update(releaseTexts)
          .set({ body, revision: sql`${releaseTexts.revision} + 1`, updatedBy: input.actor.userId })
          .where(and(eq(releaseTexts.key, FAMILY_RELEASE), eq(releaseTexts.revision, current.revision)))
          .returning({ revision: releaseTexts.revision })
  if (!row) throw conflict()
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'release_text.update',
    entityType: 'release_text',
    // The text before this save: the saved rows tell every version.
    data: { key: FAMILY_RELEASE, revision: row.revision, previous: current.body },
    ip: input.actor.ip,
  })
  return releaseTextDto(db)
}

/**
 * «Chiedi la firma sul nuovo testo»: every release in force not written with this text is made again with
 * it, signed or not, and the family asked to sign it. Refused (409) when the text changed since the
 * administration looked at it.
 */
export async function renewReleases(
  db: DbOrTx,
  input: { revision: number; ctx: EmailContext; uploadsDir: string; actor: Actor },
): Promise<{ renewed: number; emails: EmailMessage[] }> {
  const text = await getReleaseText(db, true)
  if (input.revision !== text.revision) {
    throw new DomainError(409, 'Il testo è cambiato mentre lo guardavi. Ricarica la pagina e riprova.')
  }
  const template = await templateOf(db, text)
  const { outdated } = await releasesInForce(db, template)
  const emails: EmailMessage[] = []
  for (const { familyId } of outdated) {
    emails.push(...(await familyRelease(db, { ...input, familyId, renewWith: template })))
  }
  return { renewed: outdated.length, emails }
}
