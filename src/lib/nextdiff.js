// What a rating really changes. The next session is built twice, from the person as they were before the
// rating and as they are after it, and the two are compared. Only what differs is ever announced.
// When the usual coaching leaves it the same, a one-off change is planned for it (profile.nudge, see
// plan.js), so that "very hard" is always answered with less and "easy" with more.
// Pure functions, checked by scripts/check-nextdiff.mjs.
import { EX, TREES, TREE_OF } from '../data/exercises.js'
import { JMAP, SPLITS } from '../data/journeys.js'
import { DIFFS } from './merge.js'
import { applyFeedback, buildSession, daysPerWeek, nudgeFor, totalSessions } from './plan.js'
import { planWeek, plusDays } from './week.js'

// ---------- comparing two built sessions ----------
const amountOf = (x) => (x.type === 'emom' ? x.reps ?? x.hold : x.amount)
const restOf = (s) => {
  const n = {}
  for (const x of s.steps) if (x.section === 'core' && x.rest >= 60) n[x.rest] = (n[x.rest] || 0) + 1
  return Number(Object.keys(n).sort((a, b) => n[b] - n[a] || b - a)[0]) || 0
}
const isWork = (x) => !x.off && x.section !== 'warm' && x.section !== 'cool'
// The moves of a session, once each: the largest set (of the main or extra work, else of the drill), the
// number of sets in all, and the place it has.
function movesOf(s) {
  const map = new Map()
  const places = {}
  for (const x of s.steps) {
    if (!isWork(x)) continue
    const core = x.section === 'core'
    const part = x.section === 'drill' ? `${s.drill?.id}${s.drill?.level}` : x.section
    const m = map.get(x.ex)
    if (m && (m.core || !core)) { if (m.part === part) m.amount = Math.max(m.amount, amountOf(x)); m.sets += 1; continue }
    const block = `${x.section}${x.block || 1}`
    places[block] = (places[block] || 0) + 1
    map.set(x.ex, { id: x.ex, amount: amountOf(x), sets: (m?.sets || 0) + 1, core, part, place: `${block}/${places[block]}`, main: core && (x.block || 1) === 1, instead: x.swapped })
  }
  return map
}
const isLoad = (x) => isWork(x) && !(x.section === 'drill' && EX[x.ex].area === 'mobility')
const work = (s) => s.steps.filter(isLoad).length
// More sets in all, or a move of the workout that asks for more than before, whatever the reason.
function grew(before, after) {
  const was = movesOf(before)
  return work(after) > work(before) || [...movesOf(after).values()].some((m) => m.core && was.get(m.id)?.core && m.amount > was.get(m.id).amount)
}
const easierOf = (id) => { const out = []; for (let e = EX[id]?.sub; e && !out.includes(e); e = EX[e]?.sub) out.push(e); return out }
function way(from, to) {
  if (TREE_OF[from] && TREE_OF[from] === TREE_OF[to]) { const { steps } = TREES[TREE_OF[from]]; return steps.indexOf(to) > steps.indexOf(from) ? 'up' : 'down' }
  return easierOf(from).includes(to) || (EX[from].area !== 'mobility' && EX[to].area === 'mobility') ? 'down' : ''
}

