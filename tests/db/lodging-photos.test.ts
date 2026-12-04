// The photos of the lodgings (docs/spec.md 3.11): added, captioned, ordered and removed by the administration; a
// family sees the lodging it has in a session, with its photos, only once the layout is shown to the families.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  addLodgingPhoto,
  captionLodgingPhoto,
  isShownLodgingPhoto,
  lodgingPhotosOf,
  orderLodgingPhotos,
  removeLodgingPhoto,
} from '../../server/domain/lodging-photos'
import { assignLodging, createLodging, deleteLodging, listLodgings, shareLodgings } from '../../server/domain/lodgings'
import { answerInvitation, familySessions } from '../../server/domain/sessions'
import { LODGING_PHOTOS_MAX, lodgingSchema } from '../../shared/schemas/lodgings'
import type { ParticipationStatus, SessionStatus, UserRole } from '../../shared/utils/constants'
import { makeAdmin, makeFamily, makeSession, makeStaff, t, useTestDb } from './helpers'

const db = useTestDb()
const uploadsDir = mkdtempSync(join(tmpdir(), 'invictus-lodging-photos-'))

async function setup(status: SessionStatus = 'confirmed') {
  const admin = await makeAdmin(db)
  const actor = { userId: admin.id, ip: '127.0.0.1' }
  const session = await makeSession(db, { status })
  const lodgingId = await createLodging(
    db,
    lodgingSchema.parse({
      name: 'Camera 3',
      location: 'melina',
      beds: 4,
      doubleBeds: 1,
      singleBeds: 2,
      accessible: true,
      features: ['kitchen'],
      description: 'Primo piano, le chiavi alla reception',
    }),
  )
  /** Adds a photo to a lodging: the bytes do not matter here, the upload checked them. */
  const add = (lodging = lodgingId, name = 'foto.jpg') =>
    addLodgingPhoto(db, uploadsDir, {
      lodgingId: lodging,
      data: new TextEncoder().encode(name),
      filename: name,
      mimeType: 'image/jpeg',
      actor,
    })
  return { admin, actor, session, lodgingId, add }
}

/** A family in the session, invited or confirmed unless said otherwise (`selected`: not invited yet). */
async function joinSession(sessionId: string, name: string, status: ParticipationStatus = 'confirmed') {
  const { user, family } = await makeFamily(db, { name })
  const [participation] = await db
    .insert(t.sessionFamilies)
    .values({
      sessionId,
      familyId: family.id,
      kind: 'slot',
      status,
      invitedAt: status === 'selected' ? null : new Date(),
    })
    .returning()
  return { user, family, participation: participation! }
}

const auditOf = (action: string) => db.select().from(t.auditLog).where(eq(t.auditLog.action, action))

/** Whether the account may open the photo through GET /api/files/:id. */
const sees = (user: { id: string; role: UserRole }, photo: { fileId: string }) =>
  isShownLodgingPhoto(db, user, { id: photo.fileId, purpose: 'lodging_photo' })

describe('the photos of a lodging', () => {
  it('adds photos in order, captions them, puts them in a new order and removes one with its file', async () => {
    const { admin, lodgingId, add } = await setup()
    await add(lodgingId, 'ingresso.jpg')
    await add(lodgingId, 'bagno.jpg')
    const [first, second, third] = await add(lodgingId, 'cucina.jpg')
    expect([first, second, third].every(Boolean)).toBe(true)
    const [file] = await db.select().from(t.files).where(eq(t.files.id, first!.fileId))
    expect(file).toMatchObject({
      originalName: 'ingresso.jpg',
      purpose: 'lodging_photo',
      uploadedBy: admin.id,
      ownerUserId: null,
    })
    expect(await auditOf('lodging.photo_add')).toHaveLength(3)

    const captioned = await captionLodgingPhoto(db, { lodgingId, photoId: second!.id, caption: 'Il bagno' })
    expect(captioned.map(photo => photo.caption)).toEqual([null, 'Il bagno', null])

    const ordered = await orderLodgingPhotos(db, { lodgingId, order: [third!.id, first!.id, second!.id] })
    expect(ordered.map(photo => photo.id)).toEqual([third!.id, first!.id, second!.id])
    expect((await lodgingPhotosOf(db, lodgingId)).map(photo => photo.id)).toEqual(ordered.map(photo => photo.id))
    // All of them, each once: a missing photo or one of another lodging means the page is out of date.
    await expect(orderLodgingPhotos(db, { lodgingId, order: [third!.id, first!.id] })).rejects.toMatchObject({
      statusCode: 409,
    })

    const { photos, storageKeys } = await removeLodgingPhoto(db, {
      lodgingId,
      photoId: first!.id,
      actor: { userId: admin.id },
    })
    expect(photos.map(photo => photo.id)).toEqual([third!.id, second!.id])
    expect(storageKeys).toEqual([file!.storageKey])
    expect(await db.select().from(t.files).where(eq(t.files.id, first!.fileId))).toEqual([])
    expect(await auditOf('lodging.photo_remove')).toHaveLength(1)
    expect((await listLodgings(db))[0]).toMatchObject({ photos: 2 })
  })

  it('refuses a photo of another lodging, a missing lodging and more than the most photos', async () => {
    const { lodgingId, add } = await setup()
    const other = await createLodging(db, lodgingSchema.parse({ name: 'Camera 4', location: 'melina', beds: 2 }))
    const [theirs] = await add(other)
    await expect(captionLodgingPhoto(db, { lodgingId, photoId: theirs!.id, caption: 'No' })).rejects.toMatchObject({
      statusCode: 404,
    })
    await expect(
      removeLodgingPhoto(db, { lodgingId, photoId: theirs!.id, actor: { userId: null } }),
    ).rejects.toMatchObject({ statusCode: 404 })
    await expect(orderLodgingPhotos(db, { lodgingId: other, order: [crypto.randomUUID()] })).rejects.toMatchObject({
      statusCode: 409,
    })
    await expect(add(crypto.randomUUID())).rejects.toMatchObject({ statusCode: 404 })

    for (let i = 0; i < LODGING_PHOTOS_MAX; i++) await add(lodgingId)
    await expect(add(lodgingId)).rejects.toMatchObject({
      statusCode: 409,
      message: `«Camera 3 (B&B Melina)» ha già ${LODGING_PHOTOS_MAX} foto: togline una per aggiungerne un’altra`,
    })
  })

  it('deletes the photos and their files with the lodging', async () => {
    const { actor, lodgingId, add } = await setup()
    await add()
    const photos = await add()
    const { storageKeys } = await deleteLodging(db, lodgingId, actor)
    expect(storageKeys).toHaveLength(2)
    expect(await db.select().from(t.lodgingPhotos)).toEqual([])
    expect(await db.select().from(t.files).where(eq(t.files.id, photos[0]!.fileId))).toEqual([])
  })
})

