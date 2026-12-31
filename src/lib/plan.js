import { READY, stepTimes } from './pace.js'
import { EX, TREES, TREE_OF, PATTERN, LANDING, ALTERNATING, EARN, START_TIERS, LADDER_CLEAN, LADDER_GAP } from '../data/exercises.js'
import { loadHolds, setHold, dropHold } from './holds.js'
import { JMAP, PMAP, PEAKS, DRILLS, SPLITS, splitRounds, phaseOf } from '../data/journeys.js'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const round2 = (v) => Math.round(v * 100) / 100

export const tiersOf = (p) => ({ ...START_TIERS[p.level || 'beginner'], ...(p.tiers || {}) })
export const daysPerWeek = (tpl, profile) => clamp(profile?.days || 3, 2, 6)
export const totalSessions = (j, profile) => j.weeks * daysPerWeek(j, profile)

const pad = (n) => String(n).padStart(2, '0')
const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const today = () => fmtDate(new Date())
const plusDays = (str, n) => { const [y, m, d] = str.split('-').map(Number); return fmtDate(new Date(y, m - 1, d + n)) }
const dayDiff = (a, b) => { const u = (x) => { const [y, m, d] = x.split('-').map(Number); return Date.UTC(y, m - 1, d) }; return Math.round((u(b) - u(a)) / 864e5) }

// ---------- Swaps and body parts on hold (set after a workout, with an end date) ----------
// profile.swaps  { exercise: until }  moves replaced by an easier one
// profile.avoids { part: until }      parts that hurt, on top of the permanent limits
// profile.frozen { ladder: until }    ladders that cannot progress because a move on them hurt
// All three are made from profile.holds (see holds.js); change them only through setHold and clearHold.
const live = (map, date) => Object.keys(map || {}).filter((k) => map[k] >= date)
export const activeSwaps = (profile, date = today()) => live(profile.swaps, date)
export const activeAvoids = (profile, date = today()) => live(profile.avoids, date)

export function holds(profile, date = today()) {
  return [
    ...activeSwaps(profile, date).map((ex) => ({ ex, until: profile.swaps[ex] })),
    ...activeAvoids(profile, date).map((part) => ({ part, until: profile.avoids[part] })),
  ]
}
export function clearHold(profile, { ex, part }, now = Date.now()) {
  if (part) dropHold(profile, 'part', part, now)
  if (ex) dropHold(profile, 'ex', ex, now)
}

// Which weekdays (Monday = 0) a week of N training days uses, spread to leave recovery days.
export const TRAIN_DAYS = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5] }

// Today's adaptations plus the athlete's standing settings.
export function contextFor(profile, adapt = {}, tpl = {}, date = today()) {
  // On a ladder where a move hurt, the harder moves above it are out as well.
  const skip = activeSwaps(profile, date).flatMap((id) => {
    const tr = TREE_OF[id]
    return tr && profile.frozen?.[tr] >= date ? TREES[tr].steps.slice(TREES[tr].steps.indexOf(id)) : [id]
  })
  return {
    skip,
    quiet: !!(adapt.quiet || profile.quiet || tpl.quiet),
    tight: !!adapt.tight,
    time: adapt.time || 0, // 0 = full session, 20 or 15 = minutes
    avoid: [...new Set([...(profile.limits || []), ...activeAvoids(profile, date), ...(adapt.sore || [])])],
  }
}

// Fast hopping, measured in seconds: easier on the joints than a burpee, but it adds up.
const HOPS = ['high_knees', 'skipping', 'jumping_jacks']
const HOP_SEC = 5 // seconds of it that count as one hard landing (coach's judgement)
// How many hard landings `n` reps or seconds of a move come to.
export const impactOf = (ex, n) => (LANDING.includes(ex) ? n : HOPS.includes(ex) ? n / HOP_SEC : 0)

// Follow quiet / small-space / sore substitutions until a move fits, or drop it. `soft`: the day after a
// lot of jumping.
export function resolve(id, ctx) {
  for (let n = 0; n < 6 && id; n++) {
    const e = EX[id]
    if (!e) return null
    if ((ctx.quiet && e.jump) || (ctx.soft && HOPS.includes(id))) id = e.quiet || e.sub
    else if (ctx.tight && e.wide) id = e.tight || e.sub
    else if (e.stress.some((s) => ctx.avoid.includes(s))) id = e.sub
    else if (ctx.skip?.includes(id)) id = e.sub
    else return id
  }
  return null
}

const even = (v) => Math.max(4, Math.round(v / 2) * 2)
function rounded(e, v) {
  if (e.type === 'time') return Math.max(10, Math.round(v / 5) * 5)
  return ALTERNATING.includes(e.id) ? even(v) : Math.max(3, Math.round(v))
}
const amount = (e, factor) => rounded(e, e.type === 'time' ? Math.max(15, e.base * clamp(factor, 0.4, 2)) : e.base * clamp(factor, 0.4, 2))
// The smallest real change of a set: one rep, one on each side, or five seconds.
const stepped = (id, v, n) => {
  if (!n) return v
  const [unit, lo, hi] = EX[id].type === 'time' ? [5, 10, 90] : ALTERNATING.includes(id) ? [2, 4, 60] : [1, 3, 60]
  return clamp(v + n * unit, Math.min(v, lo), Math.max(v, hi))
}
export const stepSeconds = (s) => (s.type === 'reps' ? s.amount * EX[s.ex].spr : s.amount)

// ---------- Ladder loads ----------
// Each rung carries its own load: the share of its goal the athlete is asked for in a set.
const START_LOAD = 0.65
const TOP_LOAD = 1.3 // on the last rung there is no next move, so the reps go on growing, up to here
const CARRY = 0.8 // share of recent clean sets that a new rung starts with, when that is more
const RECENT = 42 // days
const LOAD_STEP = 0.06
const MIN_LOAD = 0.5
const EASIER_LOAD = 0.8 // a rung the athlete has moved down to, or trains below their own
export const loadOf = (profile, ex) => profile.loads?.[ex] ?? START_LOAD
const goalOf = (ex) => { const t = TREES[TREE_OF[ex]]; return t.goals[t.steps.indexOf(ex)] }
const ladderSet = (ex, load) => rounded(EX[ex], goalOf(ex) * load)

// The rung someone trains on a ladder: their own, or the nearest easier one that their permanent
// limits and quiet setting allow. `next` skips rungs those settings rule out. Null when none fits.
export function standing(profile, tr, quiet = !!profile.quiet) {
  const { steps } = TREES[tr]
  const ok = (id) => !(quiet && EX[id].jump) && !EX[id].stress.some((s) => (profile.limits || []).includes(s))
  let k = tiersOf(profile)[tr]
  while (k >= 0 && !ok(steps[k])) k--
  if (k < 0) return null
  const n = steps.findIndex((id, i) => i > k && ok(id))
  return { k, ex: steps[k], goal: TREES[tr].goals[k], next: n < 0 ? null : steps[n], nextK: n }
}
export function ladderAmount(profile, tr, quiet) {
  const st = standing(profile, tr, quiet)
  return st ? ladderSet(st.ex, loadOf(profile, st.ex)) : null
}
// The date a ladder is on hold until (a move on it hurt, or its rung loads a part on hold), or null.
export function frozenUntil(profile, tr, date = today(), quiet) {
  const st = standing(profile, tr, quiet)
  const dates = [profile.frozen?.[tr], ...(st ? EX[st.ex].stress.map((part) => profile.avoids?.[part]) : [])].filter((d) => d && d >= date)
  return dates.sort().pop() || null
}

