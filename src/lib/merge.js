// Combining two copies of someone's progress (two phones, two tabs, phone and cloud) without
// losing a workout. Pure functions, checked by scripts/check-merge.mjs.
//
// Kept from both sides: workouts (by id), weights (by date), best times, finished journeys.
// Moves and body parts on hold are combined one by one (holds.js): pain is never forgotten.
// The learned counting pace follows the phone that trained last, rated or not (tempo).
// A rating and what it changed belong together: when both phones rated the same workout, the later answer
// is kept whole (ratedAt), but one that names pain always wins, with the coaching that came with it.
// Taken whole from one side, the one changed last: a profile's settings, its coaching state,
// the app settings. Each has its own time stamp, so a renamed profile does not undo coaching.
// Stamps, all in milliseconds:
//   profile.updatedAt  settings of the profile changed      state.updatedAt  app settings changed
//   profile.coachAt    coaching state changed               state.viewAt     language or open profile changed
//   profile.born       profile added (or restored)          state.gone       { profile id: when removed }
//                                                           state.erasedAt   "Erase everything"
// Progress saved by versions without stamps counts as changed at its last workout.

import { dropStruck } from './result.js'
import { joinHolds } from './holds.js'
import { takeBack } from './plan.js'

// ---------- comparing ----------
const sorted = (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v)
const text = (v) => JSON.stringify(v, sorted) ?? ''
export const equal = (a, b) => text(a) === text(b)
const omit = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)))
const only = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]))

// Returns [older, newer]. Equal stamps are settled by content, so both phones choose the same side.
const rank = (a, b, at, of) => {
  const d = at(a) - at(b) || (text(of(a)) < text(of(b)) ? -1 : 1)
  return d < 0 ? [a, b] : [b, a]
}

// ---------- what belongs together ----------
const PROFILE_SETTINGS = ['name', 'goal', 'level', 'limits', 'quiet', 'kg', 'cm', 'days', 'length', 'journeyId', 'adapt']
const PROFILE_JOINED = ['id', 'history', 'weights', 'pbs', 'points', 'progress', 'completed', 'updatedAt', 'coachAt', 'born', 'struck', 'holds', 'swaps', 'avoids', 'frozen', 'tempo']
const VIEW = ['lang', 'activeId']
const STATE_JOINED = ['profiles', 'gone', 'erasedAt', 'owner', 'v', 'updatedAt', 'viewAt']
const settingsOf = (p) => only(p, PROFILE_SETTINGS)
const coachingOf = (p) => omit(p, [...PROFILE_SETTINGS, ...PROFILE_JOINED]) // everything else, known or not
const appOf = (s) => omit(s, [...STATE_JOINED, ...VIEW])

const lastId = (p) => (p.history || []).reduce((m, h) => Math.max(m, Number(h.id) || 0), 0)
const newest = (s) => (s.profiles || []).reduce((m, p) => Math.max(m, lastId(p)), s.profiles?.length ? 1 : 0)
const sum = (list) => list.reduce((n, h) => n + (h.points || 0), 0)
const top = (...n) => Math.max(0, ...n.map((x) => x || 0))

// ---------- one profile ----------
// Progress counts sessions, so it depends on days per week. Whole weeks stay whole and a started
// week stays started, so a change of days can neither finish a journey nor repeat a week.
export function rescaleProgress(progress, from, to) {
  if (from === to) return progress
  return Object.fromEntries(Object.entries(progress || {}).map(([j, n]) => {
    const extra = n % from
    return [j, Math.floor(n / from) * to + (extra ? Math.min(to - 1, Math.max(1, Math.round((extra * to) / from))) : 0)]
  }))
}
const daysOf = (p) => Math.min(6, Math.max(2, p.days || 3))

