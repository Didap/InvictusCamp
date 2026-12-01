export interface ScreenContext {
  /** What «Indietro» does: closes the screen, asking first when something is not saved. */
  back: () => void
  /** Called in setup by a form that keeps to itself what it fills in: the screen's `values`, from there. */
  fills: (values: () => unknown) => void
}

/** The IcScreen around a component, if there is one. */
export const useScreen = () => inject<ScreenContext | null>('ic-screen', null)
