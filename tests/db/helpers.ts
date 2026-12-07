// Database tests call domain functions (server/domain/*) directly against the test database. Every
// test starts from empty tables. Factories create the smallest valid rows; pass values to override.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach } from 'vitest'
import * as t from '../../server/db/schema'
import { SYSTEM } from '../../server/domain/admin-areas'
import { createDb, type Db, type Tx } from '../../server/domain/db'
import { truncateAll } from '../../server/domain/seed'
import type { AdminArea, StaffStatus } from '../../shared/utils/constants'
import { TEST_URL } from './url'

export { t }

/** Who writes with the general area: a draft of anyone is theirs to change or delete (server/domain/admin-areas.ts). */
export const AS_GENERAL = { userId: '00000000-0000-4000-8000-000000000000', areas: SYSTEM }

/** The answers on emergency contacts the family data requires (02/12/2026). */
export const EMERGENCY_ANSWERS = { emergencyName1: 'Paola Prova', emergencyPhone1: '333 1112223' }

/** What a card needs for the release: birthplace and codice fiscale of everyone. */
export const RELEASE_DATA = { birthPlace: 'Taranto', fiscalCode: 'RSSMRA85T10A562S', underGuardianship: false }
/** The columns that make a card the holder's, with what the release needs. */
export const holderCardOf = (user: { id: string }) => ({ userId: user.id, ...RELEASE_DATA })
/** Of an adult other than the holder, who signs their own: email and phone too. */
export const ADULT_RELEASE_DATA = { ...RELEASE_DATA, email: 'adulto@example.com', phone: '333 4445556' }

/** The test database, emptied before every test of the file. */
export function useTestDb(): Db {
  const { db, client } = createDb(TEST_URL, { max: 2 })
  beforeEach(async () => {
    await truncateAll(db)
  })
  afterAll(async () => {
    await client.end()
  })
  return db
}

export async function makeUser(db: Db, values: Partial<typeof t.users.$inferInsert> = {}) {
  const [user] = await db
    .insert(t.users)
    .values({
      email: `${randomUUID()}@test.local`,
      role: 'family',
      status: 'active',
      firstName: 'Prova',
      lastName: 'Utente',
      emailVerifiedAt: new Date(),
      // An admin works in the general area unless the test says otherwise (docs/spec.md 3.18).
      adminAreas: values.role === 'admin' ? ['general'] : [],
      ...values,
    })
    .returning()
  return user!
}

export async function makeAdmin(db: Db, adminAreas: AdminArea[] = ['general']) {
  return makeUser(db, { role: 'admin', firstName: 'Giulia', lastName: 'Conte', adminAreas })
}

export async function makeFamily(db: Db, values: Partial<typeof t.families.$inferInsert> = {}) {
  const user = await makeUser(db, { role: 'family' })
  const [family] = await db
    .insert(t.families)
    .values({ userId: user.id, name: 'Famiglia di prova', ...values })
    .returning()
  return { user, family: family! }
}

export async function makeStaff(
  db: Db,
  status: StaffStatus = 'approved',
  values: Partial<typeof t.staffProfiles.$inferInsert> = {},
) {
  const user = await makeUser(db, { role: 'staff' })
  const [profile] = await db
    .insert(t.staffProfiles)
    .values({ userId: user.id, status, ...values })
    .returning()
  return { user, profile: profile! }
}

export async function makeSession(db: Db, values: Partial<typeof t.campSessions.$inferInsert> = {}) {
  const [session] = await db
    .insert(t.campSessions)
    .values({
      title: 'Sessione di prova',
      location: 'Invictus Camp',
      startDate: '2027-06-21',
      endDate: '2027-06-27',
      familySlots: 3,
      staffNeeded: 2,
      ...values,
    })
    .returning()
  return session!
}

/** A file record (no bytes on disk). */
export async function makeFile(db: Db, values: Partial<typeof t.files.$inferInsert> = {}) {
  const [file] = await db
    .insert(t.files)
    .values({
      storageKey: `test/${randomUUID()}.pdf`,
      originalName: 'documento.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1024,
      sha256: '0'.repeat(64),
      purpose: 'document',
      ...values,
    })
    .returning()
  return file!
}

/** A document row with a fake file record. */
export async function makeDocument(db: Db, values: Partial<typeof t.documents.$inferInsert> = {}) {
  const file = await makeFile(db)
  const [document] = await db
    .insert(t.documents)
    .values({ title: 'Documento di prova', category: 'contract', fileId: file.id, area: 'general', ...values })
    .returning()
  return document!
}

/**
 * Two requests at once: `second` starts when `first` has done its work in a transaction, which commits a moment later.
 * The pool of the tests has two connections, so `second` really waits for the locks `first` holds.
 */
export async function overlapping(db: Db, first: (tx: Tx) => Promise<unknown>, second: () => Promise<unknown>) {
  let worked!: () => void
  let commit!: () => void
  const done = new Promise<void>(resolve => (worked = resolve))
  const held = new Promise<void>(resolve => (commit = resolve))
  const one = db.transaction(async tx => {
    await first(tx)
    worked()
    await held
  })
  await Promise.race([done, one])
  const two = second()
  await new Promise(resolve => setTimeout(resolve, 80))
  commit()
  await Promise.all([one, two])
}
