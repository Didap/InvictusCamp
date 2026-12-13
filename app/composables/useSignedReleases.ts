import type { z } from 'zod'
import { SIGNED_RELEASES_REASON, type signedReleasesQuerySchema } from '#shared/schemas/releases'
import FamiliesSignedReleasesModal from '~/components/families/SignedReleasesModal.vue'

/** The family's answer about its releases already signed, sent as `?firmate=` (server/utils/family-changes.ts). */
export type SignedReleasesChoice = NonNullable<z.infer<typeof signedReleasesQuerySchema>['firmate']>

/**
 * Saves a change of the family's data; when it would redo releases already signed, the server refuses it and the
 * family chooses whether to keep the signatures or sign again, then it is saved again with the choice. Resolves with
 * what the save returns, or undefined when the family cancels. Call it in setup.
 */
export function useSignedReleases() {
  const overlay = useOverlay()
  return async <T>(save: (query: { firmate?: SignedReleasesChoice }) => Promise<T>): Promise<T | undefined> => {
    try {
      return await save({})
    } catch (error) {
      const data = apiErrorData(error)
      if (data?.reason !== SIGNED_RELEASES_REASON) throw error
      const modal = overlay.create(FamiliesSignedReleasesModal, { destroyOnClose: true })
      const firmate = await modal.open({ titles: data.titles ?? [] }).result
      return firmate ? save({ firmate }) : undefined
    }
  }
}
