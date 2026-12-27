import { useEffect, useRef } from 'react'

// Screens, the workout player and open sheets each hold one browser history entry, so the phone's
// Back button closes the thing on top instead of leaving the screen underneath it.
//
// Every entry's state is the screen it belongs to plus `depth`, its distance from the first one.
const layers = [] // open sheets and the player, last on top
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

function onPop(e) {
  depth = e.state?.depth || 0
  if (waiting) { waiting = null; flush(); return }
  const layer = layers.pop()
  if (!layer) { screen(e.state || { name: 'home' }); return }
  layer.back()
  if (layer.stay) { layers.push(layer); push() } else layer.open = false
}

// Called once by the app. A page refresh starts again at the first entry.
export function startHistory(show) {
  screen = show
  if (!started) {
    started = true
    window.addEventListener('popstate', onPop)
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
export const pushScreen = (r) => { release(); push(r) }
export const swapScreen = (r) => { release(); run(() => history.replaceState({ ...r, depth }, '')) }
// Back to the first entry, showing `r` there.
export const resetScreen = (r) => { release(); run(() => jump(depth)); run(() => history.replaceState({ ...r, depth: 0 }, '')) }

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
