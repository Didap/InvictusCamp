// The files that hold health data: the certificates and the diagnoses of families, staff and v-team, whose openings by
// the administration are audited.
import { describe, expect, it } from 'vitest'
import { healthDocumentOfFile } from '../../server/domain/health-documents'
import { PERSONAL_DOCUMENT_CATEGORIES, type PersonalDocumentCategory } from '../../shared/utils/constants'
import { makeDocument, makeFamily, makeStaff, t, useTestDb } from './helpers'

const db = useTestDb()

async function upload(userId: string, category: PersonalDocumentCategory) {
  const [file] = await db
    .insert(t.files)
    .values({
      storageKey: `2026/11/${crypto.randomUUID()}.pdf`,
      originalName: `${category}.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: 1,
      sha256: 'x',
      purpose: 'personal_document',
      ownerUserId: userId,
    })
    .returning()
  const [document] = await db
    .insert(t.personalDocuments)
    .values({ userId, category, title: category, fileId: file!.id })
    .returning()
  return { fileId: file!.id, id: document!.id }
}

describe('health documents', () => {
  it('are the certificates and the diagnoses, with whom they belong to, and no other file', async () => {
    const { user } = await makeFamily(db)
    const found: PersonalDocumentCategory[] = []
    for (const category of PERSONAL_DOCUMENT_CATEGORIES) {
      const { fileId, id } = await upload(user.id, category)
      const document = await healthDocumentOfFile(db, fileId)
      if (!document) continue
      found.push(category)
      expect(document).toEqual({ id, category, ownerUserId: user.id })
    }
    expect(found).toEqual(['medical_certificate', 'diagnosis'])

    const resource = await makeDocument(db)
    expect(await healthDocumentOfFile(db, resource.fileId!)).toBeNull()
  })

  it('are the staff’s too', async () => {
    const { user } = await makeStaff(db)
    const { fileId, id } = await upload(user.id, 'medical_certificate')
    expect(await healthDocumentOfFile(db, fileId)).toEqual({
      id,
      category: 'medical_certificate',
      ownerUserId: user.id,
    })
  })
})