// ---------- A one-off change to one session ----------
// profile.nudge: what the last ratings changed in one session of a journey on top of the usual coaching,
// so that an answer is always felt (see nextdiff.js). { jid, idx: that session, until: a date, and
//   step   every set of the main and extra work by so many reps, pairs of reps or 5 seconds
//   rung   like step, for the ladder moves alone: on a day with no time for more of everything
//   first  ladders whose turn it is in the extra work: the ones it had before the rating
//   camp   a Peak by so many camps      sets  rounds of the main workout      drill  like step, for the drill
//   top    { move: amount } at most     floor { move: amount } at least
//   land   burpees and jump squats at most      pairs  accessory pairs at most
//   before  sets of the skill practice and drill at most, stretches aside      peak  this Peak and no easier one }
// It belongs to that session alone and is over once that is done or the date has passed.
const NO_NUDGE = { step: 0, rung: 0, first: [], camp: 0, sets: 0, drill: 0, top: {}, floor: {}, land: Infinity, pairs: Infinity, before: Infinity, peak: null }
export function nudgeFor(profile, jid, index, date) {
  const n = profile.nudge
  return n?.jid === jid && n.idx === index && n.until >= date ? { ...NO_NUDGE, ...n } : NO_NUDGE
}

const LEVEL_N = { beginner: 1, inter: 2, advanced: 3 }
// How much of a Peak the Coach assigns in each training phase.
const PHASE_SPLIT = { calibrate: 'base', base: 'ridge', intensity: 'summit', deload: 'base', peak: 'summit' }

// Coach's judgement, not published limits: hard landings (burpees + jump squats) and hard sets
// per movement pattern in one session, by level.
export const LANDING_CAP = { 1: 20, 2: 60, 3: 100 }
export const SET_CAP = { 1: 8, 2: 10, 3: 12 }
// Rounds of the main workout and number of accessory pairs, by level, for 30 / 45 / 60 minutes.
const ROUNDS = { 1: [3, 3, 4], 2: [3, 4, 4], 3: [3, 4, 5] }
const PAIRS = { 1: [1, 2, 3], 2: [1, 2, 3], 3: [1, 2, 3] }
const PLAN_REST = 75 // the rest the plan counts with: more or less rest must not change the number of sets
const CHANGE = 20 // seconds to change over inside a pair
const LIGHT = 0.6 // share of the hard sets kept in a deload or a comeback session
export const COMEBACK_DAYS = 10 // after a break this long, the first session back is a light one
export const FRESH_DAYS = 14 // after a break this long, the day after the first session is free (week.js)
// Coming back in steps: [days away, for each day back the share of the hard sets and of the reps].
const BACK = [[28, [[LIGHT, 0.75], [0.7, 0.85], [0.8, 0.92]]], [FRESH_DAYS, [[LIGHT, 0.85], [0.8, 0.92]]], [COMEBACK_DAYS, [[LIGHT, 0.85]]]]

// Which day back after a break this session is: { nth, sets, reps }, or null. `from`: the day of the very
// next session, for one that comes later.
function comingBack(profile, jid, index, date, from) {
  const ahead = index - (profile.progress?.[jid] || 0)
  if (ahead < 0) return null
  const days = [...new Set((profile.history || []).slice(-30).map((h) => h.date).filter((d) => d && d <= date))].sort()
  const next = ahead ? from : date
  if (next && days.length) days.push(next)
  let out = null
  for (let k = days.length - 1; k > 0; k--) {
    const steps = BACK.find(([least]) => dayDiff(days[k - 1], days[k]) >= least)?.[1]
    const nth = days.length - 1 - k + ahead + (next ? 0 : 1)
    const at = steps?.[nth]
    if (at && (!out || at[1] < out.reps)) out = { nth, sets: at[0], reps: at[1] }
  }
  return out
}
const jumped = (profile, date) => (profile.history || []).slice(-8).reduce((a, h) => a + (h.date === date ? h.land || 0 : 0), 0)
// The last two rated workouts were both very hard.
const tired = (profile) => { const l = (profile.history || []).filter((h) => h.rpe).slice(-2); return l.length === 2 && l.every((h) => h.rpe >= 4 || h.tech === 3) }

// The Peak a journey's "peak day" uses: right type, at or below the athlete's level, rotating by week.
// `beyond`: a move that is far above where this person's ladder stands now. Then an easier Peak is taken.
function pickPeak(type, profile, week, beyond) {
  const lvl = LEVEL_N[profile.level] || 1
  let pool = PEAKS.filter((p) => p.type === type && p.lvl <= lvl)
  if (!pool.length) pool = PEAKS.filter((p) => p.type === 'full' && p.lvl <= lvl)
  const top = pool.filter((p) => p.lvl === Math.max(...pool.map((x) => x.lvl)))
  const pick = week % 3 === 2 && pool.length > top.length ? pool.filter((p) => !top.includes(p)) : top
  const far = (p) => p.items.filter(([id]) => beyond(id)).length
  if (!far(pick[week % pick.length])) return pick[week % pick.length]
  const least = Math.min(...pool.map(far))
  const easier = pool.filter((p) => far(p) === least)
  const best = easier.filter((p) => p.lvl === (least ? Math.min : Math.max)(...easier.map((x) => x.lvl)))
  return best[week % best.length]
}

// Put moves in an order where each pair works different muscles.
const compete = (a, b) => !!PATTERN[a.id] && PATTERN[a.id] === PATTERN[b.id]
function pairUp(moves) {
  const left = [...moves]
  const out = []
  while (left.length) {
    const a = left.shift()
    const k = left.findIndex((b) => !compete(a, b))
    out.push(k < 0 ? [a] : [a, left.splice(k, 1)[0]])
  }
  return out
}

// Warm-up: general movement, then an easy rehearsal of a squat, a hinge and a push-up. The warm-up, the
// cool-down and everything that only fills time use moves that have a clip.
const REHEARSE = ['squat', 'glute_bridge', 'wall_pushup']
const warmPlan = (size, jacks) => size === 'short'
  ? { min: 90, list: [['march', 30], ['squat', 8], ['wall_pushup', 6], ['glute_bridge', 8]] }
  : size === 'mid'
    ? { min: 185, list: [['march', 40], ['arm_circles', 30], [jacks ? 'jumping_jacks' : 'step_jacks', 30], ['squat', 8], ['wall_pushup', 8], ['glute_bridge', 8]] }
    : { min: 295, list: [['march', 60], ['arm_circles', 40], ['overhead_stretch', 30], [jacks ? 'jumping_jacks' : 'step_jacks', 40], ['knee_drive', 20], ['squat', 8], ['wall_pushup', 8], ['glute_bridge', 10]] }

