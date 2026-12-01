interface Screen {
  /** What «Indietro» does: closes the screen, or asks first. */
  back: () => void
  /** Whether `back` would ask now. */
  asks: () => boolean
}
type HistoryState = { position?: number; screens?: number } | null

// Listened to from here, as soon as the app loads: a window calls its listeners in the order they came, and the
// router's comes with the router.
let onPopstate = (_event: PopStateEvent) => {}
window.addEventListener('popstate', event => onPopstate(event))

/**
 * $screens: the screens open over the page (IcScreen), the top one last. The back button of the browser or the phone
 * closes the top one instead of leaving the page, also when the page is the first of its tab: each screen has an
 * entry of its own in the history, at the page's address, with how many are open there (`screens`). The router never
 * sees those entries: moving among them stops here, and they are gone before it moves.
 */
export default defineNuxtPlugin(async () => {
  const router = useRouter()
  const pages = router.options.history
  const { history } = window
  const screens = new Set<Screen>()
  /** The confirmations (useConfirm): the back button says no to one open over a screen. */
  const { overlays, close } = useOverlay()

  /** The entry of the page shown, as the router numbers them. */
  let page = pages.state.position
  /** The router is about to move: the entries of the screens go. */
  let routing = false
  /** A move of ours through the history, until the browser arrives: one that stays where it is must not hold the router. */
  const moving = refAutoReset(false, 1000)

  const depthOf = (state: HistoryState) => state?.screens ?? 0
  /** The entry is the page's or one of its screens', and the router is not on its way to another. */
  const isHere = (state: HistoryState) => state?.position === page && pages.state.position === page

  function go(delta: number) {
    moving.value = true
    history.go(delta)
  }
  async function settled() {
    while (moving.value) await until(moving).toBe(false)
  }

  /** Brings the history to the screens open now, an entry each. */
  function sync() {
    if (moving.value || !isHere(history.state)) return
    const depth = depthOf(history.state)
    const wanted = routing ? 0 : screens.size
    if (depth > wanted) go(wanted - depth)
    for (let i = depth; i < wanted; i++) history.pushState({ ...history.state, screens: i + 1 }, '')
  }

  function closeTop(depth: number) {
    const dialog = overlays.findLast(overlay => overlay.isOpen)
    const top = [...screens].at(-1)!
    // Still open until the answer: its entry comes back.
    if (dialog || top.asks()) go(screens.size - depth)
    if (dialog) close(dialog.id, false)
    else top.back()
  }

  onPopstate = event => {
    const ours = moving.value
    moving.value = false
    const depth = depthOf(event.state)
    const here = isHere(event.state)
    if (here || depth) event.stopImmediatePropagation()
    if (here && !ours && depth < screens.size) closeTop(depth)
    else if (here) sync()
    // The entry of a screen closed long ago: its page is underneath.
    else if (depth) go(-depth)
  }

  // After the router's: a page left and come back to («Resta qui») gets the entries of its screens again.
  window.addEventListener('popstate', sync)

  router.beforeResolve(async () => {
    routing = true
    sync()
    await settled()
  })
  router.afterEach((to, from, failure) => {
    if (!failure) {
      page = pages.state.position
      // They go with their page.
      if (to.path !== from.path) screens.clear()
    }
    routing = false
    sync()
  })
  router.onError(() => {
    routing = false
    sync()
  })

  // Reloaded with a screen open: back to the page's entry, where the router starts again.
  if (depthOf(history.state)) {
    sync()
    await settled()
    pages.replace(pages.location)
  }

  /** A screen opened; the function returned says it closed. */
  function open(screen: Screen) {
    screens.add(screen)
    sync()
    return () => {
      screens.delete(screen)
      sync()
    }
  }
  return { provide: { screens: { open } } }
})
