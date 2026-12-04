// The photos of the lodgings (docs/spec.md 3.11): the administration adds them, puts them in order and gives them a
// caption; a family sees those of the lodging it has in a session once the layout is shown to the families
// (camp_sessions.lodgingsSharedAt). Explicit imports only, so the database tests can load this file
// (tests/db/lodging-photos.test.ts).
import { and, asc, count, eq, inArray, max, sql } from 'drizzle-orm'
import { LODGING_PHOTOS_MAX } from '../../shared/schemas/lodgings'
import type { FamilyLodging, LodgingPhoto } from '../../shared/types/lodgings'
import type { FilePurpose, UploadMimeType, UserRole } from '../../shared/utils/constants'
import { lodgingName } from '../../shared/utils/lodgings'
import { campSessions, families, files, lodgingPhotos, lodgings, sessionFamilies } from '../db/schema'
import { writeAudit } from './audit'
import type { DbOrTx } from './db'
import { DomainError } from './errors'
import type { Actor } from './sessions'
import { storeFile } from './storage'

/** A lodging as the layout tells it (Lodging): the administration's list and tab, and what a family reads of its own. */
export const lodgingColumns = {
  id: lodgings.id,
  name: lodgings.name,
  location: lodgings.location,
  beds: lodgings.beds,
  singleBeds: lodgings.singleBeds,
  doubleBeds: lodgings.doubleBeds,
  sofaBeds: lodgings.sofaBeds,
  accessible: lodgings.accessible,
  features: lodgings.features,
  description: lodgings.description,
}

/**
 * A family sees the lodging it has in a session once the layout is shown to the families, while it holds its place
 * and has been invited (a participation still `selected` is not shown to the family at all). A lodging stays on a
 * participation only while it holds its place (session_families_lodging), and goes when the session is cancelled.
 */
const lodgingShown = sql`(${campSessions.lodgingsSharedAt} is not null and ${sessionFamilies.lodgingId} is not null and ${sessionFamilies.status} in ('invited', 'confirmed'))`

const photoNotFound = () => new DomainError(404, 'Foto non trovata')

/** The lodging, or 404; locked until the end of the transaction when its photos change. */
async function requireLodging(db: DbOrTx, lodgingId: string, lock = false) {
  const query = db
    .select({ id: lodgings.id, name: lodgings.name, location: lodgings.location })
    .from(lodgings)
    .where(eq(lodgings.id, lodgingId))
  const [lodging] = await (lock ? query.for('update') : query)
  if (!lodging) throw new DomainError(404, 'Alloggio non trovato')
  return lodging
}

/** The photos of the lodgings in their order, by lodging. */
async function photosOf(db: DbOrTx, lodgingIds: string[]): Promise<Map<string, LodgingPhoto[]>> {
  const byLodging = new Map<string, LodgingPhoto[]>()
  if (!lodgingIds.length) return byLodging
  const rows = await db
    .select({
      lodgingId: lodgingPhotos.lodgingId,
      id: lodgingPhotos.id,
      fileId: lodgingPhotos.fileId,
      caption: lodgingPhotos.caption,
    })
    .from(lodgingPhotos)
    .where(inArray(lodgingPhotos.lodgingId, lodgingIds))
    .orderBy(asc(lodgingPhotos.position), asc(lodgingPhotos.createdAt), asc(lodgingPhotos.id))
  for (const { lodgingId, ...photo } of rows) {
    const photos = byLodging.get(lodgingId)
    if (photos) photos.push(photo)
    else byLodging.set(lodgingId, [photo])
  }
  return byLodging
}

/** The photos of one lodging, in their order. */
async function photosOfLodging(db: DbOrTx, lodgingId: string): Promise<LodgingPhoto[]> {
  return (await photosOf(db, [lodgingId])).get(lodgingId) ?? []
}

/** GET /api/admin/lodgings/:id/photos: the photos of a lodging, in their order. */
export async function lodgingPhotosOf(db: DbOrTx, lodgingId: string): Promise<LodgingPhoto[]> {
  const lodging = await requireLodging(db, lodgingId)
  return photosOfLodging(db, lodging.id)
}

/** Adds a photo after the others, up to LODGING_PHOTOS_MAX. Audited. */
export async function addLodgingPhoto(
  db: DbOrTx,
  uploadsDir: string,
  input: { lodgingId: string; data: Uint8Array; filename: string; mimeType: UploadMimeType; actor: Actor },
): Promise<LodgingPhoto[]> {
  // Locked, so that photos added at the same time are counted and put in order one after the other.
  const lodging = await requireLodging(db, input.lodgingId, true)
  const [stats] = await db
    .select({ total: count(), last: max(lodgingPhotos.position) })
    .from(lodgingPhotos)
    .where(eq(lodgingPhotos.lodgingId, lodging.id))
  if (stats!.total >= LODGING_PHOTOS_MAX) {
    throw new DomainError(
      409,
      `«${lodgingName(lodging)}» ha già ${LODGING_PHOTOS_MAX} foto: togline una per aggiungerne un’altra`,
    )
  }
  const file = await storeFile(db, uploadsDir, {
    data: input.data,
    originalName: input.filename,
    mimeType: input.mimeType,
    purpose: 'lodging_photo',
    uploadedBy: input.actor.userId,
  })
  const [photo] = await db
    .insert(lodgingPhotos)
    .values({ lodgingId: lodging.id, fileId: file.id, position: (stats!.last ?? -1) + 1 })
    .returning({ id: lodgingPhotos.id })
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'lodging.photo_add',
    entityType: 'lodging',
    entityId: lodging.id,
    data: { photoId: photo!.id, fileId: file.id },
    ip: input.actor.ip,
  })
  return photosOfLodging(db, lodging.id)
}