function compare(before, after) {
  const rows = []
  const a = movesOf(before), b = movesOf(after)
  const add = (x, r) => rows.push({ main: x.main, at: x.place, ...r })
  const swap = (x, y) => { const d = way(x.id, y.id); add(x, { kind: 'swap', id: x.id, to_id: y.id, from: x.amount, to: y.amount, dir: d === 'up' && (y.instead === x.id || (y.instead && !x.main) || !x.core || !y.core) ? '' : d }); a.delete(x.id); b.delete(y.id) }
  // A move that came from elsewhere in the workout to stand in for one that is resting.
  for (const x of [...a.values()]) { const y = !b.has(x.id) && [...b.values()].find((q) => q.instead === x.id && q.main === x.main); if (y) { swap(x, y); a.delete(y.id) } }
  // A ladder that moved: the same place, another rung. The easier move beside it may have moved too.
  const placed = new Map([...b.values()].map((y) => [y.place, y]))
  let moved = [...a.values()].filter((x) => x.core).map((x) => [x, placed.get(x.place)]).filter(([x, y]) => y && y.id !== x.id && TREE_OF[x.id] && TREE_OF[x.id] === TREE_OF[y.id])
  moved = moved.filter(([x, y]) => !moved.some(([p, q]) => p.id === y.id && q.id === x.id)) // two that change places
  for (let k = -1; k !== moved.length;) { k = moved.length; const to = new Set(moved.map(([, y]) => y.id)); moved = moved.filter(([x]) => !b.get(x.id)?.core || to.has(x.id)) }
  for (const [x, y] of moved) swap(x, y)
  for (const [x, y] of moved) { a.delete(y.id); b.delete(x.id) }
  const sets = []
  for (const x of [...a.values()]) {
    const y = b.get(x.id)
    if (!y) continue
    if (x.amount !== y.amount && x.part === y.part) add(x, { kind: EX[x.id].type === 'time' ? 'hold' : 'reps', id: x.id, from: x.amount, to: y.amount, dir: EX[x.id].area === 'mobility' && !x.core ? '' : y.amount > x.amount ? 'up' : 'down' })
    if (x.sets !== y.sets) sets.push([x, { kind: 'rounds', id: x.id, from: x.sets, to: y.sets, dir: y.sets > x.sets ? 'up' : 'down' }])
    a.delete(x.id); b.delete(x.id)
  }
  // Moves that made room for others: the one that stands in, else the one in the same place.
  for (const x of [...a.values()]) { const y = [...b.values()].find((q) => q.instead === x.id) || [...b.values()].find((q) => easierOf(x.id).includes(q.id)); if (y) swap(x, y) }
  for (const x of [...a.values()]) { const y = [...b.values()].find((q) => q.place === x.place) || [...b.values()].find((q) => q.main === x.main); if (y) swap(x, y) }
  for (const x of a.values()) add(x, { kind: 'out', id: x.id, from: x.amount, to: 0, dir: 'down' })
  // Work that fills the place of something else, or the same number of sets shared out in another way, is
  // not more work.
  const fills = rows.some((r) => r.kind === 'out' || r.kind === 'swap') || work(after) <= work(before) ? '' : 'up'
  for (const y of b.values()) add(y, { kind: 'in', id: y.id, from: 0, to: y.amount, dir: fills })
  // One row for a block that lost or gained a round.
  const camps = before.split && after.split && before.split !== after.split
  const block = (x) => x.place.split('/')[0]
  for (const [x, r] of sets) if (!sets.some(([q, o]) => q !== x && o.done && block(q) === block(x) && o.from === r.from && o.to === r.to)) {
    r.done = true
    const { done, ...row } = r
    add(x, { ...row, dir: r.dir === 'up' && !camps ? fills : r.dir, ...(x.main && camps && { split: [before.split, after.split] }) })
  }
  const [r0, r1] = [restOf(before), restOf(after)]
  if (r0 && r1 && r0 !== r1) rows.push({ kind: 'rest', from: r0, to: r1, dir: '' })
  // The main workout first; in it another move, then the camp or rounds, then reps; rest comes last.
  const order = (r) => (r.kind === 'rest' ? 9 : (r.main ? 0 : 4) + (r.kind === 'swap' || r.kind === 'out' ? 0 : r.kind === 'rounds' ? 1 : 2))
  return rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => order(a) - order(b) || i - j).map(([r]) => r)
}
const plain = (rows) => rows.map(({ main, at, ...r }) => r)
// [{ kind: 'reps' | 'hold' | 'rounds' | 'rest' | 'swap' | 'out' | 'in', id, to_id, from, to, dir, split }]
// dir: 'down' easier, 'up' harder, '' neither. split: the two camps when a Peak gets other rounds.
export const nextDiff = (before, after) => plain(compare(before, after))