// Build a playable session. `tpl` is a journey or a Peak. opts.split picks the split of a standalone
// Peak, opts.date the day it is for, opts.from the day of the very next session when this is a later one,
// opts.phase overrides the training phase (used by the gate).
//
// Order of decisions: how many hard sets, under the caps; then what fits the time; then spare time
// goes to rest and mobility. How strong someone is changes the reps, never the number of sets.
export function buildSession(tpl, index, profile, adapt = {}, opts = {}) {
  const date = opts.date || today()
  const tiers = tiersOf(profile)
  const isJourney = !!tpl.pool
  const dpw = daysPerWeek(tpl, profile)
  const week = Math.floor(index / dpw)
  const day = index % dpw
  const total = isJourney ? totalSessions(tpl, profile) : 1
  const phase = isJourney ? { ...phaseOf(week, tpl.weeks), ...(opts.phase ? { key: opts.phase } : {}) } : null
  const lvlN = LEVEL_N[profile.level] || 1
  const ctx = contextFor(profile, adapt, tpl, date)
  const quiet = !!(profile.quiet || tpl.quiet)
  if (isJourney && lvlN === 1 && week < (tpl.easyWeeks || 0)) ctx.quiet = true
  const fits = (id) => resolve(id, ctx) === id
  const nudge = isJourney ? nudgeFor(profile, tpl.id, index, date) : NO_NUDGE

  const isBench = isJourney && (index === 0 || index === total - 1)
  const back = isJourney && !isBench ? comingBack(profile, tpl.id, index, date, opts.from) : null
  // The day after a lot of jumping has at most half of it.
  ctx.soft = isJourney && !isBench && Math.max(jumped(profile, plusDays(date, -1)), jumped(profile, date)) > LANDING_CAP[lvlN] / 2
  // Recipes are written for a level. On a ladder that has dropped below where the level starts, a move two
  // or more rungs up is too much.
  const sunk = (tr) => START_TIERS[profile.level || 'beginner'][tr] - tiers[tr]
  const beyond = (id) => { const tr = TREE_OF[id]; return !!tr && sunk(tr) > 0 && TREES[tr].steps.indexOf(id) - tiers[tr] >= 2 }
  const entry = isJourney && !isBench ? tpl.pool[(index - 1) % tpl.pool.length] : null
  let peak = null
  let split = 'summit'
  if (!isJourney) { peak = tpl; split = SPLITS.includes(opts.split) ? opts.split : 'summit' }
  else if (isBench) peak = PMAP[tpl.benchmark]
  else if (entry.peak) { peak = PMAP[nudge.peak] || pickPeak(entry.peak, profile, week, beyond); split = back ? 'base' : SPLITS[clamp(SPLITS.indexOf(PHASE_SPLIT[phase.key]) + (phase.key === 'deload' ? 0 : Math.max(0, nudge.camp)), 0, 2)] }
  let src = peak || entry
  if (ctx.time && entry?.peak) { src = { name: peak.name, format: 'strength', items: peak.items.map((it) => it[0]) }; peak = null }
  // Full session = the athlete's chosen length. The time picked under "Change" overrides it for the day.
  const target = ctx.time || (isJourney ? profile.length || 45 : 0)
  const full = isJourney && !ctx.time && !isBench
  const size = target >= 60 ? 2 : target >= 45 ? 1 : 0
  const express = ctx.time === 15 && !peak
  const format = peak ? 'fortime' : express ? 'amrap' : src.format
  // Light days: the deload week, and the first sessions back after a long break.
  const deload = isJourney && !isBench && phase.key === 'deload'
  const light = back?.nth === 0 ? 'comeback' : deload ? 'deload' : back ? 'comeback' : null
  const cut = Math.min(deload ? LIGHT : 1, back?.sets ?? 1)
  const ease = back?.reps ?? 1
  const level = { 1: 0.7, 2: 1, 3: 1.25 }[lvlN]
  const factor = level * (phase ? phase.mult : 1) * (profile.volume || 1) * ease
  const setCap = SET_CAP[lvlN]
  const landCap = LANDING_CAP[lvlN] * (ctx.soft ? 0.5 : 1)

  const ladder = Object.fromEntries(Object.keys(TREES).map((tr) => [tr, { st: standing(profile, tr, quiet), frozen: !!frozenUntil(profile, tr, date, quiet) }]))
  // Beginners get these moves only once they have reached them on a ladder.
  const unearned = (id) => lvlN === 1 && EARN[id] && tiers[EARN[id].tree] < EARN[id].tier

  // An item is an exercise id or a ladder slot: '@push-1' is one rung below the athlete's push rung.
  // Returns the move to do today, or null when nothing suitable is left.
  const locate = (raw) => {
    const item = unearned(raw) ? EARN[raw].until : beyond(raw) ? `@${TREE_OF[raw]}+1` : raw
    const m = /^@(\w+)([+-]\d+)?$/.exec(item)
    let wanted = item
    let id = null
    if (m) {
      const { steps } = TREES[m[1]]
      const { st, frozen } = ladder[m[1]]
      const k = clamp((st ? st.k : tiers[m[1]]) + Number(m[2] || 0), 0, steps.length - 1)
      wanted = steps[k]
      if (!frozen) for (let q = k; q >= 0 && !id; q--) if (fits(steps[q])) id = steps[q]
    }
    id = id || resolve(wanted, ctx)
    return id ? { id, wanted, slot: !!m } : null
  }
  const unique = (list) => list.map(locate).filter((m, k, all) => m && all.findIndex((x) => x?.id === m.id) === k)
  const beyondOwn = (id) => TREES[TREE_OF[id]].steps.indexOf(id) > (ladder[TREE_OF[id]].st?.k ?? 0)
  const onRung = (id) => ladder[TREE_OF[id]]?.st?.ex === id
  // Amount for one set. The plan is made with `nominal` amounts so that the number of sets does
  // not depend on how strong the athlete is today.
  const usual = (m, nominal) => {
    if (onRung(m.id)) return ladderSet(m.id, nominal ? 1 : loadOf(profile, m.id) * ease)
    if (m.slot && TREE_OF[m.id]) return ladderSet(m.id, (beyondOwn(m.id) ? START_LOAD : EASIER_LOAD) * ease)
    return amount(EX[m.id], nominal ? level * 1.2 : factor)
  }
  const bounded = (id, v) => Math.max(Math.min(v, nudge.top[id] ?? v), nudge.floor[id] ?? 0)
  const setOf = (m, nominal) => (nominal ? usual(m, true) : bounded(m.id, stepped(m.id, usual(m), nudge.step + (onRung(m.id) ? nudge.rung : 0))))
  const secs = (id, amt) => (EX[id].type === 'reps' ? amt * EX[id].spr : amt)
  const nominalSec = (m) => secs(m.id, setOf(m, true))

  // Running totals of what the plan already asks for.
  const sets = { squat: 0, hinge: 0, push: 0, core: 0 }
  let landed = 0
  const tally = (list) => { const c = { sets: { squat: 0, hinge: 0, push: 0, core: 0 }, land: 0 }; for (const [id, amt, n] of list) { if (PATTERN[id]) c.sets[PATTERN[id]] += n; if (LANDING.includes(id)) c.land += amt * n } return c }
  // A block without a landing is never refused because of the landings: the jumps come out of the moves later.
  const room = (c) => (!c.land || landed + c.land <= landCap) && Object.keys(sets).every((k) => sets[k] + c.sets[k] <= setCap)
  const book = (c) => { landed += c.land; for (const k in sets) sets[k] += c.sets[k] }

  // ---------- 1. Main workout ----------
  const rest = ctx.time ? 60 : clamp(profile.rest || 75, 60, 90)
  // Seconds a block takes: pairs rest after each pair, circuits after each round.
  const blockSec = (moves, n, paired) => n * (moves.reduce((a, m) => a + nominalSec(m), 0) + (paired ? pairUp(moves).reduce((a, p) => a + (p.length - 1) * CHANGE + (ctx.time ? rest : PLAN_REST), 0) : (moves.length - 1) * 10 + (ctx.time ? rest : PLAN_REST)))
  let main = []
  let rounds = 1
  let cap = 0
  const coolList = ctx.time ? tpl.cool.slice(-2) : full && target >= 45 ? [...new Set(['overhead_stretch', 'downdog', ...tpl.cool])] : tpl.cool
  const warmSec = warmPlan(ctx.time ? 'short' : target >= 45 ? 'long' : 'mid').min
  let nominal = warmSec + coolList.length * 40
  const fixedMove = ([raw, amt]) => { const id = resolve(raw, ctx); return id ? { id, wanted: raw, fixed: id === raw ? amt : bounded(id, amount(EX[id], amt / EX[raw].base)) } : null }
  if (peak) main = peak.items.map(fixedMove).filter((m, k, all) => m && all.findIndex((x) => x?.id === m.id) === k)
  else main = unique((lvlN === 1 && src.easy && src.items.some(unearned) ? src.easy : src.items))
  // If exclusions leave too few moves, top up with ones that load nothing sore.
  for (const f of ['knee_drive', 'glute_bridge', 'calf_raise', 'march', 'step_jacks', 'overhead_stretch']) {
    if (main.length >= (format === 'emom' ? 2 : 3)) break
    const id = resolve(f, ctx)
    if (id && !main.some((m) => m.id === id)) main.push({ id, wanted: id, slot: false, ...(peak ? { fixed: bounded(id, amount(EX[id], factor)) } : {}) })
  }
  if (format === 'amrap') {
    // Nobody counts rounds for the athlete here, so hard landings stay out of an open-ended loop.
    main = main.map((m) => (LANDING.includes(m.id) ? { ...m, id: resolve(m.id, { ...ctx, quiet: true }) } : m)).filter((m, k, all) => m.id && all.findIndex((x) => x.id === m.id) === k)
    const loops = (min, of = usual) => Math.ceil((min * 60 * 0.85) / Math.max(60, main.reduce((a, m) => a + secs(m.id, of(m)), 0)))
    let min = express ? 11 : ctx.time === 20 ? 10 : [10, 12, 16][size]
    // Too many rounds of one pattern: change the repeated move for one that loads something else.
    for (const f of ['knee_drive', 'march', 'calf_raise', 'step_jacks', 'glute_bridge', 'overhead_stretch']) {
      const c = tally(main.map((m) => [m.id, 0, loops(min)])).sets
      const over = main.findLastIndex((m) => c[PATTERN[m.id]] > setCap)
      const id = resolve(f, ctx)
      if (over < 0) break
      if (id && !main.some((m) => m.id === id)) { const m = { id, wanted: id, slot: false }; if (main.filter((x) => PATTERN[x.id] === PATTERN[main[over].id]).length > 1) main[over] = m; else main.push(m) }
    }
    while (min > 6 && !express && !room(tally(main.map((m) => [m.id, 0, loops(min)])))) min--
    nominal += min * 60 + 30
    if (nudge !== NO_NUDGE) while (min > 6 && !express && !room(tally(main.map((m) => [m.id, 0, loops(min, setOf)])))) min--
    book(tally(main.map((m) => [m.id, 0, loops(min, setOf)])))
    cap = Math.round(min * (express ? 1 : cut)) * 60
  } else if (format === 'emom') {
    main = main.slice(0, 2)
    const min = ctx.time === 20 ? 10 : [10, 12, 16][size]
    rounds = Math.round((min * cut) / 2) * 2
    cap = rounds * 60
    book(tally(main.map((m) => [m.id, 0, Math.ceil(min / Math.max(1, main.length))])))
    nominal += min * 60 + 30
  } else if (peak) {
    // A Peak is fixed, so when it would overrun the time or a cap, the Coach assigns a smaller split.
    const need = (sp) => tally(main.map((m) => [m.id, m.fixed, splitRounds(peak, sp)]))
    const peakSec = (sp) => splitRounds(peak, sp) * main.reduce((a, m) => a + secs(m.id, m.fixed), 0)
    if (full) while (split !== 'base' && (!room(need(split)) || peakSec(split) > target * 60 * (size ? 0.4 : 0.5))) split = SPLITS[SPLITS.indexOf(split) - 1]
    if (isJourney) book(need(split))
    nominal += peakSec(split) + 30
    // An easier camp than planned: the time it frees stays free.
    if (nudge.camp < 0) split = SPLITS[Math.max(0, SPLITS.indexOf(split) + nudge.camp)]
    rounds = splitRounds(peak, split)
  } else {
    const paired = format === 'strength'
    const need = (n) => tally(main.map((m) => [m.id, 0, n]))
    rounds = ROUNDS[lvlN][size]
    while (rounds > 2 && (!room(need(rounds)) || blockSec(main, rounds, paired) > target * 60 * (ctx.time ? 0.8 : 0.52))) rounds--
    book(need(rounds))
    landed += main.reduce((a, m) => a + (LANDING.includes(m.id) ? setOf(m, true) * rounds : 0), 0)
    nominal += blockSec(main, rounds, paired)
  }
  const legDay = main.filter((m) => PATTERN[m.id] === 'squat').length >= 2

  // ---------- 2. Skill practice (once a week: try the next rung of a ladder) or a Tatva drill ----------
  let skill = null
  let drill = null
  let drillSteps = []
  const beforeDrill = nominal
  if (full) {
    // Practise the ladder closest to its next rung; rotate through the ladders on ties.
    const names = tpl.ladders
    const ready = (tr) => (profile.mastery?.[tr]?.clean || 0) + loadOf(profile, ladder[tr].st.ex)
    const turn = (tr) => (names.indexOf(tr) - week + 60) % names.length
    const open = names.filter((tr) => { const { st, frozen } = ladder[tr]; return st?.next && !frozen && fits(st.next) && !(lvlN === 1 && (EX[st.next].jump || unearned(st.next))) })
    if (day === 0 && week >= 1 && !light && (target >= 45 ? 4 : 3) <= nudge.before) for (const tree of open.sort((a, b) => ready(b) - ready(a) || turn(a) - turn(b))) {
      const ex = ladder[tree].st.next
      const e = EX[ex]
      const amt = rounded(e, e.type === 'time' ? e.base * 0.5 : e.base * 0.35)
      const n = target >= 45 ? 4 : 3
      const c = tally([[ex, amt, n]])
      if (!room(c)) continue
      book(c)
      skill = { tree, ex, amt, n }
      nominal += n * (secs(ex, amt) + 45)
      break
    }
    if (!skill || target >= 45) {
      // Level follows the athlete, rises in the second half of the journey, and steps down for short or
      // light sessions, after two very hard workouts in a row and when a ladder has dropped by two rungs.
      const low = tpl.ladders.some((tr) => sunk(tr) >= 2), worn = !light && tired(profile)
      const top = clamp(lvlN + (worn ? -1 : week >= tpl.weeks / 2 ? 1 : 0) - (skill && !worn ? 1 : 0) - (low ? 1 : 0), 1, target <= 30 ? 1 : 3)
      const jumps = main.some((m) => LANDING.includes(m.id))
      // A light week opens with the mobility drill in place of skill practice.
      const order = tpl.drills.map((_, k) => tpl.drills[(index + k) % tpl.drills.length])
      if (light && day === 0) order.unshift('jal')
      // First a drill without a move that is too far up; when every one has some, the easiest level.
      pick: for (const kind of [true, false]) for (const id of order) {
        if (id === 'agni' && (peak || entry.peak || legDay || jumps)) continue // no jumping ladder on leg, Peak or burpee days
        for (let lv = !kind ? 1 : light ? Math.max(1, top - 1) : top; lv >= 1; lv--) {
          const def = DRILLS[id].levels[lv - 1]
          const moves = def.ladder || def.steps.map((x) => x[0])
          if (moves.some(unearned) || (kind && moves.some(beyond))) continue
          const list = []
          const add = (raw, amt, r, rounds_, rst) => { const m = fixedMove([raw, amt]); if (m) list.push({ m, round: r, rounds: rounds_, rest: rst }) }
          if (def.ladder) for (let r = 1; r <= def.top; r++) def.ladder.forEach((mv, q) => add(mv, r * def.mult[q], r, def.top, q === def.ladder.length - 1 ? def.rest : 0))
          else { const x = light && def.x > 1 ? def.x - 1 : def.x; for (let r = 1; r <= x; r++) for (const [mv, amt, rst] of def.steps) add(mv, amt, r, x, rst) }
          const c = tally(list.map(({ m }) => [m.id, m.fixed, 1]))
          if (!list.length || !room(c) || (c.land && landed + c.land > nudge.land)) continue
          if ((skill?.n || 0) + list.filter((x) => EX[x.m.id].area !== 'mobility').length > nudge.before) continue
          book(c)
          drill = { id, level: lv }
          drillSteps = list
          nominal += list.reduce((a, x) => a + secs(x.m.id, x.m.fixed) + x.rest, 0)
          break pick
        }
      }
    }
  }

  // Light days have a shorter drill; the time it frees is left free, not filled with more sets.
  if (light) nominal = Math.max(nominal, beforeDrill + (size ? 360 : 210))

  // ---------- 3. Accessory pairs: the journey's other ladders first, then hinge, calf and easy push work ----------
  const pairs = []
  if (full) {
    const used = new Set(main.map((m) => m.id))
    // The ladder trained longest ago goes first.
    const at = (tr) => profile.mastery?.[tr]?.at || ''
    const turn = tpl.ladders.map((_, k) => tpl.ladders[(k + index) % tpl.ladders.length]).sort((a, b) => nudge.first.includes(b) - nudge.first.includes(a) || at(a).localeCompare(at(b)))
    const cands = unique([...turn.filter((tr) => ladder[tr].st && !ladder[tr].frozen && !(tr === 'legs' && legDay)).map((tr) => '@' + tr), 'calf_raise', 'bird_dog', 'glute_bridge', '@push-1', 'march', 'shadow_boxing'])
    // When nothing may get harder, no higher rung takes the place of the move that was planned.
    const above = (id) => TREE_OF[id] && nudge.top[id] == null && Object.keys(nudge.top).some((x) => TREE_OF[x] === TREE_OF[id] && TREES[TREE_OF[id]].steps.indexOf(x) < TREES[TREE_OF[id]].steps.indexOf(id))
    while (pairs.length < Math.min(PAIRS[lvlN][size], nudge.pairs)) {
      const left = target * 60 - nominal
      let block = null
      for (let n = 3; n >= 2 && !block; n--) {
        const ok = (m, also) => !used.has(m.id) && !above(m.id) && room(tally([...(also ? [[also.id, setOf(also, true), n]] : []), [m.id, setOf(m, true), n]]))
        const a = cands.find((m) => ok(m))
        const b = a && cands.find((m) => m !== a && !compete(a, m) && ok(m, a))
        if (b && blockSec([a, b], n, true) <= left) block = { moves: [a, b], n }
      }
      if (!block) break
      pairs.push(block)
      block.moves.forEach((m) => used.add(m.id))
      book(tally(block.moves.map((m) => [m.id, setOf(m, true), block.n])))
      nominal += blockSec(block.moves, block.n, true)
    }
  }
  if (nudge.sets && !(light && nudge.sets > 0)) { // a light day never gets more
    if (format === 'strength' || format === 'intervals') rounds = Math.max(1, rounds + nudge.sets)
    else if (format === 'emom') { rounds = Math.max(4, rounds + 2 * nudge.sets); cap = rounds * 60 }
  }
  // A light day keeps the moves and most of the reps, and removes about 40% of the hard sets (less on
  // the later days of coming back).
  if (light && (format === 'strength' || format === 'intervals')) {
    const all = rounds * main.length + pairs.reduce((a, p) => a + p.n * 2, 0)
    rounds = Math.max(2, Math.round(rounds * cut))
    let keep = Math.round(all * cut) - rounds * main.length
    for (const p of pairs) { p.n = clamp(Math.round(keep / 2), 0, Math.max(1, p.n - 1)); keep -= p.n * 2 }
  } else if (light) {
    let keep = Math.round(pairs.reduce((a, p) => a + p.n, 0) * cut)
    for (const p of pairs) { p.n = clamp(keep, 0, Math.max(1, p.n - 1)); keep -= p.n }
  }
  const blocks = pairs.filter((p) => p.n > 0)

  // ---------- 4. Write out the steps ----------
  const steps = []
  let jumps = 0
  const push = (m, section, extra = {}) => {
    let { id } = m
    let amt = extra.amount ?? m.fixed ?? setOf(m)
    // Once the day's landings are used up, the jump comes out of the move.
    if (LANDING.includes(id) && isJourney) {
      if (jumps + amt > Math.min(landCap * (light && !ctx.soft ? 0.5 : 1), nudge.land) && !extra.timed) { id = resolve(id, { ...ctx, quiet: true }); if (!id) return null; amt = rounded(EX[id], amt * 0.8) }
      else jumps += amt
    }
    const st = { ex: id, type: EX[id].type, section, rest: 0, swapped: id !== m.wanted ? m.wanted : null, tree: onRung(id) ? TREE_OF[id] : null, ...extra, amount: amt }
    steps.push(st)
    return st
  }
  const secOf = (list) => list.reduce((a, x) => a + (x.type === 'emom' ? 60 : stepSeconds(x)) + x.rest, 0)

  const wp = warmPlan(ctx.time ? 'short' : target >= 45 ? 'long' : 'mid', tpl.jacks)
  const warmAdd = (raw, amt) => { const id = REHEARSE.includes(raw) && !fits(raw) ? null : resolve(raw, ctx); if (id && !steps.some((x) => x.ex === id)) push({ id, wanted: raw }, 'warm', { amount: id === raw ? amt : rounded(EX[id], EX[id].base), rest: 5 }) }
  wp.list.forEach(([id, amt]) => warmAdd(id, amt))
  for (const [id, amt] of [['knee_drive', 20], ['calf_raise', 16], ['step_jacks', 30], ['overhead_stretch', 30], ['cat_cow', 40], ['breathing', 40]]) if (secOf(steps) < wp.min) warmAdd(id, amt)

  if (skill) {
    for (let r = 1; r <= skill.n; r++) push({ id: skill.ex, wanted: skill.ex }, 'skill', { amount: stepped(skill.ex, skill.amt, nudge.drill), round: r, rounds: skill.n, rest: r < skill.n ? 45 : 20 })
    skill = { tree: skill.tree, ex: skill.ex }
  }
  drillSteps.forEach(({ m, round, rounds: of, rest: rst }, k) => push(m, 'drill', { ...(nudge.drill && EX[m.id].area !== 'mobility' && { amount: stepped(m.id, m.fixed, nudge.drill) }), round, rounds: of, rest: k === drillSteps.length - 1 ? 30 : rst }))

  const paired = (moves, n, no) => {
    for (let r = 1; r <= n; r++) for (const p of pairUp(moves)) p.forEach((m, k) => push(m, 'core', { round: r, rounds: n, block: no, rest: k < p.length - 1 ? CHANGE : rest, hard: k === p.length - 1 }))
  }
  if (format === 'amrap') {
    for (const m of main) push(m, 'core', { loop: true, round: 1, rounds: 1, block: 1 })
  } else if (format === 'emom') {
    for (let k = 0; k < rounds && main.length; k++) {
      const m = main[k % main.length]
      const e = EX[m.id]
      const amt = usual(m)
      // About 35 seconds of work inside each minute; the rest of the minute is rest.
      const lim = Math.floor(40 / (e.spr * Math.max(1, profile.tempo?.[m.id] || 1)))
      const most = ALTERNATING.includes(e.id) ? lim - (lim % 2) : lim
      const reps = e.type === 'time' ? null : Math.min(bounded(m.id, stepped(m.id, Math.min(rounded(e, amt * 0.75), most), nudge.step)), most)
      steps.push({ ex: m.id, type: 'emom', amount: 60, reps, hold: e.type === 'time' ? clamp(bounded(m.id, stepped(m.id, clamp(amt, 15, 40), nudge.step)), 15, 40) : null, section: 'core', block: 1, rest: 0, round: k + 1, rounds, swapped: null, tree: onRung(m.id) ? TREE_OF[m.id] : null })
    }
  } else if (peak) {
    for (let r = 1; r <= rounds; r++) for (const m of main) push(m, 'core', { round: r, rounds, block: 1, timed: true })
  } else if (format === 'strength') paired(main, rounds, 1)
  else for (let r = 1; r <= rounds; r++) main.forEach((m, k) => push(m, 'core', { round: r, rounds, block: 1, rest: k < main.length - 1 ? 10 : rest, hard: k === main.length - 1 }))
  const firstBlock = steps.filter((x) => x.section === 'core' && x.block === 1)
  if (blocks.length && firstBlock.length && !firstBlock[0].loop) firstBlock[firstBlock.length - 1].rest = Math.max(60, firstBlock[firstBlock.length - 1].rest)
  blocks.forEach((b, k) => paired(b.moves, b.n, k + 2))

  // ---------- 5. Cool-down, with spare time going to rest and mobility ----------
  const cool = []
  const coolAdd = (raw) => { const id = resolve(raw, ctx); if (id && EX[id].type === 'time' && EX[id].area === 'mobility' && !cool.includes(id)) cool.push(id) }
  coolList.forEach(coolAdd)
  for (const id of ['overhead_stretch', 'breathing', 'child_pose', 'downdog', 'forward_fold']) if (cool.length < (ctx.time ? 2 : 3)) coolAdd(id)
  // From here on the clock is the real one: with the time to get ready, to change over and to finish a
  // set, at this person's own pace.
  const sum = (list) => list.reduce((a, x) => a + x, 0)
  const lasts = (list) => READY + (format === 'amrap' ? cap : 0) + sum(stepTimes(list, profile.tempo))
  const lastCore = steps[steps.length - 1]
  if (lastCore?.section === 'core' && !lastCore.loop) lastCore.rest = lastCore.type === 'emom' ? 15 : Math.min(30, Math.max(15, lastCore.rest))
  const used = () => lasts([...steps, ...cool.map((id) => ({ ex: id, type: 'time', section: 'cool', amount: rounded(EX[id], EX[id].base), rest: 5 }))])
  const spare = () => target * 60 - used()
  // Circuits keep their rest: they are meant to keep the heart rate up.
  const between = steps.filter((x) => x.hard && x !== lastCore && !(format === 'intervals' && x.block === 1))
  let pairRest = rest
  const setRest = (v) => { pairRest = v; for (const x of between) x.rest = v }
  if (full && !light) {
    while (pairRest < 90 && between.length && spare() > between.length * 15 + 60) setRest(pairRest + 15)
    for (const id of ['cat_cow', 'child_pose', 'downdog', 'cobra', 'forward_fold']) if (spare() > 90 && cool.length < 10) coolAdd(id)
  }
  // Too long: rest gives first, then the cool-down, down to three stretches (two on a shortened day). If
  // it is still over, as reps have grown for weeks, the sets stay but those that are not on a ladder get
  // a little shorter, and those on a last rung go back towards its goal. A shortened day keeps its promise to the minute.
  const fit = full || (isJourney && !!ctx.time)
  const slack = ctx.time ? 0 : -60
  while (fit && pairRest > 60 && between.length && spare() < slack) setRest(Math.max(60, pairRest - 5))
  while (fit && spare() < slack && cool.length > (ctx.time ? 2 : 3)) cool.splice(0, 1)
  const flex = steps.filter((x) => x.section === 'core' && !(x.tree && x.amount <= goalOf(x.ex)) && !x.timed && !x.loop && x.type !== 'emom').map((x) => [x, x.amount])
  for (let r = 0.95; fit && flex.length && spare() < (ctx.time ? 0 : -180) && r > 0.49; r -= 0.05) for (const [x, amt] of flex) x.amount = bounded(x.ex, Math.max(x.tree ? goalOf(x.ex) : 0, rounded(EX[x.ex], amt * r)))
  while (fit && ctx.time && format === 'amrap' && spare() < 0 && cap > 360) cap -= 60
  // Breathing always comes last.
  cool.sort((a, b) => (a === 'breathing') - (b === 'breathing'))
  for (const id of cool) push({ id, wanted: id }, 'cool', { amount: rounded(EX[id], EX[id].base), rest: 5 })
  if (steps.length) steps[steps.length - 1].rest = 0
  for (const x of steps) delete x.hard

  // Estimates. work: seconds of hard work, without stretches and pauses.
  const loop = steps.filter((x) => x.loop)
  const hard = (x) => !x.loop && !['warm', 'cool'].includes(x.section) && EX[x.ex].area !== 'mobility'
  const work = Math.round(sum(steps.filter(hard).map((x) => (x.type === 'emom' ? (x.reps ? x.reps * EX[x.ex].spr : x.hold) : stepSeconds(x)))) + (loop.length ? cap * 0.85 : 0))
  const kg = profile.kg || 65
  const kc = (sec, met) => (sec / 60) * met * 3.5 * kg / 200
  const seconds = Math.round(lasts(steps))
  let kcal = 0
  for (const st of steps) {
    if (st.loop) continue
    const work = st.type === 'emom' ? (st.reps ? st.reps * EX[st.ex].spr : st.hold) : stepSeconds(st)
    kcal += kc(work, EX[st.ex].met)
  }
  if (format === 'amrap') {
    kcal += kc(cap * 0.85, loop.reduce((a, x) => a + EX[x.ex].met, 0) / Math.max(1, loop.length))
  }
  // What the feedback needs: the ladders trained in the workout itself, and the most any set asked of each rung.
  const core = steps.filter((x) => x.section === 'core' && x.tree)
  const plan = {}
  for (const x of steps) if (x.tree && x.type !== 'emom' && x.section !== 'warm' && x.section !== 'cool') plan[x.ex] = Math.max(plan[x.ex] || 0, x.amount)
  return {
    title: peak ? peak.name : src.name, format, cap, rounds, rest: format === 'intervals' ? rest : pairRest, steps, skill, drill, accessory: blocks.length, target, landed: jumps, phase: phase?.key || null, light, back: light === 'comeback' ? back.nth + 1 : 0, work, quiet,
    benchmark: isBench ? peak.id : null, peakId: peak ? peak.id : null, split: peak ? split : null,
    forTime: format === 'fortime', week: week + 1, day: day + 1, trees: [...new Set(core.map((x) => x.tree))], plan, seconds,
    rules: { quiet: ctx.quiet, tight: ctx.tight, avoid: ctx.avoid },
    canShorten: isJourney, hasJumps: steps.some((x) => EX[x.ex].jump || (x.swapped && EX[x.swapped].jump)),
    tempo: profile.tempo, minutes: Math.max(1, Math.round(seconds / 60)), kcal: Math.round(kcal), kcalPerSec: kcal / Math.max(1, seconds),
  }
}

