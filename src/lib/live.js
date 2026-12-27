import { APP } from '../config.js'
import { EX } from '../data/exercises.js'

// The workout in progress, kept on this phone only, so that Back, a refresh or a closed app never
// loses it: { v, profileId, date, route, session (as built at the start), pos, savedAt }.
const KEY = APP.storageKey + '_live'

export function saveLive(live) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...live, savedAt: Date.now() })) } catch { /* storage full or blocked */ }
}
export function clearLive() {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
}
// The workout this person can go back to today, or null. One from another day is dropped.
export function readLive(profileId, today) {
  try {
    const x = JSON.parse(localStorage.getItem(KEY))
    if (!x) return null
    if (x.v !== 1 || x.date !== today || !x.session?.steps?.every((s) => EX[s.ex]) || !x.session.steps[x.pos?.i]) { clearLive(); return null }
    return x.profileId === profileId ? x : null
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