// Whether a session (still) holds what a row promised: the plan can change again after it was written.
// `all`: the other rows, since a move that made room can have taken the place of an easier one.
export function stillTrue(r, session, all = []) {
  const m = movesOf(session)
  const holds = (id, n) => session.steps.some((x) => isWork(x) && x.ex === id && amountOf(x) === n)
  switch (r?.kind) {
    case 'reps': case 'hold': case 'in': return holds(r.id, r.to)
    case 'swap': return holds(r.to_id, r.to) && (!m.get(r.id)?.core || m.get(r.id).amount !== r.from || all.some((x) => x.to_id === r.id))
    case 'out': return !m.has(r.id)
    case 'rounds': return m.get(r.id)?.sets === r.to && (!r.split || session.split === r.split[1])
    case 'rest': return restOf(session) === r.to
    default: return false
  }
}

// What may still be said about the workout a rating changed: the plan can have changed again since (another
// rating, a second phone, a move on hold). null: that workout is done, or nothing was saved.
// { say, rows, next, session }: say as in h.next, or 'old' when nothing of it is true any more.
export function changesNow(p, h, today) {
  const { next } = h
  if (!next) return null
  if (next.say === 'end') return { say: 'end', rows: [], next }
  const j = JMAP[next.jid]
  if (!j || p.journeyId !== next.jid || (p.progress?.[next.jid] || 0) > next.idx) return null
  if (next.say === 'test') return { say: 'test', rows: [], next }
  const day = plannedDays(p, today).find((d) => d.idx === next.idx)
  if (!day) return null
  const session = buildSession(j, next.idx, p, {}, { date: day.date, from: day.from })
  const all = Array.isArray(h.diff) ? h.diff : []
  const rows = all.filter((r) => stillTrue(r, session, all))
  return { say: rows.length || !all.length ? next.say : 'old', rows, next, session, date: day.date }
}

// ---------- the days ahead ----------
// The sessions still to come in the person's journey, [{ idx, date, from: the day of the first of them }], on the days that Home plans for them
// (week.js): up to one week and two more.
export function plannedDays(p, today) {
  const j = JMAP[p.journeyId]
  if (!j) return []
  const idx = Math.max(0, Math.floor(p.progress?.[j.id] || 0))
  const { days } = planWeek(p, today, { idx, left: totalSessions(j, p) - idx, back: 0, ahead: 20 })
  const list = days.filter((d) => d.kind === 'session').slice(0, daysPerWeek(j, p) + 2)
  return list.map(({ idx, date }) => ({ idx, date, from: list[0].date }))
}

// ---------- rating a workout ----------
// What is tried, in this order, until the answer can be felt. The first is the usual coaching alone. From
// the second on (`keep`) no move may go the other way either: after "too hard" none asks for more than it
// did before, after "easy" none for less.
const LESS = [{}, { keep: 1 }, { step: -1 }, { step: -2 }, { step: -3 }, { step: -1, sets: -1 }, { step: -1, drill: -1 }, { pairs: -1 }, { step: -2, sets: -1, drill: -2, pairs: -1 }]
const LESS_PEAK = [{}, { keep: 1 }, { camp: -1 }, { camp: -2 }, { step: -1 }, { step: -1, drill: -1 }, { camp: -1, pairs: -1 }, { step: -2, drill: -2, pairs: -1 }]
const MORE = [{}, { keep: 1 }, { step: 1 }, { step: 2 }, { rung: 1 }]
const MORE_PEAK = [{}, { keep: 1 }, { camp: 1 }, { step: 1 }, { drill: 1 }, { rung: 1 }]
// When the next workout is planned with clearly more hard work than the one that was too much (LONGER),
// the extras go too: extra pairs, then the drill and the skill practice. It stays a full session, though:
// at least LEAST of the length the person chose.
const LONGER = 1.25
const LEAST = 0.65
const TRIM = [{ step: -1, pairs: -1, before: 6 }, { step: -1, pairs: -9, before: 6 }, { step: -1, pairs: -9, before: 2 }, { step: -2, sets: -1, pairs: -9, before: 2 }]
const TRIM_PEAK = [{ camp: -1, pairs: -1, before: 6 }, { camp: -2, pairs: -9, before: 6 }, { camp: -2, pairs: -9, before: 2 }, { step: -1, pairs: -9, before: 2 }]
const LIDS = ['peak', 'top', 'land', 'pairs', 'before']
const MOST = 4 // ratings before the same session do not pile up without end
const LAST = 21 // days a one-off change waits for its session