const RATING = ['rpe', 'tech', 'flags', 'fb', 'diff', 'next', 'ratedAt']
const hurt = (h) => !!h?.flags?.some((f) => f.how === 'pain')
function mergeEntry(a, b) {
  if (!a || !b || JSON.stringify(a) === JSON.stringify(b)) return a || b
  const x = text(a), y = text(b)
  if (x === y) return a
  // A copy that was put right leads (settle in result.js), then the rated one, then the one with more detail.
  // Both can say so when an earlier version of the app has filled one up again: the one with less is right.
  const d = !!a.part - !!b.part || (a.part ? (b.seconds || 0) - (a.seconds || 0) : 0) || (a.rpe != null) - (b.rpe != null) || x.length - y.length || (x < y ? -1 : 1)
  const out = d < 0 ? { ...a, ...b } : { ...b, ...a }
  if (out.part || out.rpe != null) delete out.doubt // answered on one of them
  if (out.part) delete out.sets
  const later = a.rpe != null && b.rpe != null ? hurt(a) - hurt(b) || (a.ratedAt || 0) - (b.ratedAt || 0) : 0
  return later ? { ...omit(out, RATING), ...only(later > 0 ? a : b, RATING) } : out
}

function mergeProfile(a, b) {
  const [s0, s1] = rank(a, b, (p) => p.updatedAt ?? lastId(p), settingsOf)
  let [c0, c1] = rank(a, b, (p) => p.coachAt ?? lastId(p), coachingOf)
  // Both rated the same last workout, and only the earlier answer says that something hurt: nothing goes up.
  const [r0, r1] = [c0, c1].map((p) => (p.history || []).filter((h) => h.rpe != null).sort((x, y) => x.id - y.id).at(-1))
  // Its stamp then has to be the later one, for a phone with an earlier version that only looks at that.
  const over = !!r0 && r0.id === r1?.id && hurt(r0) && !hurt(r1)
  if (over) [c0, c1] = [c1, c0]
  const entries = new Map()
  for (const h of [...(a.history || []), ...(b.history || [])]) { const k = h.id ?? text(h); entries.set(k, mergeEntry(entries.get(k), h)) }
  const history = [...entries.values()].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.id - y.id || 0))
  const pbs = { ...a.pbs }
  for (const [k, v] of Object.entries(b.pbs || {})) pbs[k] = Math.min(v, pbs[k] ?? Infinity)
  const progress = { ...s1.progress }
  for (const [j, n] of Object.entries(rescaleProgress(s0.progress, daysOf(s0), daysOf(s1)) || {})) progress[j] = Math.max(n, progress[j] || 0)
  const out = {
    ...coachingOf(c0), ...coachingOf(c1), ...settingsOf(s0), ...settingsOf(s1),
    id: a.id, history, pbs, progress,
    weights: Object.values(Object.fromEntries([...(s0.weights || []), ...(s1.weights || [])].map((w) => [w.date, w]))).sort((x, y) => (x.date < y.date ? -1 : 1)),
    completed: [...new Set([...(a.completed || []), ...(b.completed || [])])].sort(),
    // Points no workout explains (from earlier versions) count once; the rest follow the workouts.
    points: Math.max((a.points || 0) - sum(a.history || []), (b.points || 0) - sum(b.history || [])) + sum(history),
    updatedAt: Math.max(...[a, b].map((p) => p.updatedAt ?? lastId(p))),
    coachAt: Math.max(...[a, b].map((p) => p.coachAt ?? lastId(p))) + over,
  }
  // A one-off change for the next workout belongs to the coaching it came with.
  if (!c1.nudge) delete out.nudge
  // What hurts on one phone is on hold on all of them, and coaching given without knowing is taken back.
  const news = joinHolds(out, a, b, c1)
  if (news.length) takeBack(out, news)
  const pace = rank(a, b, lastId, (p) => p.tempo ?? {})[1].tempo
  if (pace) out.tempo = pace
  if (a.born || b.born) out.born = top(a.born, b.born)
  // Peak times taken off as wrong stay off, whichever copy still has them.
  if (a.struck || b.struck) {
    out.struck = {}
    for (const k of new Set([...Object.keys(a.struck || {}), ...Object.keys(b.struck || {})])) out.struck[k] = [...new Set([...(a.struck?.[k] || []), ...(b.struck?.[k] || [])])].sort((x, y) => x - y)
    dropStruck(out)
  }
  return out
}

