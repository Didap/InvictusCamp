// The certificates and the diagnoses people upload, and the files answering the questions of the cards of the members:
// health data in a file (docs/spec.md 5). What the administration opens of them is audited, as the reserved sections
// are (server/api/files/[id].get.ts); withdrawing the consent deletes those of a family (families.ts).
import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { HEALTH_DOCUMENT_CATEGORIES } from '../../shared/schemas/families'
import { personalDocuments, users } from '../db/schema'
import type { DbOrTx } from './db'

/**
 * The personal documents with health data: a certificate or a diagnosis, or the file answering a question of a card
 * (a file question of a family's account: those of staff and v-team are not health data).
 */
export const healthDocument = or(
  inArray(personalDocuments.category, HEALTH_DOCUMENT_CATEGORIES),
  and(
    isNotNull(personalDocuments.formQuestion),
    sql`exists (select 1 from ${users} where ${users.id} = ${personalDocuments.userId} and ${users.role} = 'family')`,
  ),
)

/** The health document a file is, with the account it belongs to; null for any other file. */
export async function healthDocumentOfFile(db: DbOrTx, fileId: string) {
  const [row] = await db
    .select({
      id: personalDocuments.id,
      category: personalDocuments.category,
      ownerUserId: personalDocuments.userId,
    })
    .from(personalDocuments)
    .where(and(eq(personalDocuments.fileId, fileId), healthDocument))
    .limit(1)
  return row ?? null
}
