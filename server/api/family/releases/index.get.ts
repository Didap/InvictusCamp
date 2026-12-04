import type { SelfSignedReleaseDto } from '#shared/types/families'
import { selfSignedReleases } from '~~/server/domain/releases'

/** The releases of the adults of the family who sign their own without an account, with how they stand. */
export default defineEventHandler(async (event): Promise<SelfSignedReleaseDto[]> => {
  const { family } = await requireFamily(event)
  return selfSignedReleases(useDb(), family.id)
})