// A session already under way when a move or body part goes on hold (pain flagged on another phone).
// Steps from `from` on, and an AMRAP loop that is still running, get the same substitute the Coach
// would plan, or are left out (`off`, so the others keep their place). `busy` is the step being done
// right now. Returns the session, the same one when nothing changes, and [{ ex, to }].
export function applyHolds(session, from, profile, date = today(), busy = -1) {
  const { skip } = contextFor(profile, {}, {}, date)
  const parts = activeAvoids(profile, date)
  const rules = session.rules || { quiet: session.quiet, tight: false, avoid: [] }
  const ctx = { ...rules, skip, avoid: [...rules.avoid, ...parts] }
  const looping = from <= session.steps.findLastIndex((x) => x.loop)
  const steps = [...session.steps]
  const changes = new Map()
  session.steps.forEach((s, n) => {
    if (n === busy || s.off || !(n >= from || (s.loop && looping))) return
    if (!skip.includes(s.ex) && !EX[s.ex].stress.some((part) => parts.includes(part))) return
    let to = resolve(s.ex, ctx)
    // Two moves with the same substitute in one round: it is done once.
    if (to && steps.some((x, k) => k !== n && !x.off && x.ex === to && x.section === s.section && x.block === s.block && x.round === s.round)) to = null
    if (!changes.get(s.ex)) changes.set(s.ex, to)
    if (!to) { steps[n] = { ...s, off: true }; return }
    const e = EX[to]
    const amt = amount(e, (s.type === 'emom' ? s.reps ?? s.hold : s.amount) / EX[s.ex].base)
    const size = s.type !== 'emom' ? { type: e.type, amount: amt }
      : e.type === 'time' ? { reps: null, hold: clamp(amt, 15, 40) } : { reps: Math.min(amt, 2 * Math.floor(20 / e.spr)), hold: null }
    steps[n] = { ...s, ...size, ex: to, swapped: s.ex, tree: null, held: true }
  })
  return changes.size ? { session: { ...session, steps }, changes: [...changes].map(([ex, to]) => ({ ex, to })) } : { session, changes: [] }
}

