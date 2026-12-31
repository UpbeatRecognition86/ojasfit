import { useEffect, useRef } from 'react'

// Screens, the workout player and open sheets each hold one browser history entry, so the phone's
// Back button closes the thing on top instead of leaving the screen underneath it.
//
// Every entry's state is the screen it belongs to plus `depth`, its distance from the first one.
const layers = [] // open sheets and the player, last on top
const places = [] // how far down each screen under this one was scrolled, by depth
const queue = []
let waiting = null // a jump back that this code asked for and that has not landed yet
let depth = 0
let screen = () => {}
let started = false

// history.back() lands later, so anything asked for in the meantime waits for it.
const run = (job) => { queue.push(job); flush() }
const flush = () => { while (queue.length && !waiting) queue.shift()() }
const jump = (n) => {
  if (n <= 0) return
  const mine = (waiting = {})
  history.go(-n)
  setTimeout(() => { if (waiting === mine) { waiting = null; flush() } }, 1000) // never get stuck on a lost event
}
const step = (n) => run(() => jump(n))
const push = (state) => run(() => history.pushState({ ...(state || history.state), depth: ++depth }, ''))

// The phone may already have moved the page itself: the swipe from the edge on an iPhone, the back
// gesture on some Androids. Moving it again would show the same thing twice. Browsers say so on the
// event; for the ones that do not, a finger that came down at the edge is taken for such a swipe.
const EDGE = 32
let edge = false
const onTouch = (e) => { const x = e.touches[0]?.clientX; edge = x < EDGE || x > window.innerWidth - EDGE }
const says = typeof PopStateEvent !== 'undefined' && 'hasUAVisualTransition' in PopStateEvent.prototype
let asked = false // by a back button of the app itself
const byPhone = (e) => !!e.hasUAVisualTransition || (!asked && (edge || !says))
export const goBack = () => { asked = true; history.back() }

const same = (a, b) => JSON.stringify({ ...a, depth: 0 }) === JSON.stringify({ ...b, depth: 0 })
let shown = null // the screen on show, as it was asked for

function onPop(e) {
  const from = depth
  depth = e.state?.depth || 0
  if (waiting) { waiting = null; flush(); return }
  const still = byPhone(e)
  asked = false
  const layer = layers.pop()
  if (!layer) {
    const to = e.state || { name: 'home' }
    if (same(to, shown)) return // an entry that a closed sheet left behind
    shown = to
    if (depth < from) screen(to, still ? null : 'back', places[depth])
    else screen(to, still ? null : 'deeper')
    return
  }
  layer.back()
  if (layer.stay) { layers.push(layer); push() } else layer.open = false
}

// Called once by the app: `show(screen, movement, place)` puts a screen on, `place` being how far down it
// was scrolled when it was left. A page refresh starts again at the first entry.
export function startHistory(show) {
  screen = show
  if (!started) {
    started = true
    shown = { name: 'home' }
    history.scrollRestoration = 'manual'
    window.addEventListener('popstate', onPop)
    window.addEventListener('touchstart', onTouch, { passive: true, capture: true })
    const before = history.state?.depth || 0
    step(before)
    run(() => history.replaceState({ name: 'home', depth: 0 }, ''))
  }
  return () => { screen = () => {} }
}

// Changing screen drops whatever is open on top of the current one.
function release() {
  step(layers.length)
  layers.splice(0).forEach((l) => { l.open = false })
}
export const pushScreen = (r) => { const y = window.scrollY; release(); run(() => { places[depth] = y }); push(r); shown = r }
export const swapScreen = (r) => { release(); run(() => history.replaceState({ ...r, depth }, '')); shown = r }
// Back to the first entry, showing `r` there.
export const resetScreen = (r) => { release(); run(() => jump(depth)); run(() => history.replaceState({ ...r, depth: 0 }, '')); shown = r }

// While mounted, Back calls `back` instead of leaving the screen. With `stay` the layer remains
// open afterwards (the player asks first); without it, `back` is expected to close it.
export function useBackLayer(back, stay = false) {
  const latest = useRef(back)
  latest.current = back
  useEffect(() => {
    const layer = { back: () => latest.current?.(), stay, open: true }
    layers.push(layer)
    push()
    return () => {
      if (!layer.open) return
      layer.open = false
      layers.splice(layers.indexOf(layer), 1)
      step(1)
    }
  }, [stay])
}
