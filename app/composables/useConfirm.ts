import IcConfirmModal from '~/components/ic/ConfirmModal.vue'

export interface ConfirmOptions {
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  /** Red confirm button: the action removes or cancels something. */
  danger?: boolean
}

/** Asks for confirmation in a modal; resolves true when the user confirms. Call it in setup. */
export function useConfirm() {
  const overlay = useOverlay()
  return async (options: ConfirmOptions): Promise<boolean> => {
    // Made when it asks and gone after: every screen of a page can ask, and most never do.
    const modal = overlay.create(IcConfirmModal, { destroyOnClose: true })
    return Boolean(await modal.open(options).result)
  }
}
