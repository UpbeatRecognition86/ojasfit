import { flushSync } from 'react-dom'

// How one page becomes the next. `kind` is the movement (its timing is in styles/base.css):
//   deeper  a page further in comes from the right        back  the way back
//   rise    the player comes up over the page             drop  and goes down again
// Without a kind (tabs), or on a phone that cannot do it, the page changes at once.
// `draw` sets the React state of the new page. Taps do nothing while pages move, so a double tap on a
// card cannot press something on the page that is just coming in.
let waiting = null // a new page that is not drawn yet: the phone is still taking a picture of the old one
let last = null

export function move(kind, draw) {
  waiting?.() // pages are always drawn in the order they were asked for
  if (!kind || !document.startViewTransition || document.visibilityState !== 'visible') { draw(); return }
  const root = document.documentElement
  const now = (waiting = () => { if (waiting === now) { waiting = null; flushSync(draw) } })
  root.dataset.move = kind
  const t = (last = document.startViewTransition(now))
  t.ready.catch(() => {}) // cut short by the next movement
  t.finished.catch(() => {}).then(() => { if (last === t) { last = null; delete root.dataset.move } })
}

// A page is on its way: what closes with the old one needs no exit of its own.
export const moving = () => !!last
