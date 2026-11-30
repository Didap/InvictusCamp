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
  const screens: Screen[] = []
  /** The confirmations open over them: the back button says no to those first. */
  const dialogs: (() => void)[] = []

  /** The entry of the page shown, as the router numbers them. */
  let page = pages.state.position
  /** The router is about to move: the entries of the screens go. */
  let routing = false
  /** A move of ours through the history, until the browser has arrived. */
  let move: { arrived: Promise<void>; end: () => void } | undefined

  const depthOf = (state: HistoryState) => state?.screens ?? 0
  /** The entry is the page's or one of its screens', and the router is not on its way to another. */
  const isHere = (state: HistoryState) => state?.position === page && pages.state.position === page

  function go(delta: number) {
    let end = () => {}
    const arrived = new Promise<void>(resolve => (end = resolve))
    const started = { arrived, end }
    move = started
    history.go(delta)
    // A browser that does not move must not hold the router.
    setTimeout(() => move === started && arrive(), 1000)
  }
  function arrive() {
    move?.end()
    move = undefined
  }

  async function settled() {
    while (move) await move.arrived
  }

  /** Brings the history to the screens open now, an entry each. */
  function sync() {
    if (move || !isHere(history.state)) return
    const depth = depthOf(history.state)
    const wanted = routing ? 0 : screens.length
    if (depth > wanted) go(wanted - depth)
    for (let i = depth; i < wanted; i++) history.pushState({ ...history.state, screens: i + 1 }, '')
  }

  function closeTop(depth: number) {
    const dialog = dialogs.at(-1)
    const top = screens.at(-1)!
    if (dialog || top.asks()) {
      // Still open until the answer: its entry comes back.
      go(screens.length - depth)
      if (dialog) dialog()
      else top.back()
    } else {
      screens.pop()
      top.back()
      sync()
    }
  }

  onPopstate = event => {
    const ours = Boolean(move)
    arrive()
    const depth = depthOf(event.state)
    const here = isHere(event.state)
    if (here || depth) event.stopImmediatePropagation()
    if (here && !ours && depth < screens.length) closeTop(depth)
    else if (here) sync()
    // The entry of a screen closed long ago: its page is underneath.
    else if (depth) go(-depth)
  }

  router.beforeResolve(async (to, from) => {
    // They go with their page.
    if (to.path !== from.path) screens.length = 0
    routing = true
    sync()
    await settled()
  })
  router.afterEach((_to, _from, failure) => {
    if (!failure) page = pages.state.position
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

  function add<T>(list: T[], item: T) {
    list.push(item)
    sync()
    return () => {
      if (list.includes(item)) list.splice(list.indexOf(item), 1)
      sync()
    }
  }
  return {
    provide: {
      screens: {
        /** A screen opened; the function returned says it closed. */
        open: (screen: Screen) => add(screens, screen),
        /** The same for a confirmation over it, which `dismiss` answers with a no. */
        openDialog: (dismiss: () => void) => add(dialogs, dismiss),
      },
    },
  }
})
