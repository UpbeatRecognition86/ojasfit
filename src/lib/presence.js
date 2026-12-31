// Is anybody there? The guided count goes on without a touch, so that a phone on the floor works, but
// an empty room must not get the credit. Pure, checked by scripts/check-timeline.mjs.
//
// Signs of life: any touch, and coming back to the app after less than AWAY.
// `unsure`: the steps that ended by themselves since the last one. Nothing else happens until
//   alone  ALONE of counted work (rep sets only, not rests or timed moves) without a sign of life:
//          asked when that set ends; the rest runs on, but the next set waits for the answer;
//   away   more than AWAY of counted work with the app off the screen: asked at once, the set stops;
//   wait   a set that ends with a tap has waited WAIT for it: asked at once, so that the clock stops;
//   end    the workout is over and there was no sign of life for LONG, or for ALONE of counted work. This is
//          no page of its own: whoever followed the count with the phone on the floor did it right. The
//          finish asks in one line, and rating the workout is an answer too (see Finish.jsx).
// In the middle of a workout the unsure steps are not credited until the answer is "yes".
export const ALONE = 12 * 60000
export const AWAY = 90000
export const LONG = 10 * 60000
export const WAIT = 4 * 60000

export const nobody = () => ({ alone: 0, away: 0, waited: 0, since: 0, unsure: [] })
export const alive = (p) => Object.assign(p, nobody())
// Time goes by. `hidden`: the app was off the screen during it. `waiting`: in a set that ends with a tap.
export function goesBy(p, dt, { counting, hidden, waiting }) {
  p.since += dt
  if (counting) p.alone += dt
  if (counting && hidden) p.away += dt
  if (waiting) p.waited += dt
}
// A step ended by itself.
export const endedAlone = (p, i, key) => { if (!p.unsure.some((x) => x.key === key)) p.unsure.push({ i, key }) }
// Why to ask now, or null. at: 'now' | 'set' (one has just ended) | 'end'
export function whyAsk(p, at) {
  if (at === 'end') return p.unsure.length && (p.alone >= ALONE || p.since >= LONG || p.away > AWAY) ? 'end' : null
  if (p.away > AWAY) return 'away'
  if (at === 'now' && p.waited >= WAIT) return 'wait'
  return at === 'set' && p.alone >= ALONE ? 'alone' : null
}
