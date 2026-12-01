// The certificates and the diagnoses people upload: health data in a file (docs/spec.md 5). What the administration
// opens of them is audited, as the reserved sections are (server/api/files/[id].get.ts).
import { and, eq, inArray } from 'drizzle-orm'
import { HEALTH_DOCUMENT_CATEGORIES } from '../../shared/schemas/families'
import { personalDocuments } from '../db/schema'
import type { DbOrTx } from './db'

/** The certificate or the diagnosis a file is, with the account it belongs to; null for any other file. */
export async function healthDocumentOfFile(db: DbOrTx, fileId: string) {
  const [row] = await db
    .select({
      id: personalDocuments.id,
      category: personalDocuments.category,
      ownerUserId: personalDocuments.userId,
    })
    .from(personalDocuments)
    .where(and(eq(personalDocuments.fileId, fileId), inArray(personalDocuments.category, HEALTH_DOCUMENT_CATEGORIES)))
    .limit(1)
  return row ?? null
}