const RPE_DELTA = { 1: 1.15, 2: 1.08, 3: 1.02, 4: 0.95, 5: 0.85 }
const TECH_DELTA = { 1: 1, 2: 0.95, 3: 0.8 }
const PAIN_WEEKS = 4
const HARD_WEEKS = 2
const REST_DAYS = 2 // a ladder earns credit at most every second day (coach's judgement: time to recover)
const MAX_UPS = 2 // ladders that may move up after one workout (coach's judgement)

// The main moves of a session (not warm-up or cool-down), once each: what the athlete can rate.
export function mainMoves(session) {
  const seen = new Set()
  return session.steps.filter((x) => !x.off && !['warm', 'cool'].includes(x.section) && !seen.has(x.ex) && seen.add(x.ex)).map((x) => ({ ex: x.ex, tree: x.tree || null, ...(x.section === 'core' && (x.block || 1) === 1 && { main: true }) }))
}

// Totals from the sets actually done: every rep, the largest set and the number of sets of each main move,
// and the hard landings they come to (see impactOf).
// sets: [{ ex, n, main, time }] where time marks a hold in seconds.
export function tallySets(sets) {
  const done = {}, count = {}
  let reps = 0, land = 0
  for (const s of sets) {
    if (!s.time) reps += s.n
    if (s.main) land += impactOf(s.ex, s.n)
    if (s.main && !s.emom && s.n > 0) { done[s.ex] = Math.max(done[s.ex] || 0, s.n); count[s.ex] = (count[s.ex] || 0) + 1 }
  }
  return { reps, done, sets: count, land: Math.round(land) }
}