export function rateWorkout(p, h, { rpe, tech, flagged = [] }, { today, now = Date.now() }) {
  if (h.rpe) return
  const was = structuredClone(p)
  h.rpe = rpe
  h.tech = tech
  h.ratedAt = now
  h.flags = flagged.map(({ ex, how, part }) => ({ ex, how, ...(part ? { part } : {}) }))
  h.fb = applyFeedback(p, { trees: h.trees || [], plan: h.plan, light: h.light, quiet: h.quiet }, rpe, tech, flagged, h.done || {}, h.date, now)
  delete h.doubt // rated: nothing more is asked about it
  Object.assign(h, answer(was, p, { rpe, tech, flagged }, today, h))
  // Shown for the last few workouts only; older ones need not carry it.
  for (const x of p.history.slice(0, -DIFFS)) if (x !== h) { delete x.diff; delete x.next }
}

// Plans the one-off change, if one is needed, and says what the next workout got: { diff, next }.
// next.say: 'less' | 'more' | 'mix' | 'same', 'test' (only the closing test is left), 'end' (no session left).
// next.wait: why a later session answers and not the very next one: 'test', 'full' or 'light' (a light week is
// light on purpose). 'least': nothing can be taken off the very next one, it is as light as it gets.
// 'back': easy, on one of the first days after a long break: nothing is added on top of building up again.
// next.long: less than planned, but still clearly more work than the workout that was rated.
function answer(was, p, { rpe, tech, flagged }, today, h) {
  const j = JMAP[p.journeyId]
  const days = plannedDays(was, today)
  if (!days.length) return { diff: [], next: { say: 'end' } }
  const last = totalSessions(j, p) - 1
  const isTest = (d) => d.idx === 0 || d.idx === last
  const open = days.filter((d) => !isTest(d))
  if (!open.length) return { diff: [], next: { say: 'test', jid: j.id, idx: days[0].idx } }

  const hard = rpe >= 4 || tech === 3
  const easy = !hard && !flagged.length && rpe <= 2 && tech === 1
  const back = easy && h.light === 'comeback'
  const goal = hard || flagged.length ? 'less' : easy && !back ? 'more' : null
  const calm = goal === 'less' || tech > 1 // nothing may go up
  const old = p.nudge && p.nudge.until >= today && p.nudge.jid === j.id && p.nudge.idx >= days[0].idx ? p.nudge : null
  if (old) p.nudge = old; else delete p.nudge
  const tests = days[0] !== open[0]

  const attempt = (d) => {
    const before = buildSession(j, d.idx, was, {}, { date: d.date, from: d.from })
    const base = nudgeFor(p, j.id, d.idx, d.date)
    const were = Object.fromEntries([...movesOf(before).values()].filter((m) => m.core).map((m) => [m.id, m.amount]))
    const extra = [...new Set(before.steps.filter((x) => x.section === 'core' && x.block > 1 && x.tree).map((x) => x.tree))]
    const list = goal === 'less' ? (before.peakId ? LESS_PEAK : LESS) : goal === 'more' ? (before.peakId ? MORE_PEAK : MORE) : calm ? [{}, { keep: 1 }, { pairs: -1 }] : [{}]
    const plan = (c) => {
      const sum = Object.fromEntries(['step', 'rung', 'camp', 'sets', 'drill'].map((k) => [k, Math.max(-MOST, Math.min(MOST, base[k] + (c[k] || 0)))]).filter(([, v]) => v))
      // What an earlier rating promised for this session stands, unless this one says the opposite.
      for (const k of goal === 'less' ? LIDS : goal === 'more' ? ['floor', 'first'] : ['floor', 'first', ...LIDS]) if (p.nudge?.idx === d.idx && p.nudge[k] != null) sum[k] = p.nudge[k]
      if (c.peak) sum.peak = c.peak
      if (c !== list[0]) Object.assign(sum, calm ? { top: were, land: before.landed, before: Math.min(c.before ?? Infinity, before.steps.filter((x) => x.section !== 'core' && isLoad(x)).length), pairs: Math.max(0, before.accessory + (c.pairs || 0)) } : { floor: were, first: extra, ...(c.only && { top: Object.fromEntries(Object.entries(were).filter(([id]) => id !== c.only)) }) })
      const nudge = Object.keys(sum).length ? { jid: j.id, idx: d.idx, until: plusDays(today, LAST), ...sum } : null
      return { nudge, get rows() { return this.look().rows }, get fits() { return this.look().fits }, get grew() { return this.look().grew }, get long() { return this.look().long }, get whole() { return this.look().after.minutes >= this.look().after.target * LEAST }, look() {
        if (this.seen) return this.seen
        const after = buildSession(j, d.idx, { ...p, nudge }, {}, { date: d.date, from: d.from })
        return (this.seen = { after, long: goal === 'less' && h.work > 0 && after.work > h.work * LONGER, rows: compare(before, after), fits: after.minutes <= Math.max(before.minutes, after.target + (after.target >= 60 ? 5 : 4)), grew: calm && grew(before, after) })
      } }
    }
    // A rating can also bring an easier Peak. Where that one asks for more of a move than was planned, the
    // Peak stays and gets easier in itself.
    const same = calm && before.peakId ? [...list, {}].map((c) => ({ ...c, peak: before.peakId })) : []
    const tried = [...list, ...same].map(plan)
    const trims = goal === 'less' ? (before.peakId ? TRIM_PEAK : TRIM).map(plan) : []
    const down = (t, main) => t.rows.some((r) => r.dir === 'down' && (!main || r.main))
    const up = (t, main) => t.grew || t.rows.some((r) => r.dir === 'up' && (!main || r.main)) && (calm || t.fits)
    const lower = (list) => list.find((t) => down(t, true) && !up(t)) || list.find((t) => down(t) && !up(t))
    const shorter = () => { const all = [...tried, ...trims].filter((t) => t.whole); return lower(all.filter((t) => !t.long)) || all.findLast((t) => down(t) && !up(t)) }
    const plainly = goal === 'less' && (lower(tried.filter((t) => t.whole)) || lower(tried))
    const best = goal === 'less'
      ? (plainly?.long && shorter()) || plainly
      : goal === 'more'
        ? tried.find((t) => up(t, true) && !down(t)) || tried.find((t) => up(t) && !down(t))
          // No time for a little more of everything: more of one move.
          || Object.keys(were).map((only) => plan({ step: 1, only })).find((t) => up(t) && !down(t)) || tried.find((t) => up(t))
        : calm ? tried.find((t) => !up(t)) : null
    // "Easy" adds nothing to a light day: the first full one after it answers.
    if (goal === 'more' && before.light) return { ...tried[0], met: false, before }
    return { ...(best || (goal === 'less' && tried.find((t) => !up(t))) || tried[0]), met: !!best, before }
  }

  let day = open[0]
  let found = attempt(day)
  let wait = tests ? 'test' : null
  const why = found.before.light ? 'light' : 'full'
  // Some days are as full as they may be: then the first one after them answers.
  if (goal === 'more' && !found.met) for (const d of open.slice(1)) {
    const next = attempt(d)
    if (!next.met) continue
    wait = wait || why
    day = d
    found = next
    break
  }
  if (goal === 'more' && !found.met) wait = why
  if (goal === 'less' && !found.met) wait = 'least'
  if (back) wait = 'back'
  const { after } = found.look()
  if (found.nudge) p.nudge = found.nudge
  else if (p.nudge?.idx === day.idx) delete p.nudge
  const diff = plain(found.rows)
  const ups = diff.some((r) => r.dir === 'up'), downs = diff.some((r) => r.dir === 'down')
  return { diff, next: { say: ups && downs ? 'mix' : downs ? 'less' : ups ? 'more' : 'same', jid: j.id, idx: day.idx, title: after.title, ...(after.peakId && { peak: true }), ...(found.long && { long: true }), ...(wait && { wait }) } }
}

// After a hard Peak: the camp to take next time it is climbed. A suggestion, the choice stays theirs.
export function campAdvice(h) {
  const k = SPLITS.indexOf(h.split)
  return h.pid && k > 0 && (h.rpe >= 4 || h.tech === 3) ? SPLITS[k - 1] : null
}
