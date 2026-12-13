import type { H3Event } from 'h3'
import { signedReleasesQuerySchema } from '#shared/schemas/releases'
import type { DbOrTx } from '../domain/db'
import { guestAgeNotice } from '../domain/families'
import { familyReleases, type SignedReleases } from '../domain/releases'

/**
 * After the cards or the data of a family change (family or administration): the age notice, unless it already
 * left, and the releases (server/domain/releases.ts). Returns the emails to deliver after the commit.
 */
export async function familyChanged(
  tx: DbOrTx,
  family: { id: string; ageNoticeAt: Date | null },
  actor: { userId: string; ip: string | null },
  signed: SignedReleases = 'redo',
) {
  const ctx = await emailContext(tx)
  return [
    ...(family.ageNoticeAt ? [] : await guestAgeNotice(tx, { familyId: family.id, ctx })),
    ...(await familyReleases(tx, { familyId: family.id, ctx, uploadsDir: uploadsDir(), actor, signed })),
  ]
}

/**
 * The family's answer about its releases already signed, from the query (`?firmate=mantieni|rifai`): asked when not
 * given (server/domain/releases.ts).
 */
export function signedReleasesChoice(event: H3Event): SignedReleases {
  const { firmate } = parseQuery(event, signedReleasesQuerySchema)
  return firmate === 'mantieni' ? 'keep' : firmate === 'rifai' ? 'redo' : 'ask'
}
