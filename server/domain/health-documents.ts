// The certificates and the diagnoses people upload, and the files answering the questions of the cards of the members:
// health data in a file (docs/spec.md 5). What the administration opens of them is audited, as the reserved sections
// are (server/api/files/[id].get.ts).
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm'
import { HEALTH_DOCUMENT_CATEGORIES } from '../../shared/schemas/families'
import { personalDocuments, users } from '../db/schema'
import type { DbOrTx } from './db'

/**
 * The health document a file is (a certificate, a diagnosis, the answer of a card: of a family's account), with the
 * account it belongs to; null for any other file.
 */
export async function healthDocumentOfFile(db: DbOrTx, fileId: string) {
  const [row] = await db
    .select({
      id: personalDocuments.id,
      category: personalDocuments.category,
      ownerUserId: personalDocuments.userId,
    })
    .from(personalDocuments)
    .innerJoin(users, eq(users.id, personalDocuments.userId))
    .where(
      and(
        eq(personalDocuments.fileId, fileId),
        or(
          inArray(personalDocuments.category, HEALTH_DOCUMENT_CATEGORIES),
          and(isNotNull(personalDocuments.formQuestion), eq(users.role, 'family')),
        ),
      ),
    )
    .limit(1)
  return row ?? null
}