// Where each ladder stands for this person: the rung they train, its goal, best clean set, clean
// workouts at the goal, and why it is not moving if it is not. `journey` marks the ones it trains.
export function ladderStatus(profile, journey = null, date = today()) {
  const quiet = !!(profile.quiet || journey?.quiet)
  return Object.fromEntries(Object.entries(TREES).map(([tr, t]) => {
    const st = standing(profile, tr, quiet)
    const tier = st ? st.k : tiersOf(profile)[tr]
    const ex = t.steps[tier]
    const m = profile.mastery?.[tr]
    return [tr, {
      tier, ex, goal: t.goals[tier], best: profile.best?.[ex] || 0, clean: m && (!m.ex || m.ex === ex) ? m.clean || 0 : 0, next: st?.next || null,
      top: tier === t.steps.length - 1, blocked: !st, frozen: frozenUntil(profile, tr, date, quiet), trained: !journey?.ladders || journey.ladders.includes(tr),
    }]
  }))
}

// The most a move was done for, in one clean set, in the last weeks. Nothing from before it was marked.
function recentClean(profile, ex, date) {
  let best = 0
  for (const h of (profile.history || []).slice(-40).reverse()) {
    if (dayDiff(h.date, date) > RECENT || h.flags?.some((f) => f.ex === ex)) break
    if (h.tech === 1 && h.rpe <= 3) best = Math.max(best, h.done?.[ex] || 0)
  }
  return best
}