describe('the lodging a family sees', () => {
  it('shows a family its lodging and photos once the layout is shown, while it holds its place', async () => {
    const { actor, session, lodgingId, add } = await setup()
    const [photo] = await add()
    const rossi = await joinSession(session.id, 'Famiglia Rossi', 'invited')
    const bianchi = await joinSession(session.id, 'Famiglia Bianchi')
    const place = (participationId: string, lodging: string | null) =>
      assignLodging(db, { sessionId: session.id, participationId, lodgingId: lodging, actor })
    await place(rossi.participation.id, lodgingId)
    const lodgingOfRossi = async () => (await familySessions(db, rossi.family.id))[0]!.lodging

    // While the layout is being made the family sees nothing, not even the photo.
    expect(await lodgingOfRossi()).toBeNull()
    expect(await sees(rossi.user, photo!)).toBe(false)

    await shareLodgings(db, { sessionId: session.id, shared: true, actor })
    expect(await lodgingOfRossi()).toMatchObject({
      id: lodgingId,
      name: 'Camera 3',
      location: 'melina',
      beds: 4,
      doubleBeds: 1,
      singleBeds: 2,
      sofaBeds: 0,
      accessible: true,
      features: ['kitchen'],
      description: 'Primo piano, le chiavi alla reception',
      photos: [{ id: photo!.id, fileId: photo!.fileId, caption: null }],
    })
    expect(await sees(rossi.user, photo!)).toBe(true)
    // Only a lodging photo: the same id read as another kind of file is not opened this way.
    expect(await isShownLodgingPhoto(db, rossi.user, { id: photo!.fileId, purpose: 'document' })).toBe(false)
    const [shared] = await auditOf('session.lodgings_shared')
    expect(shared).toMatchObject({ entityId: session.id, data: { shared: true } })

    // Not to another family of the session, nor to the staff.
    expect((await familySessions(db, bianchi.family.id))[0]!.lodging).toBeNull()
    expect(await sees(bianchi.user, photo!)).toBe(false)
    const { user: staff } = await makeStaff(db)
    expect(await sees(staff, photo!)).toBe(false)

    // The family that declines gives the lodging back, and its photos with it.
    await answerInvitation(db, {
      participationId: rossi.participation.id,
      answer: 'declined',
      by: 'family',
      familyId: rossi.family.id,
      actor: { userId: rossi.user.id },
    })
    expect(await lodgingOfRossi()).toBeNull()
    expect(await sees(rossi.user, photo!)).toBe(false)

    // The family placed there now sees it, until the layout is hidden again.
    await place(bianchi.participation.id, lodgingId)
    expect(await sees(bianchi.user, photo!)).toBe(true)
    await shareLodgings(db, { sessionId: session.id, shared: false, actor })
    expect((await familySessions(db, bianchi.family.id))[0]!.lodging).toBeNull()
    expect(await sees(bianchi.user, photo!)).toBe(false)
  })

  it('never shows the lodging of a participation the family does not see yet', async () => {
    const { actor, session, lodgingId, add } = await setup('draft')
    const [photo] = await add()
    const verdi = await joinSession(session.id, 'Famiglia Verdi', 'selected')
    await assignLodging(db, { sessionId: session.id, participationId: verdi.participation.id, lodgingId, actor })
    await shareLodgings(db, { sessionId: session.id, shared: true, actor })
    expect(await familySessions(db, verdi.family.id)).toEqual([])
    expect(await sees(verdi.user, photo!)).toBe(false)
  })

  it('shows or hides the layout only while the session is open, once', async () => {
    const { actor, session } = await setup()
    await shareLodgings(db, { sessionId: session.id, shared: true, actor })
    await shareLodgings(db, { sessionId: session.id, shared: true, actor })
    expect(await auditOf('session.lodgings_shared')).toHaveLength(1)

    await db.update(t.campSessions).set({ status: 'completed' }).where(eq(t.campSessions.id, session.id))
    await expect(shareLodgings(db, { sessionId: session.id, shared: false, actor })).rejects.toMatchObject({
      statusCode: 409,
    })
    const [row] = await db
      .select({ sharedAt: t.campSessions.lodgingsSharedAt })
      .from(t.campSessions)
      .where(eq(t.campSessions.id, session.id))
    expect(row!.sharedAt).not.toBeNull()
  })
})
