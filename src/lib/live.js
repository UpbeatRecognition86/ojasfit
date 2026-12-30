import { APP } from '../config.js'
import { EX } from '../data/exercises.js'
import { applyHolds } from './plan.js'

// The workout in progress, kept on this phone only, so that Back, a refresh or a closed app never
// loses it: { v, profileId, date, route, session (as built at the start), pos, savedAt }. Each
// profile has its own, so a second person training on this phone does not remove the first one's.
const KEY = APP.storageKey + '_live_'

export function saveLive(live) {
  try { localStorage.setItem(KEY + live.profileId, JSON.stringify({ ...live, held: undefined, savedAt: Date.now() })) } catch { /* storage full or blocked */ }
}
export function clearLive(profileId) {
  try { localStorage.removeItem(KEY + profileId) } catch { /* ignore */ }
}
// Drops the unfinished workouts of people who are no longer on this phone.
export function keepLive(profileIds) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(KEY) && !profileIds.includes(k.slice(KEY.length))) localStorage.removeItem(k)
  } catch { /* storage blocked */ }
}

const pad = (n) => String(n).padStart(2, '0')
const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const LATE = 21 // left in the evening after this hour: it also waits all of the next day
// The last day a workout left at this moment can be carried on.
export function lastDay(leftAt) {
  const d = new Date(leftAt)
  if (d.getHours() >= LATE) d.setDate(d.getDate() + 1)
  return dayStr(d)
}

// The workout this person can go back to, or null. Moves that went on hold since are already
// replaced; `held` says which.
export function readLive(profile, today) {
  try {
    const x = JSON.parse(localStorage.getItem(KEY + profile.id))
    if (!x) return null
    if (x.v !== 1 || lastDay(x.savedAt) < today || !x.session?.steps?.every((s) => EX[s.ex]) || !x.session.steps[x.pos?.i]) { clearLive(profile.id); return null }
    const { session, changes } = applyHolds(x.session, x.pos.i, profile)
    const i = session.steps.findIndex((s, n) => n >= x.pos.i && !s.off)
    return i < 0 ? null : { ...x, session, pos: { ...x.pos, i }, held: changes }
  } catch { return null }
}
// Ready to carry on. A Peak's clock kept running for a short interruption; after a long one it is not
// a time worth recording.
const AWAY = 10 * 60000
export function reopen(live) {
  const pos = { ...live.pos }
  const gone = Math.max(0, Date.now() - live.savedAt)
  if (pos.inPeak) { if (gone <= AWAY) { pos.core += gone; pos.all += gone } else pos.away = true }
  return { ...live, pos }
}