// Post-workout calibration. Mutates the profile and returns what changed, for the recap.
// moves: [{ ex, how: 'hard' | 'pain', part }] for the moves the athlete flagged; part is where it hurt.
// done: { exerciseId: largest amount completed in one set } for the main part of the workout.
//
// Pain: nothing progresses. The move, and everything that loads the part, is out for four weeks and
// its ladder is frozen for as long.
// Ladders: a clean exposure (strict form, effort 3 or less, at least what was asked) adds a little to
// the load. A hard one holds it, a second in a row lowers it, a very hard one lowers it at once. The
// rung moves up after LADDER_CLEAN clean workouts at its goal, at most once in LADDER_GAP days.
export function applyFeedback(profile, session, rpe, tech, moves = [], done = {}, date = today(), now = Date.now()) {
  const pain = moves.some((m) => m.how === 'pain')
  const light = !!session.light
  const before = profile.volume || 1
  const raw = clamp((RPE_DELTA[rpe] || 1) * (TECH_DELTA[tech] || 1), 0.7, 1.3)
  // A light day feeling light is the point of it, and nothing grows on form that slipped.
  const delta = pain || light || tech > 1 ? Math.min(1, raw) : raw
  profile.volume = clamp(before * delta, 0.5, 2)
  const restBefore = profile.rest || 75
  profile.rest = rpe >= 4 || tech === 3 ? 90 : rpe <= 2 && tech === 1 ? 60 : 75
  if (moves.length) profile.rest = Math.max(restBefore, profile.rest)
  const quiet = session.quiet ?? !!profile.quiet
  const tiers = tiersOf(profile)
  profile.tiers = tiers
  const mastery = JSON.parse(JSON.stringify(profile.mastery || {}))
  const best = { ...(profile.best || {}) }
  loadHolds(profile)
  profile.loads = { ...(profile.loads || {}) }
  profile.moved = { ...(profile.moved || {}) } // date of each ladder's last promotion
  profile.ups = { ...(profile.ups || {}) } // the latest promotions, [time, rung before], so they can be taken back
  const { loads } = profile
  const promoted = []
  const regressed = []
  const swapped = []
  const progress = []
  const amounts = [] // what changes in each ladder's next set
  const clean = tech === 1 && rpe <= 3
  const veryHard = tech === 3 || rpe === 5
  const flagged = new Set()
  const down = (tr, k) => {
    mastery[tr] = { clean: 0 }
    const from = TREES[tr].steps[k]
    loads[from] = START_LOAD
    if (k <= 0) { loads[from] = MIN_LOAD; return }
    tiers[tr] = k - 1
    const ex = standing(profile, tr, quiet)?.ex || TREES[tr].steps[k - 1]
    loads[ex] = Math.min(loads[ex] ?? 1, EASIER_LOAD)
    regressed.push({ tree: tr, ex })
  }

  for (const m of moves) {
    const tr = TREE_OF[m.ex]
    const k = tr ? TREES[tr].steps.indexOf(m.ex) : -1
    if (m.how === 'pain') {
      const until = plusDays(date, PAIN_WEEKS * 7)
      setHold(profile, 'ex', m.ex, until, true, now)
      if (m.part && m.part !== 'other') setHold(profile, 'part', m.part, until, true, now)
      if (tr) {
        flagged.add(tr)
        mastery[tr] = { clean: 0 }
        const st = standing(profile, tr, quiet)
        for (const id of [m.ex, st?.ex]) if (id) loads[id] = Math.min(loadOf(profile, id), START_LOAD) // starts light when it comes back
      }
      swapped.push({ ex: m.ex, how: 'pain', part: m.part && m.part !== 'other' ? m.part : null, weeks: PAIN_WEEKS, until })
    } else if (m.how === 'hard') {
      if (tr && k <= tiers[tr]) {
        if (!flagged.has(tr)) { flagged.add(tr); down(tr, k) }
        // Workouts and drills also ask for some ladder moves by name: those get the easier one as well.
        if (k > 0) setHold(profile, 'ex', m.ex, plusDays(date, HARD_WEEKS * 7), false, now)
      } else {
        setHold(profile, 'ex', m.ex, plusDays(date, HARD_WEEKS * 7), false, now)
        swapped.push({ ex: m.ex, how: 'hard', weeks: HARD_WEEKS, until: plusDays(date, HARD_WEEKS * 7) })
      }
    }
  }
  const ctx = contextFor(profile, {}, { quiet }, date)
  for (const x of swapped) x.to = resolve(EX[x.ex]?.sub, ctx)

  const hurt = new Set(moves.filter((m) => m.how === 'pain').map((m) => m.ex))
  if (clean) for (const [ex, amt] of Object.entries(done)) if (!hurt.has(ex)) best[ex] = Math.max(best[ex] || 0, amt)

  const ups = []
  for (const [tr, t] of Object.entries(TREES)) {
    const st = standing(profile, tr, quiet)
    if (!st || flagged.has(tr) || frozenUntil(profile, tr, date, quiet)) continue
    const cur = st.ex
    if (done[cur] == null && !(session.trees || []).includes(tr)) continue
    const was = loadOf(profile, cur)
    const asked = ladderSet(cur, was)
    // A fixed recipe (a Peak, a drill) can ask for more than the ladder does. Doing what it says is a
    // clean exposure; only reps the athlete entered themselves count for more than that.
    const did = done[cur] === session.plan?.[cur] ? Math.min(done[cur], asked) : done[cur]
    const m = mastery[tr] && (!mastery[tr].ex || mastery[tr].ex === cur) ? { hard: 0, ...mastery[tr], ex: cur } : { clean: 0, hard: 0, ex: cur }
    const full = done[cur] >= asked
    // Fewer reps than asked, when the ladder's own set was asked for, counts as a hard exposure.
    const short = done[cur] != null && !full && session.plan?.[cur] >= asked
    if (veryHard) {
      m.hard = 0
      if (was - 0.15 < MIN_LOAD) { down(tr, st.k); continue }
      loads[cur] = round2(was - 0.15)
    } else if (!clean || short) {
      m.hard += 1
      if (m.hard >= 2) { loads[cur] = round2(Math.max(MIN_LOAD, was - 0.1)); m.hard = 0 }
    } else if (full && !pain && !light) {
      m.hard = 0
      if (m.at && dayDiff(m.at, date) < REST_DAYS) { mastery[tr] = m; continue }
      m.at = date
      // Past the goal only on the last rung, and only when it felt light.
      const more = Math.max(was + LOAD_STEP * (rpe <= 2 ? 2 : 1), Math.min(did / st.goal, was + 0.2))
      loads[cur] = round2(Math.max(was, Math.min(st.next || rpe > 2 ? 1 : TOP_LOAD, more)))
      if (did >= st.goal) {
        m.clean = Math.min(LADDER_CLEAN, (m.clean || 0) + 1)
        m.got = [...(m.got || []), now].slice(-m.clean) // when each was earned
        const waited = !profile.moved[tr] || dayDiff(profile.moved[tr], date) >= LADDER_GAP
        // Something else was too hard today: moving up waits for the next clean workout.
        if (m.clean >= LADDER_CLEAN && st.next && waited && !moves.length) ups.push({ tr, st, last: profile.moved[tr] || '' })
        if (st.next) progress.push({ tree: tr, ex: cur, clean: m.clean, need: LADDER_CLEAN })
      }
    }
    mastery[tr] = m
    if (ladderSet(cur, loadOf(profile, cur)) !== asked) amounts.push({ ex: cur, from: asked, to: ladderSet(cur, loadOf(profile, cur)) })
  }
  // The ladders that have waited longest go first; the others follow after their next clean workout.
  for (const { tr, st } of ups.sort((a, b) => a.last.localeCompare(b.last)).slice(0, MAX_UPS)) {
    profile.ups[tr] = [...(profile.ups[tr] || []), [now, tiers[tr]]].slice(-4)
    tiers[tr] = st.nextK
    mastery[tr] = { clean: 0 }
    profile.moved[tr] = date
    // Someone who already does this move well in other workouts does not go back to a beginner's set.
    const up = standing(profile, tr, quiet)
    loads[st.next] = round2(Math.max(Math.min(loads[st.next] ?? START_LOAD, START_LOAD), Math.min(up?.next ? 1 : TOP_LOAD, (CARRY * recentClean(profile, st.next, date)) / goalOf(st.next))))
    promoted.push({ tree: tr, ex: st.next })
    progress.splice(progress.findIndex((x) => x.tree === tr), 1)
    const a = amounts.findIndex((x) => x.ex === st.ex)
    if (a >= 0) amounts.splice(a, 1)
  }
  profile.mastery = mastery
  profile.best = best
  // An earlier version of the app on a second phone still reads this.
  const msg = pain ? 'fb_pain' : regressed.length ? 'fb_regress' : veryHard ? 'fb_ease' : light && clean ? 'fb_light' : tech >= 2 || rpe >= 4 ? 'fb_down' : rpe <= 2 ? 'fb_up' : 'fb_sweet'
  const change = Math.round((profile.volume / before - 1) * 100)
  return { delta, msg, pain, promoted, regressed, swapped, progress, amounts, rest: profile.rest, restBefore, change }
}