// A removal covers everything up to that moment. Workouts finished later, on a phone that had
// not heard of it yet, are kept (without the removed ones).
function afterRemoval(p, at) {
  if (!at || (p.born || 0) > at) return p
  const history = (p.history || []).filter((h) => h.id > at)
  if (!history.length) return null
  if (history.length === p.history.length) return p
  const pbs = {}
  for (const h of history) if (h.pid && h.time) { const k = `${h.pid}:${h.split || 'summit'}`; pbs[k] = Math.min(h.time, pbs[k] ?? Infinity) }
  return { ...p, history, pbs, points: sum(history), weights: (p.weights || []).filter((w) => Date.parse(w.date) > at) }
}

// ---------- the whole state ----------
export function merge(a, b) {
  const [x0, x1] = rank(a, b, (s) => s.updatedAt ?? newest(s), appOf)
  const [v0, v1] = rank(a, b, (s) => s.viewAt ?? newest(s), (s) => only(s, VIEW))
  const gone = { ...a.gone }
  for (const [id, at] of Object.entries(b.gone || {})) gone[id] = top(at, gone[id])
  const erasedAt = top(a.erasedAt, b.erasedAt)
  const byId = new Map()
  for (const p of [...(v1.profiles || []), ...(v0.profiles || [])]) byId.set(p.id, [...(byId.get(p.id) || []), p])
  const profiles = [...byId.values()]
    .map(([p, q]) => afterRemoval(mergeProfile(p, q || p), top(gone[p.id], erasedAt)))
    .filter(Boolean)
  const out = {
    ...appOf(x0), ...appOf(x1), ...only(v0, VIEW), ...only(v1, VIEW),
    v: top(a.v, b.v), profiles,
    updatedAt: Math.max(...[a, b].map((s) => s.updatedAt ?? newest(s))),
    viewAt: Math.max(...[a, b].map((s) => s.viewAt ?? newest(s))),
  }
  if (!profiles.some((p) => p.id === out.activeId)) out.activeId = profiles[0]?.id ?? null
  if (Object.keys(gone).length) out.gone = gone
  if (erasedAt) out.erasedAt = erasedAt
  if (a.owner || b.owner) out.owner = a.owner || b.owner
  return out
}

// ---------- recording changes ----------
// Called after every change made on this phone. Marks what changed and when, and remembers removed
// profiles. `next` is a fresh copy and is stamped in place; returns `prev` when nothing changed.
export function stamp(prev, next, now) {
  if (JSON.stringify(prev) === JSON.stringify(next)) return prev
  const before = new Map(prev.profiles.map((p) => [p.id, p]))
  const after = (t) => Math.max(now, (t || 0) + 1) // still counts as later if another phone's clock runs ahead
  for (const p of next.profiles) {
    const q = before.get(p.id)
    before.delete(p.id)
    if (!q) { p.born = after(top(next.erasedAt, next.gone?.[p.id])); p.updatedAt = p.coachAt = p.born; continue }
    // Without a stamp (saved by an earlier version) the time is that of the last workout until now. Written
    // down here, so that the next workout alone does not make this copy's coaching look the newest.
    if (lastId(q)) { p.updatedAt ??= lastId(q); p.coachAt ??= lastId(q) }
    if (text(settingsOf(p)) !== text(settingsOf(q))) p.updatedAt = after(q.updatedAt)
    if (text(coachingOf(p)) !== text(coachingOf(q))) p.coachAt = after(q.coachAt)
  }
  for (const [id, q] of before) next.gone = { ...next.gone, [id]: Math.max(now, lastId(q), q.born || 0) }
  if (text(appOf(next)) !== text(appOf(prev))) next.updatedAt = after(prev.updatedAt)
  if (text(only(next, VIEW)) !== text(only(prev, VIEW))) next.viewAt = after(prev.viewAt)
  return next
}

// "Erase everything": an empty state that other copies cannot fill again.
export function erase(state, now) {
  const at = Math.max(now, state.updatedAt || 0, ...state.profiles.flatMap((p) => [lastId(p), p.born || 0]))
  return { v: state.v, lang: state.lang, owner: state.owner, profiles: [], gone: state.gone, erasedAt: at, updatedAt: at, viewAt: at }
}

// Adds a downloaded backup to what is here. Asking for it back overrules an earlier removal.
export function restore(state, file, now) {
  const profiles = file.profiles.map((p) => ({ ...p, born: Math.max(now, state.erasedAt || 0, state.gone?.[p.id] || 0) + 1 }))
  const m = merge(state, { ...omit(file, ['gone', 'erasedAt']), profiles, owner: state.owner })
  return { ...m, activeId: profiles.some((p) => p.id === file.activeId) ? file.activeId : profiles[0].id, viewAt: Math.max(now, m.viewAt + 1) }
}

