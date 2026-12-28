// Moves and body parts on hold: what hurt or was too hard is left out until a date.
//
// profile.holds = { ex: { move: record }, part: { body part: record } } is the memory. A record is
// { on: [[set at, until, 1 when it hurt], ...], off: brought back at }, times in milliseconds. It is
// built so that copies from several phones combine in any order: a hold counts unless it was brought
// back after it was set. Everything else reads the three maps made from it:
//   swaps { move: until }   avoids { part: until }   frozen { ladder: until, when a move on it hurt }
import { TREE_OF } from '../data/exercises.js'

const KINDS = ['ex', 'part']
const DAY = 864e5
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d)

// Only what still matters: not brought back since, and not covered by a later hold that lasts as long.
function record({ on = [], off = 0 }) {
  const kept = []
  for (const h of on.filter((x) => x[0] > off).sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : (b[2] || 0) - (a[2] || 0)))) {
    if (!kept.some((k) => k[1] >= h[1] && (k[2] || 0) >= (h[2] || 0))) kept.push(h)
  }
  return { ...(kept.length && { on: kept.reverse() }), ...(off && { off }) }
}
const lasting = (map) => Object.fromEntries(Object.entries(map).map(([k, r]) => [k, (r.on || []).map((h) => h[1]).sort().pop()]).filter(([, until]) => until))

function show(p, holds) {
  p.holds = holds
  p.swaps = lasting(holds.ex)
  p.avoids = lasting(holds.part)
  p.frozen = {}
  for (const [ex, r] of Object.entries(holds.ex)) for (const [, until, hurt] of r.on || []) { const tr = TREE_OF[ex]; if (hurt && tr && !(p.frozen[tr] >= until)) p.frozen[tr] = until }
}

// The memory of a profile, also of one saved before it was kept: those holds count as set four weeks
// before they end, so every phone gives them the same time.
function holdsOf(p) {
  const out = {}
  for (const kind of KINDS) {
    out[kind] = {}
    for (const [k, r] of Object.entries(p.holds?.[kind] || {})) {
      out[kind][k] = record({ off: Number(r?.off) || 0, on: (Array.isArray(r?.on) ? r.on : []).filter((h) => Array.isArray(h) && h[0] > 0 && isDate(h[1])) })
    }
    for (const [k, until] of Object.entries(p[kind === 'ex' ? 'swaps' : 'avoids'] || {})) {
      const r = out[kind][k] || {}
      if (!isDate(until) || r.on?.some((h) => h[1] >= until)) continue
      const hurt = kind === 'ex' && p.frozen?.[TREE_OF[k]] >= until
      out[kind][k] = record({ ...r, on: [...(r.on || []), [Date.parse(until) - 28 * DAY, until, ...(hurt ? [1] : [])]] })
    }
  }
  return out
}
export const loadHolds = (p) => show(p, holdsOf(p))

export function setHold(p, kind, key, until, hurt, now) {
  const holds = holdsOf(p)
  const r = holds[kind][key] || {}
  // Later than the last "bring back", even when another phone's clock ran ahead.
  holds[kind][key] = record({ ...r, on: [...(r.on || []), [Math.max(now, (r.off || 0) + 1), until, ...(hurt ? [1] : [])]] })
  show(p, holds)
}
export function dropHold(p, kind, key, now) {
  const holds = holdsOf(p)
  holds[kind][key] = record({ off: Math.max(now, ...(holds[kind][key]?.on || []).map((h) => h[0])) })
  show(p, holds)
}

// Combines two phones' memories into `out`. Returns the holds that `lead` (whose coaching is kept)
// had not heard of: [{ kind, key, at, hurt }].
export function joinHolds(out, a, b, lead) {
  const x = holdsOf(a), y = holdsOf(b), known = lead === a ? x : y
  const holds = {}
  const news = []
  for (const kind of KINDS) {
    holds[kind] = {}
    for (const k of new Set([...Object.keys(x[kind]), ...Object.keys(y[kind])])) {
      const p = x[kind][k] || {}, q = y[kind][k] || {}
      const r = (holds[kind][k] = record({ on: [...(p.on || []), ...(q.on || [])], off: Math.max(p.off || 0, q.off || 0) }))
      for (const h of r.on || []) if (!known[kind][k]?.on?.some((g) => g[0] === h[0] && g[1] === h[1])) news.push({ kind, key: k, at: h[0], until: h[1], hurt: !!h[2] })
    }
  }
  show(out, holds)
  return news
}