// Two phones met: this coaching state was built without knowing that something hurt (`news`, from
// joinHolds). Takes back what the ladders on hold were given after that moment: promotions, clean
// workouts and, on the ladder of the move that hurt, the higher load.
export function takeBack(profile, news) {
  const dayOf = (t) => fmtDate(new Date(t))
  const pain = news.filter((h) => h.hurt)
  const during = (h, at) => h.at <= at && dayOf(at) <= h.until
  for (const [tr, t] of Object.entries(TREES)) {
    const stops = (h, rung) => (h.kind === 'ex' ? TREE_OF[h.key] === tr : !!rung && EX[rung].stress.includes(h.key))
    const m = profile.mastery?.[tr]
    const ups = profile.ups?.[tr] || []
    const k = ups.findIndex(([at, from]) => pain.some((h) => during(h, at) && stops(h, t.steps[from])))
    const now = profile.tiers?.[tr] ?? 0
    // An earlier version kept only the day of the last promotion.
    const old = !ups.length && now > 0 && profile.moved?.[tr] && pain.some((h) => dayOf(h.at) < profile.moved[tr] && profile.moved[tr] <= h.until && stops(h, t.steps[now - 1]))
    if (k >= 0 || old) {
      profile.tiers = { ...profile.tiers, [tr]: Math.min(now, k >= 0 ? ups[k][1] : now - 1) }
      profile.mastery = { ...profile.mastery, [tr]: { clean: 0 } }
      profile.ups = { ...profile.ups, [tr]: ups.slice(0, Math.max(0, k)) }
      const { [tr]: _, ...moved } = profile.moved || {}
      profile.moved = k > 0 ? { ...moved, [tr]: dayOf(ups[k - 1][0]) } : moved
    } else if (m?.clean) {
      const hits = pain.filter((h) => stops(h, m.ex || t.steps[now]))
      const got = (m.got || []).filter((at) => !hits.some((h) => during(h, at)))
      const clean = m.got ? got.length : hits.some((h) => dayOf(h.at) <= m.at && m.at <= h.until) ? 0 : m.clean
      if (clean !== m.clean) profile.mastery = { ...profile.mastery, [tr]: { ...m, clean, ...(m.got && { got }) } }
    }
    const own = pain.filter((h) => h.kind === 'ex' && TREE_OF[h.key] === tr && !(m?.at > h.until))
    if (own.length) {
      profile.mastery = { ...profile.mastery, [tr]: { clean: 0 } }
      profile.loads = { ...profile.loads }
      for (const id of [...own.map((h) => h.key), standing(profile, tr)?.ex]) if (id) profile.loads[id] = Math.min(loadOf(profile, id), START_LOAD)
    }
  }
}

export { JMAP }