// ---------- the copy in the cloud ----------
// firestore.rules refuses 900,000 characters, and Firestore itself refuses about 1 MB.
const MAX_CHARS = 890000, MAX_BYTES = 1000000
const SHORT = ['id', 'date', 'title', 'jid', 'idx', 'pid', 'split', 'minutes', 'seconds', 'time', 'kcal', 'points', 'pb', 'reps', 'loops', 'rpe', 'tech', 'weekDone', 'goal', 'first', 'noTime', 'done', 'fb']
const TOTALS = ['id', 'date', 'minutes', 'kcal', 'points', 'pid', 'split', 'time', 'goal', 'rpe', 'tech', 'done', 'fb']
// Full detail for [days] or the last [n] workouts, short for the next, totals only for the rest.
// What changed after a workout is only shown for the last few.
export const DIFFS = 10
const LEVELS = [{ full: [90, 30], short: [Infinity, 0] }, { full: [30, 20], short: [365, 30] }, { full: [0, 12], short: [0, 30] }]

function compact(state, today, level) {
  const { full, short } = LEVELS[level]
  const age = (h) => (Date.parse(today) - Date.parse(h.date)) / 864e5
  // Shortened workouts keep what the Progress tab compares with: each move's first clean set, and
  // which ladders moved.
  const slim = (h, firsts) => {
    const { done, fb, ...rest } = h
    const keep = Object.fromEntries(Object.entries(done || {}).filter(([ex]) => firsts.get(ex) === h))
    const moved = ['promoted', 'regressed'].filter((k) => fb?.[k]?.length).map((k) => [k, fb[k].map((x) => ({ tree: x.tree, ex: x.ex }))])
    return { ...rest, ...(Object.keys(keep).length && { done: keep }), ...(moved.length && { fb: Object.fromEntries(moved) }) }
  }
  const pick = (h, keys) => Object.fromEntries(keys.filter((k) => h[k] != null && h[k] !== false).map((k) => [k, h[k]]))
  return { ...state, profiles: state.profiles.map((p) => {
    const firsts = firstClean(p.history || [])
    return { ...p, history: (p.history || []).map((h, i, all) => {
      const back = all.length - i
      if (back <= full[1] || age(h) <= full[0]) return back > DIFFS && (h.diff || h.next) ? omit(h, ['diff', 'next']) : h
      return pick(slim(h, firsts), back <= short[1] || age(h) <= short[0] ? SHORT : TOTALS)
    }) }
  }) }
}

// Each move's first workout with a clean set, as moveGains in progress.js counts it.
function firstClean(history) {
  const firsts = new Map()
  for (const h of [...history].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    if (!h.done || h.tech !== 1 || !(h.rpe <= 3)) continue
    const hurt = (h.flags || []).filter((f) => f.how === 'pain').map((f) => f.ex)
    for (const [ex, n] of Object.entries(h.done)) if (n > 0 && !hurt.includes(ex) && !firsts.has(ex)) firsts.set(ex, h)
  }
  return firsts
}

// The text to store: as much detail as fits.
export function pack(state, today, wantLevel) {
  let out
  for (let level = 0; level < LEVELS.length; level++) {
    out = JSON.stringify(compact(state, today, level))
    if (out.length < MAX_CHARS && new TextEncoder().encode(out).length < MAX_BYTES) return wantLevel ? level : out
  }
  return wantLevel ? LEVELS.length - 1 : out
}

// Two states with the same content need no saving. The language, which profile is open and the order
// of the list belong to each phone; they travel with the next real change.
export function content(state, today, level = 0) {
  const s = omit(compact(state, today, level), [...VIEW, 'viewAt', 'owner'])
  return text({ ...s, profiles: s.profiles.sort((p, q) => (p.id < q.id ? -1 : 1)) })
}

// Whether the cloud copy already holds everything in `mine` (which has the cloud copy merged in).
export function covers(cloud, mine, today) {
  const level = pack(mine, today, true)
  return content(merge(cloud, cloud), today, level) === content(mine, today, level)
}