/** Changes the caption of a photo; null takes it away. */
export async function captionLodgingPhoto(
  db: DbOrTx,
  input: { lodgingId: string; photoId: string; caption: string | null },
): Promise<LodgingPhoto[]> {
  const [row] = await db
    .update(lodgingPhotos)
    .set({ caption: input.caption })
    .where(and(eq(lodgingPhotos.id, input.photoId), eq(lodgingPhotos.lodgingId, input.lodgingId)))
    .returning({ id: lodgingPhotos.id })
  if (!row) throw photoNotFound()
  return photosOfLodging(db, input.lodgingId)
}

/** Puts the photos of a lodging in the order given: all of them, each once (409 when they changed meanwhile). */
export async function orderLodgingPhotos(
  db: DbOrTx,
  input: { lodgingId: string; order: string[] },
): Promise<LodgingPhoto[]> {
  const lodging = await requireLodging(db, input.lodgingId, true)
  const current = await db
    .select({ id: lodgingPhotos.id, position: lodgingPhotos.position })
    .from(lodgingPhotos)
    .where(eq(lodgingPhotos.lodgingId, lodging.id))
  const positions = new Map(current.map(row => [row.id, row.position]))
  if (positions.size !== input.order.length || !input.order.every(id => positions.has(id))) {
    throw new DomainError(409, 'Le foto sono cambiate nel frattempo: ricarica la pagina e riprova')
  }
  // Only the photos that move: one step of «Sposta prima» or «Sposta dopo» writes two of them.
  for (const [position, id] of input.order.entries()) {
    if (positions.get(id) !== position) {
      await db.update(lodgingPhotos).set({ position }).where(eq(lodgingPhotos.id, id))
    }
  }
  return photosOfLodging(db, lodging.id)
}

/**
 * Deletes the file records of the photos of a lodging, or of one of them, and the photos with them: their bytes go
 * after the commit.
 */
function deleteFilesOf(db: DbOrTx, photos: { lodgingId: string; photoId?: string }) {
  const which = and(
    eq(lodgingPhotos.lodgingId, photos.lodgingId),
    photos.photoId ? eq(lodgingPhotos.id, photos.photoId) : undefined,
  )
  return db
    .delete(files)
    .where(inArray(files.id, db.select({ id: lodgingPhotos.fileId }).from(lodgingPhotos).where(which)))
    .returning({ id: files.id, storageKey: files.storageKey })
}

/**
 * Removes a photo: its file record goes now (the photo with it), its bytes after the commit (`storageKeys`). Audited.
 */
export async function removeLodgingPhoto(
  db: DbOrTx,
  input: { lodgingId: string; photoId: string; actor: Actor },
): Promise<{ photos: LodgingPhoto[]; storageKeys: string[] }> {
  const [removed] = await deleteFilesOf(db, input)
  if (!removed) throw photoNotFound()
  await writeAudit(db, {
    actorUserId: input.actor.userId,
    action: 'lodging.photo_remove',
    entityType: 'lodging',
    entityId: input.lodgingId,
    data: { photoId: input.photoId, fileId: removed.id },
    ip: input.actor.ip,
  })
  return { photos: await photosOfLodging(db, input.lodgingId), storageKeys: [removed.storageKey] }
}

/** Deletes the files of the photos of a lodging that goes (the photos with them): their bytes after the commit. */
export async function deletePhotoFiles(db: DbOrTx, lodgingId: string): Promise<string[]> {
  const removed = await deleteFilesOf(db, { lodgingId })
  return removed.map(row => row.storageKey)
}

/** The lodgings the family sees in its sessions (lodgingShown), with their photos, by participation. */
export async function familyLodgings(db: DbOrTx, familyId: string): Promise<Map<string, FamilyLodging>> {
  const rows = await db
    .select({ participationId: sessionFamilies.id, ...lodgingColumns })
    .from(sessionFamilies)
    .innerJoin(campSessions, eq(campSessions.id, sessionFamilies.sessionId))
    .innerJoin(lodgings, eq(lodgings.id, sessionFamilies.lodgingId))
    .where(and(eq(sessionFamilies.familyId, familyId), lodgingShown))
  const photos = await photosOf(
    db,
    rows.map(row => row.id),
  )
  return new Map(
    rows.map(({ participationId, ...lodging }) => [
      participationId,
      { ...lodging, photos: photos.get(lodging.id) ?? [] },
    ]),
  )
}

/**
 * Whether the file is a photo of a lodging the family of the account sees in one of its sessions (lodgingShown):
 * GET /api/files/:id lets it open it. Any other file, or account, is false without a query.
 */
export async function isShownLodgingPhoto(
  db: DbOrTx,
  user: { id: string; role: UserRole },
  file: { id: string; purpose: FilePurpose },
): Promise<boolean> {
  if (file.purpose !== 'lodging_photo' || user.role !== 'family') return false
  const [row] = await db
    .select({ id: lodgingPhotos.id })
    .from(lodgingPhotos)
    .innerJoin(sessionFamilies, eq(sessionFamilies.lodgingId, lodgingPhotos.lodgingId))
    .innerJoin(families, eq(families.id, sessionFamilies.familyId))
    .innerJoin(campSessions, eq(campSessions.id, sessionFamilies.sessionId))
    .where(and(eq(lodgingPhotos.fileId, file.id), eq(families.userId, user.id), lodgingShown))
    .limit(1)
  return Boolean(row)
}
