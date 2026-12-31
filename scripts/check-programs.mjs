// The training gate: generates every session for every kind of athlete and checks it against
// docs/TRAINING-STANDARDS.md. Exits non-zero on any violation. Usage: node scripts/check-programs.mjs
import fs from 'node:fs'
import { JOURNEYS, PEAKS, SPLITS, DRILLS, splitRounds, phaseOf, recommend, JMAP } from '../src/data/journeys.js'
import { EX, EXERCISES, TREES, LADDER_CLEAN, START_TIERS } from '../src/data/exercises.js'
import * as plan from '../src/lib/plan.js'
import { rateWorkout } from '../src/lib/nextdiff.js'
import { planWeek } from '../src/lib/week.js'
const { buildSession, totalSessions, applyFeedback, tiersOf } = plan

const fails = new Map()
const fail = (rule, where) => { if (!fails.has(rule)) fails.set(rule, []); fails.get(rule).push(where) }
let n = 0

// ---------- helpers, written apart from the engine so they check it rather than repeat it ----------
const PATTERN = {
  squat: ['chair_sit_stand', 'squat', 'lunge', 'jump_squat', 'cossack_squat', 'pistol_squat', 'tempo_squat', 'hindu_squat', 'split_squat', 'wall_sit'],
  hinge: ['glute_bridge', 'hamstring_walkout', 'superman', 'bird_dog'],
  push: ['wall_pushup', 'incline_pushup', 'knee_pushup', 'pushup', 'diamond_pushup', 'decline_pushup', 'pike_pushup', 'hindu_pushup', 'shoulder_taps'],
  core: ['crunch', 'leg_raise', 'plank', 'jackknife', 'hollow_hold', 'v_up'],
}
const patternOf = (id) => Object.keys(PATTERN).find((k) => PATTERN[k].includes(id)) || null
const ALTERNATING = ['lunge', 'cossack_squat', 'pistol_squat', 'split_squat', 'knee_drive', 'shoulder_taps', 'bird_dog']
const LANDING = ['burpee', 'jump_squat']
const LANDING_CAP = { beginner: 20, inter: 60, advanced: 100 }
const SET_CAP = { beginner: 8, inter: 10, advanced: 12 }
const LEVELS = ['beginner', 'inter', 'advanced']
const secs = (x) => (x.type === 'reps' ? x.amount * EX[x.ex].spr : x.amount)
const inMain = (x) => !['warm', 'cool'].includes(x.section)
// Repeats of a step: an AMRAP loop runs as many times as its clock allows.
const repeats = (s, x) => { if (!x.loop) return 1; const loop = s.steps.filter((y) => y.loop).reduce((a, y) => a + secs(y), 0); return Math.ceil((s.cap * 0.85) / Math.max(60, loop)) }
const setsBy = (s) => { const c = { squat: 0, hinge: 0, push: 0, core: 0 }; for (const x of s.steps) { const k = patternOf(x.ex); if (inMain(x) && k) c[k] += repeats(s, x) } return c }
const hardSets = (s) => Object.values(setsBy(s)).reduce((a, b) => a + b, 0)
const landings = (s) => s.steps.filter((x) => LANDING.includes(x.ex) && inMain(x)).reduce((a, x) => a + (x.type === 'emom' ? x.reps : x.amount) * repeats(s, x), 0)
const hardWork = (s) => Math.round(s.steps.filter((x) => inMain(x) && !x.loop && EX[x.ex].area !== 'mobility').reduce((a, x) => a + (x.type === 'emom' ? (x.reps ? x.reps * EX[x.ex].spr : x.hold) : secs(x)), 0) + (s.steps.some((x) => x.loop) ? s.cap * 0.85 : 0))
const addDays = (str, k) => { const [y, m, d] = str.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10) }
const treeOf = (id) => Object.keys(TREES).find((tr) => TREES[tr].steps.includes(id)) || null
const athlete = (o = {}) => ({ level: 'beginner', days: 3, limits: [], volume: 1, rest: 75, length: 30, ...o })

// Trains a whole journey (or `weeks` of it) on the calendar and records what happened.
const DAYS = plan.TRAIN_DAYS
function train(jid, o, { weeks, rate = () => [3, 1], date = '2027-01-04' } = {}) {
  const j = JMAP[jid]; const p = athlete(o); const total = Math.min(totalSessions(j, p), (weeks || j.weeks) * p.days)
  const log = { p, promoted: [], reached: new Set(), sessions: [], start: tiersOf(p) }
  for (let i = 0; i < total; i++) {
    const when = addDays(date, Math.floor(i / p.days) * 7 + DAYS[p.days][i % p.days]); const week = Math.floor(i / p.days) + 1
    const s = buildSession(j, i, p, {}, { date: when }); n++
    const done = {}
    for (const x of s.steps) if (inMain(x) && x.type !== 'emom') done[x.ex] = Math.max(done[x.ex] || 0, x.amount)
    for (const tr of Object.keys(TREES)) TREES[tr].steps.forEach((id, k) => { if (done[id] >= TREES[tr].goals[k] && k >= Math.min(tiersOf(p)[tr], log.start[tr])) log.reached.add(tr) })
    const [r, t] = rate(i)
    const before = structuredClone(p)
    const f = applyFeedback(p, s, r, t, [], done, when)
    for (const u of f.promoted) log.promoted.push({ ...u, week, date: when, i })
    log.sessions.push({ s, f, before, when, week, done })
  }
  return log
}
const line = (log) => log.promoted.map((u) => `w${u.week} ${u.ex}`).join(', ') || 'none'

// ---------- Data integrity ----------
for (const e of EXERCISES) for (const k of ['quiet', 'tight', 'sub']) if (e[k] && !EX[e[k]]) fail('exercise reference exists', `${e.id}.${k}`)
if (EXERCISES.length !== 50) fail('the library has 50 exercises', EXERCISES.length)
for (const t of Object.values(TREES)) {
  for (const id of t.steps) if (!EX[id]) fail('ladder move exists', id)
  if (t.goals.length !== t.steps.length) fail('every rung has a goal', t.name.en)
  t.steps.forEach((id, k) => { if (EX[id] && !(t.goals[k] > EX[id].base)) fail('a rung goal is above its starting amount', id) })
}
for (const p of PEAKS) { for (const [id] of p.items) if (!EX[id]) fail('peak move exists', `${p.id}:${id}`); const r = SPLITS.map((s) => splitRounds(p, s)); if (!(r[0] < r[1] && r[1] < r[2])) fail('splits increase', `${p.id} ${r}`) }
for (const [id, d] of Object.entries(DRILLS)) if (d.levels.length !== 3) fail('drill has 3 levels', id)
for (const j of JOURNEYS) { const ph = Array.from({ length: j.weeks }, (_, w) => phaseOf(w, j.weeks).key); if (ph[0] !== 'calibrate' || ph[j.weeks - 2] !== 'deload' || ph[j.weeks - 1] !== 'peak') fail('phases: calibrate first, deload before peak', j.id) }
for (const id of ['sprawl', 'knee_pushup', 'chair_sit_stand', 'bird_dog', 'cat_cow', 'child_pose']) if (!EX[id].stress.includes('knees')) fail('moves that bend or kneel on the knees are tagged', id)
for (const t of Object.values(TREES)) t.steps.forEach((id, k) => { if (ALTERNATING.includes(id) && t.goals[k] % 2) fail('one-sided moves get even numbers', `${id} goal ${t.goals[k]}`) })

// ---------- Every session, every athlete ----------
const RANGE = { 30: [20, 34], 45: [32, 49], 60: [39, 65] }
const ADAPTS = [{}, { quiet: true }, { tight: true }, { time: 20 }, { time: 15 }, { sore: ['knees'] }, { sore: ['wrists', 'shoulders'] }, { sore: ['back'] }, { quiet: true, tight: true, time: 15, sore: ['knees', 'back', 'shoulders', 'wrists'] }]
const long60 = []
const NOT_YET = ['hindu_pushup', 'burpee', 'jump_squat']
for (const j of JOURNEYS) for (const level of LEVELS) for (const length of [30, 45, 60]) for (const days of [2, 4, 6]) {
  const p = athlete({ level, days, length })
  const total = totalSessions(j, p)
  for (const adapt of ADAPTS) for (let i = 0; i < total; i++) {
    const s = buildSession(j, i, p, adapt); n++
    const at = `${j.id} ${level} L${length} d${days} ${JSON.stringify(adapt)} #${i}`
    const sec = (name) => s.steps.filter((x) => x.section === name)
    const main = s.steps.filter((x) => x.section === 'core' && (x.block || 1) === 1)
    const bench = i === 0 || i === total - 1
    const deload = s.phase === 'deload'
    const has = (id) => s.steps.some((x) => x.ex === id)
    if (bench !== !!s.benchmark) fail('first and last session are the benchmark', at)
    if (new Set(main.map((x) => x.ex)).size < 3 && s.format !== 'emom') fail('main workout has 3+ moves', at)
    if (sec('warm').length < (adapt.time ? 1 : 3)) fail('warm-up present', at)
    if (sec('cool').length < (adapt.time ? 1 : 3)) fail('cool-down present', at)
    if (adapt.quiet && s.steps.some((x) => EX[x.ex].jump)) fail('quiet mode has no jumps', at)
    if (adapt.tight && s.steps.some((x) => EX[x.ex].wide)) fail('small space has no wide moves', at)
    if (adapt.sore && s.steps.some((x) => EX[x.ex].stress.some((t) => adapt.sore.includes(t)))) fail('sore part is not loaded', at)
    if (s.steps.some((x) => (x.type === 'reps' && x.amount > 60) || (x.type === 'time' && x.amount > 90 && x.ex !== 'breathing'))) fail('no set over 60 reps or 90s', at)
    for (const x of s.steps) if (ALTERNATING.includes(x.ex) && ((x.type === 'reps' && x.amount % 2) || (x.type === 'emom' && x.reps % 2))) { fail('one-sided moves get even numbers', `${at} ${x.ex} ${x.reps || x.amount}`); break }
    if (!Number.isFinite(s.kcal) || s.week > j.weeks) fail('estimates are valid', at)
    if (adapt.time === 15 && !bench && (s.minutes < 13 || s.minutes > 17)) fail('15-minute day runs 13–17 min', `${at} = ${s.minutes}`)
    if (adapt.time === 20 && !bench && s.minutes > 26) fail('20-minute day runs at most 26 min', `${at} = ${s.minutes}`)
    // Landings and hard sets
    if (landings(s) > LANDING_CAP[level]) fail('burpees and jump squats stay under the landing cap', `${at} = ${landings(s)}`)
    if (s.steps.some((x) => x.loop && LANDING.includes(x.ex))) fail('an open-ended AMRAP has no burpees or jump squats', at)
    for (const [k, v] of Object.entries(setsBy(s))) if (v > SET_CAP[level]) fail('hard sets per pattern stay under the cap', `${at} ${k} = ${v}`)
    const legDay = new Set(main.map((x) => x.ex).filter((id) => patternOf(id) === 'squat')).size >= 2
    if (s.drill?.id === 'agni' && (s.peakId || legDay)) fail('no Agni on leg or Peak days', at)
    if (level === 'beginner') {
      const early = NOT_YET.find(has); if (early) fail('beginners do not get moves they have not earned', `${at} ${early}`)
      if (j.id === 'shred' && s.week <= 4 && s.steps.some((x) => EX[x.ex].jump)) fail('Shred is low impact for beginners for four weeks', at)
    }
    // Rest and pairing: strength work never puts two sets for the same muscles back to back without real rest.
    const work = s.steps.filter((x) => x.section === 'core' && x.type !== 'emom' && !x.loop && !x.timed)
    for (let k = 0; k < work.length - 1; k++) {
      const [a, b] = [work[k], work[k + 1]]
      if (s.format === 'intervals' && a.block === 1) continue // conditioning circuit: checked below
      if (a.rest < 60 && patternOf(a.ex) && patternOf(a.ex) === patternOf(b.ex)) { fail('strength pairs do not compete', `${at} ${a.ex} → ${b.ex}`); break }
      if (a.rest < 60 && k > 0 && work[k - 1].rest < 60 && work[k - 1].block === a.block) { fail('60 to 90 seconds of rest after each pair', `${at} ${a.ex}`); break }
      if (a.rest > 90) { fail('60 to 90 seconds of rest after each pair', `${at} ${a.rest}`); break }
    }
    if (s.format === 'intervals') for (let k = 0; k < main.length - 1; k++) if (main[k].round !== main[k + 1].round && (main[k].rest < 60 || main[k].rest > 90)) { fail('60 to 90 seconds of rest after each circuit round', `${at} ${main[k].rest}`); break }
    // Warm-up
    const warmMin = (sec('warm').reduce((a, x) => a + secs(x) + x.rest, 0)) / 60
    const [wlo, whi] = adapt.time ? [1.4, 2.6] : length === 30 ? [3, 4.2] : [4.8, 6.2]
    if (warmMin < wlo || warmMin > whi) fail('warm-up length fits the session', `${at} = ${warmMin.toFixed(1)}`)
    if (!adapt.sore) { const w = sec('warm').map((x) => patternOf(x.ex)); for (const k of ['squat', 'hinge', 'push']) if (!w.includes(k)) { fail('warm-up rehearses squat, hinge and an easier push-up', `${at} no ${k}`); break } }
    if (!Object.keys(adapt).length && !bench) {
      const [lo, hi] = RANGE[length]
      if (deload ? s.minutes > hi || s.minutes < lo / 2 : s.minutes < lo || s.minutes > hi) fail(`${length}-minute session runs ${lo}–${hi} min (a deload may be shorter)`, `${at} = ${s.minutes}`)
      if (!s.drill && !s.skill) fail('full session has a drill or skill practice', at)
      // "When time allows": a session already filled by skill practice, a drill and the main workout needs none.
      if (length >= 45 && !deload && !s.accessory && s.minutes < length * 0.8) fail('45+ minute session has an accessory block unless already full', `${at} = ${s.minutes}`)
      if (length === 60 && level !== 'beginner' && !deload) long60.push(s.minutes)
      // Sets are set first: less volume must never mean more sets.
      if (s.format !== 'amrap') { const low = hardSets(buildSession(j, i, { ...p, volume: 0.6 })); const top = hardSets(buildSession(j, i, { ...p, volume: 1.8 })); if (low > hardSets(s) || hardSets(s) > top) fail('sets do not go up when volume falls', `${at} ${low} / ${hardSets(s)} / ${top}`) }
    }
  }
  // Deload: the same sessions with about 40% of the hard sets removed.
  const wk = j.weeks - 2; let normal = 0; let light = 0
  for (let d = 0; d < days; d++) { const i = wk * days + d; const a = hardSets(buildSession(j, i, p, {}, { phase: 'intensity' })); const b = hardSets(buildSession(j, i, p)); normal += a; light += b; if (b >= a) fail('every deload session has fewer hard sets', `${j.id} ${level} L${length} d${days} #${i}: ${a} → ${b}`) }
  if (light / normal < 0.42 || light / normal > 0.7) fail('a deload cuts hard sets by about 40%', `${j.id} ${level} L${length} d${days}: ${normal} → ${light}`)
}
const share = long60.filter((m) => m >= 50).length / long60.length
if (share < 0.5) fail('half of 60-minute sessions run 50+ min', `${Math.round(share * 100)}%`)

// Standalone Peaks: every split, timed block only, recipe untouched
for (const pk of PEAKS) for (const sp of SPLITS) for (const level of LEVELS) {
  const s = buildSession(pk, 0, athlete({ level }), {}, { split: sp }); n++
  const timed = s.steps.filter((x) => x.timed)
  if (!s.forTime || timed.length !== splitRounds(pk, sp) * pk.items.length) fail('peak split has the right rounds', `${pk.id}:${sp}`)
  if (timed.some((x, k) => x.ex !== pk.items[k % pk.items.length][0] || x.amount !== pk.items[k % pk.items.length][1])) fail('a standalone Peak keeps its recipe', `${pk.id}:${sp} ${level}`)
  if (s.steps.some((x) => x.timed && x.section !== 'core')) fail('only the peak is timed', `${pk.id}:${sp}`)
}

// ---------- Pain never progresses ----------
{
  const D = '2027-01-04'
  const hurt = (p, date, part = 'wrists') => applyFeedback(p, { trees: ['push'], plan: { pushup: 12 } }, 3, 1, [{ ex: 'pushup', tree: 'push', how: 'pain', part }], { pushup: 12 }, date)
  const p = athlete({ level: 'inter' })
  for (let k = 0; k < 4; k++) { const v = p.volume; const f = hurt(p, addDays(D, k * 2)); if (f.promoted.length || f.progress?.length || p.mastery?.push?.clean) fail('pain never progresses a ladder', `workout ${k + 1}: ${JSON.stringify(f.promoted)}`); if (p.volume > v) fail('volume never rises after pain', `${v} → ${p.volume}`) }
  for (const r of [1, 2, 3]) { const q = athlete({ level: 'inter' }); applyFeedback(q, { trees: [] }, r, 1, [{ ex: 'lunge', how: 'pain', part: 'knees' }], { bird_dog: 14 }, D); if (q.volume > 1 || q.mastery?.hips?.clean) fail('nothing progresses in a session with pain', `rpe ${r}`) }
  // Frozen while the swap lasts, free again afterwards.
  const q = athlete({ level: 'inter' }); hurt(q, D)
  for (const k of [3, 10, 20, 27]) if (applyFeedback(q, { trees: ['push'], plan: { pushup: 12 } }, 3, 1, [], { pushup: 12 }, addDays(D, k)).promoted.length || q.mastery.push?.clean) fail('the ladder stays frozen while the swap lasts', `day ${k}`)
  applyFeedback(q, { trees: ['push'] }, 3, 1, [], { pushup: 12 }, addDays(D, 30)); if (q.mastery.push?.clean !== 1) fail('the ladder starts again after the swap ends', JSON.stringify(q.mastery.push))
  // The painful move, and everything that loads the painful part, is out of every session until the date passes.
  for (const e of EXERCISES) for (const part of ['knees', 'back', 'shoulders', 'wrists', 'other']) for (const level of ['beginner', 'advanced']) {
    const a = athlete({ level, days: 4, length: 45, limits: ['back'] })
    const f = applyFeedback(a, { trees: [] }, 3, 1, [{ ex: e.id, how: 'pain', part }], {}, D)
    const to = f.swapped[0]?.to
    if (to && (EX[to].stress.includes(part) || to === e.id)) fail('the replacement does not load the painful part', `${e.id} ${part} → ${to}`)
    for (const j of JOURNEYS) for (const i of [1, 2, 3, 5]) {
      const s = buildSession(j, i, a, {}, { date: addDays(D, 6) }); n++
      const bad = s.steps.find((x) => x.ex === e.id || EX[x.ex].stress.includes(part) || EX[x.ex].stress.includes('back'))
      if (bad) fail('a painful move and part stay out until the date passes', `${j.id} ${level} #${i}: hurt ${e.id}/${part}, got ${bad.ex}`)
      if (new Set(s.steps.filter(inMain).map((x) => x.ex)).size < 2) fail('a session with a swap still has work in it', `${j.id} ${level} #${i} ${e.id}/${part}`)
    }
  }
  const back = athlete({ level: 'inter', days: 4, length: 45 }); hurt(back, D)
  const later = [1, 2, 3, 5, 6].some((i) => buildSession(JMAP.strength, i, back, {}, { date: addDays(D, 40) }).steps.some((x) => x.ex === 'pushup'))
  if (!later) fail('a swapped move comes back after its date', 'pushup')
  // People can lift a hold early.
  if (!plan.holds || !plan.clearHold) fail('holds can be listed and cleared', 'missing')
  else { const h = plan.holds(back, D); if (!h.some((x) => x.ex === 'pushup' && x.until) || !h.some((x) => x.part === 'wrists' && x.until)) fail('holds can be listed and cleared', JSON.stringify(h)); for (const x of h) plan.clearHold(back, x); if (plan.holds(back, D).length || ![1, 2, 3].some((i) => buildSession(JMAP.strength, i, back, {}, { date: D }).steps.some((x) => x.ex === 'pushup'))) fail('holds can be listed and cleared', 'still held') }
}

// ---------- Ladders: no runaway, and always a way up ----------
for (const j of JOURNEYS) for (const level of LEVELS) for (const length of [30, 45, 60]) for (const days of [2, 3, 4, 5, 6]) {
  const at = `${j.id} ${level} L${length} d${days}`
  const log = train(j.id, { level, length, days })
  for (const tr of Object.keys(TREES)) {
    const ups = log.promoted.filter((u) => u.tree === tr)
    ups.forEach((u, k) => { if (k && u.date < addDays(ups[k - 1].date, 14)) fail('at most one promotion per ladder in 14 days', `${at} ${tr} ${ups[k - 1].date} → ${u.date}`) })
    // Every ladder a journey says it trains reaches its goal in it. Two days a week may need longer.
    if ((j.ladders || Object.keys(TREES)).includes(tr) && days >= 3 && !log.reached.has(tr) && !ups.length) fail('every ladder a journey trains can reach its goal', `${at} ${tr}`)
  }
  if (log.promoted.some((u) => u.ex === 'pistol_squat' && u.week < { beginner: 9, inter: 7, advanced: 5 }[level])) fail('pistol squats take weeks to reach, however keen the athlete', `${at} ${line(log)}`)
  for (const { s, before, when, week } of log.sessions) {
    if (landings(s) > LANDING_CAP[level]) fail('burpees and jump squats stay under the landing cap', `${at} w${week} ${when} = ${landings(s)}`)
    for (const [k, v] of Object.entries(setsBy(s))) if (v > SET_CAP[level]) fail('hard sets per pattern stay under the cap', `${at} w${week} ${k} = ${v}`)
    if (s.phase !== 'deload' && !s.benchmark && s.minutes > RANGE[length][1]) fail('sessions stay in their time as the athlete improves', `${at} w${week} = ${s.minutes}`)
    if (level === 'beginner') { const t = tiersOf(before); const early = s.steps.find((x) => (x.ex === 'burpee' && t.engine < 5) || (x.ex === 'hindu_pushup' && t.shoulders < 3) || (x.ex === 'jump_squat' && t.legs < 3)); if (early) fail('beginners do not get moves they have not earned', `${at} w${week} ${early.ex}`) }
  }
}
{
  const first = train('express', { level: 'beginner' }).promoted[0]
  if (!first || first.week < 2 || first.week > 4) fail('a perfect beginner on Express moves up a rung in three to four weeks', first ? `w${first.week}` : 'never')
  const D = '2027-01-04'
  const step = (p, r, t, when, reps) => { const a = plan.ladderAmount ? plan.ladderAmount(p, 'push') : 0; const f = applyFeedback(p, { trees: ['push'], plan: { pushup: a } }, r, t, [], { pushup: reps ?? a }, when); return { f, from: a, to: plan.ladderAmount ? plan.ladderAmount(p, 'push') : 0 } }
  const p = athlete({ level: 'inter' })
  const begin = plan.ladderAmount?.(p, 'push'); if (!(begin >= 7 && begin <= 8)) fail('a new rung starts at about 65% of its goal', begin)
  let day = 0; const seen = []; for (let k = 0; k < 30 && !seen.at(-1)?.f.promoted.length; k++) { const x = step(p, 3, 1, addDays(D, day += 2)); seen.push(x); if (!x.f.promoted.length && (x.to < x.from || x.to - x.from > 2)) fail('a ladder grows by a small amount after each clean exposure', `${x.from} → ${x.to}`) }
  if (seen.length < 6 || !seen.at(-1).f.promoted.length) fail('a rung takes at least six clean exposures', seen.length)
  const q = athlete({ level: 'inter' }); for (let k = 0; k < 4; k++) step(q, 3, 1, addDays(D, k * 2))
  const h1 = step(q, 4, 1, addDays(D, 9)); if (h1.to !== h1.from) fail('a ladder holds after one hard session', `${h1.from} → ${h1.to}`)
  const h2 = step(q, 4, 1, addDays(D, 11)); if (!(h2.to < h2.from)) fail('a ladder drops after a second hard session', `${h2.from} → ${h2.to}`)
  for (const [r, t] of [[5, 1], [3, 3]]) { const v = athlete({ level: 'inter' }); for (let k = 0; k < 5; k++) step(v, 3, 1, addDays(D, k * 2)); const x = step(v, r, t, addDays(D, 12)); if (!(x.to < x.from) && !x.f.regressed.length) fail('a ladder drops after a very hard session', `${r}/${t} ${x.from} → ${x.to}`) }
  // Real reps: fewer than asked is not a clean exposure, whatever the rating.
  const s1 = athlete({ level: 'inter' }); const less = step(s1, 3, 1, D, 4); if (less.to > less.from || s1.mastery?.push?.clean) fail('fewer reps than asked earns no credit', `${less.from} → ${less.to}`)
  // Goal reps count towards the rung even when less was asked.
  const s2 = athlete({ level: 'inter' }); step(s2, 3, 1, D, 13); if (s2.mastery?.push?.clean !== 1 || s2.best?.pushup !== 13) fail('the corrected number counts for goals and best set', JSON.stringify([s2.mastery, s2.best]))
  if (!plan.tallySets) fail('the workout totals use the corrected reps', 'missing')
  else { const t = plan.tallySets([{ ex: 'pushup', n: 8, main: true }, { ex: 'pushup', n: 11, main: true }, { ex: 'squat', n: 8, main: false }, { ex: 'plank', n: 30, main: true, time: true }, { ex: 'crunch', n: 0, main: true }]); if (t.reps !== 27 || t.done.pushup !== 11 || t.done.plank !== 30 || 'squat' in t.done || 'crunch' in t.done) fail('the workout totals use the corrected reps', JSON.stringify(t)) }
}

// ---------- Feedback rules ----------
{ const D = '2027-01-04'
  const p = athlete({ level: 'inter' }); let prev = 1
  for (const [r, t] of [[1, 1], [1, 1], [5, 3], [5, 3], [5, 3], [5, 3], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1]]) { applyFeedback(p, { trees: ['push'] }, r, t, [], {}, D); const d = p.volume / prev; if (d > 1.3001 || d < 0.6999 || p.volume < 0.5 || p.volume > 2) fail('volume change within limits', `${r}/${t} → ${p.volume.toFixed(2)}`); prev = p.volume }
  // inter starts on push-ups (goal 12): below the goal never counts; at the goal, LADDER_CLEAN clean workouts move up.
  const q = athlete({ level: 'inter' })
  const below = [8, 6, 4].map((k) => applyFeedback(q, { trees: ['push'] }, 3, 1, [], { pushup: 10 }, addDays(D, -k)).promoted.length)
  if (below.join() !== '0,0,0') fail('no promotion below the rung goal', below.join())
  const sloppy = applyFeedback(q, { trees: ['push'] }, 3, 2, [], { pushup: 12 }, addDays(D, -4)).promoted.length
  const up = Array.from({ length: LADDER_CLEAN }, (_, k) => applyFeedback(q, { trees: ['push'] }, 3, 1, [], { pushup: 12 }, addDays(D, k * 2 - 2)).promoted.length)
  if (sloppy || up.join() !== [...Array(LADDER_CLEAN - 1).fill(0), 1].join()) fail('promotion after exactly LADDER_CLEAN clean workouts at the goal', `${sloppy} ${up}`)
  const again = [3, 6, 9, 12].map((k) => applyFeedback(q, { trees: ['push'] }, 3, 1, [], { diamond_pushup: 10 }, addDays(D, k)).promoted.length)
  if (again.some(Boolean)) fail('at most one promotion per ladder in 14 days', again.join())
  if (!applyFeedback(q, { trees: ['push'] }, 3, 1, [], { diamond_pushup: 10 }, addDays(D, 14)).promoted.length) fail('a ladder can move up again after 14 days', 'no')
  const r = athlete({ level: 'inter' })
  if (!applyFeedback(r, { trees: [] }, 3, 1, [{ ex: 'pushup', how: 'hard' }], {}, D).regressed.length) fail('a move marked too hard moves its ladder down', 'pushup') }
for (const goal of ['lose', 'strong', 'active']) for (const level of LEVELS) if (!JMAP[recommend({ goal, level })]) fail('recommendation exists', `${goal}/${level}`)

// ---------- Existing users keep everything ----------
{
  let migrate = null
  try { ({ migrate } = await import('../src/lib/migrate.js')) } catch { /* not there yet */ }
  if (!migrate) fail('saved profiles from earlier versions migrate', 'no migrate.js')
  else {
    const soon = addDays(new Date().toISOString().slice(0, 10), 10)
    const old = () => ({ v: 2, profiles: [{ id: 'a', name: 'A', goal: 'strong', level: 'inter', limits: [], days: 4, length: 45, journeyId: 'strength', progress: { strength: 9 }, completed: ['express'], history: [{ id: 1, date: '2026-12-01', minutes: 40, kcal: 200, rpe: 3 }], weights: [], pbs: { 'nilgiri:summit': 398 }, points: 900, volume: 1.2, rest: 45, streaks: {}, ladders: 2, tiers: { push: 4, shoulders: 1, legs: 5, hips: 2, core: 3, engine: 3 }, mastery: { push: { clean: 1 } }, best: { diamond_pushup: 10, pushup: 12 }, swaps: { squat: soon } }] })
    const a = migrate(old()).profiles[0]; const b = old().profiles[0]
    for (const k of ['tiers', 'history', 'pbs', 'best', 'progress', 'completed', 'points', 'volume', 'swaps', 'level', 'days', 'length']) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) fail('migration keeps rungs, history and bests', `${k}: ${JSON.stringify(a[k])}`)
    if (a.mastery.push?.clean !== 1) fail('migration keeps clean workouts', JSON.stringify(a.mastery))
    if (a.loads?.diamond_pushup !== 1 || !(a.rest >= 60) || !a.frozen?.legs) fail('migration fills in the new fields', JSON.stringify([a.loads, a.rest, a.frozen]))
    if (JSON.stringify(migrate(structuredClone({ v: 2, profiles: [a] })).profiles[0]) !== JSON.stringify(a)) fail('migrating twice changes nothing', 'differs')
    for (const i of [9, 10, 11, 12]) { const s = buildSession(JMAP.strength, i, a); if (!s.steps.length || s.steps.some((x) => x.ex === 'squat')) fail('a migrated profile trains', i) }
    const older = migrate({ v: 1, profiles: [{ id: 'b', name: 'B', goal: 'flex', level: 'beginner', limits: ['knee', 'impact'], history: [], tiers: { push: 1, legs: 1, core: 1 }, difficulty: 0.9, journeyId: 'gone' }] }).profiles[0]
    if (older.tiers.core !== 2 || !older.limits.includes('knees') || !older.quiet || !buildSession(JMAP[older.journeyId], 1, older).steps.length) fail('the oldest profiles still migrate', JSON.stringify(older.tiers))
  }
}

// ---------- A gentler first session after a long break ----------
for (const j of JOURNEYS) for (const level of LEVELS) for (let i = 1; i < 20; i++) {
  const p = athlete({ level, days: 4, length: 45, progress: { [j.id]: i }, history: [{ date: '2027-01-04' }] })
  const usual = buildSession(j, i, p, {}, { date: '2027-01-08' }); const back = buildSession(j, i, p, {}, { date: '2027-01-14' }); const next = buildSession(j, i + 1, p, {}, { date: '2027-01-14' })
  if (usual.light === 'deload') continue // already a light week
  if (usual.light || back.light !== 'comeback' || (!usual.peakId && (hardSets(back) >= hardSets(usual) || back.minutes >= usual.minutes)) || next.light === 'comeback') fail('the first session after 10 or more days away is lighter', `${j.id} ${level} #${i}: ${hardSets(usual)} → ${hardSets(back)}`)
}
// Light days: at most half the usual jumps, and a Peak only at its shortest split after a break.
for (const j of JOURNEYS) for (const level of LEVELS) for (const length of [30, 45, 60]) for (let i = 1; i < j.weeks * 4 - 1; i++) {
  const p = athlete({ level, days: 4, length, progress: { [j.id]: i }, history: [{ date: '2027-01-04' }] })
  for (const date of ['2027-01-07', '2027-01-19']) {
    const s = buildSession(j, i, p, {}, { date }); if (!s.light) continue
    if (landings(s) > LANDING_CAP[level] * 0.5) fail('a light day has at most half the usual jumps', `${j.id} ${level} L${length} #${i} ${s.light} = ${landings(s)}`)
    if (s.light === 'comeback' && s.peakId && s.split !== 'base') fail('a Peak after a break is climbed at its shortest split', `${j.id} ${level} #${i} ${s.split}`)
  }
}
{ const p = athlete({ level: 'inter' }); applyFeedback(p, { trees: ['push'], light: 'comeback' }, 1, 1, [], { pushup: 8 }, '2027-01-14'); if (p.volume > 1 || p.loads.pushup) fail('a light session feeling light does not raise the next one', JSON.stringify([p.volume, p.loads])) }

// ---------- Day by day, as the app runs it ----------
// Someone who trains on the days the week plans, does what is asked and rates it. rate(i) is [effort, form];
// away: { workout: days off after it }. Returns [{ s, h, date, p: the profile before it }].
function live(jid, o, { rate, away = {}, days = 63 }) {
  const j = JMAP[jid]
  const p = athlete({ journeyId: jid, name: 'A', progress: { [jid]: 0 }, history: [], completed: [], pbs: {}, best: {}, moved: {}, swaps: {}, avoids: {}, frozen: {}, tempo: {}, loads: {}, mastery: {}, ladders: 3, ...o, tiers: { ...START_TIERS[o.level] } })
  const total = totalSessions(j, p), log = []
  for (let k = 0, off = 0; k < days; k++) {
    const date = addDays('2027-01-04', k), i = p.progress[jid]
    if (i >= total) break
    if (off-- > 0) continue
    if (planWeek(p, date, { idx: i, left: total - i }).days.find((d) => d.date === date).kind !== 'session') continue
    const s = buildSession(j, i, p, {}, { date }), was = structuredClone(p); n++
    const { done, sets, land } = plan.tallySets(s.steps.flatMap((x) => Array(repeats(s, x)).fill(x)).map((x) => ({ ex: x.ex, n: x.type === 'emom' ? x.reps || 0 : x.amount, main: inMain(x), emom: x.type === 'emom', time: x.type === 'time' })))
    const h = { id: k + 1, date, title: s.title, jid, idx: i, minutes: s.minutes, moves: plan.mainMoves(s), trees: s.trees, plan: s.plan, light: s.light, quiet: s.quiet, pid: s.peakId, split: s.split, done, sets, land, work: s.work }
    p.history.push(h); p.progress[jid] = i + 1
    const [rpe, tech] = rate(i)
    if (rpe) rateWorkout(p, h, { rpe, tech }, { today: date, now: k + 1 })
    log.push({ s, h, date, p: was })
    if (away[i]) off = away[i] - 1
  }
  return log
}
// Hard jumping: burpees and jump squats by the rep, fast hopping by the five seconds.
const HOPS = ['high_knees', 'skipping', 'jumping_jacks']
const impact = (s) => landings(s) + s.steps.filter((x) => HOPS.includes(x.ex) && inMain(x)).reduce((a, x) => a + (x.amount / 5) * repeats(s, x), 0)
let pairs = 0
for (const jid of ['shred', 'express', 'strength']) for (const level of LEVELS) for (const length of [30, 45, 60]) for (const days of [4, 5, 6]) for (const r of [1, 3]) {
  const log = live(jid, { level, length, days }, { rate: () => [r, 1] })
  log.forEach(({ s, date }, k) => {
    const y = log[k - 1]
    if (!y || y.date !== addDays(date, -1) || impact(y.s) <= LANDING_CAP[level] / 2) return
    pairs++
    if (!s.benchmark && impact(s) > LANDING_CAP[level] / 2) fail('the day after hard jumping has at most half of it', `${jid} ${level} L${length} d${days} r${r} ${date}: ${Math.round(impact(y.s))} then ${Math.round(impact(s))}`)
    // Only the jumps come out: the workout itself keeps its length, unless the last rating asked for less.
    if (!s.benchmark && !s.light && s.minutes < RANGE[length][0]) fail('the day after hard jumping is still a full workout', `${jid} ${level} L${length} d${days} r${r} ${date} = ${s.minutes} min`)
  })
}
if (pairs < 20) fail('the check on two days of jumping sees such days', `${pairs}`)

// Two very hard workouts in a row: the drill comes down a level, and an easier Peak or an easier move
// is found where a ladder has dropped far below the level's start.
let drills = 0, far = 0, seen = 0
for (const j of JOURNEYS) for (const level of LEVELS) for (const length of [30, 45, 60]) for (const days of [3, 5]) for (const r of [4, 5]) {
  let long = null
  for (const { s, h, p } of live(j.id, { level, length, days }, { rate: () => [r, r === 5 ? 2 : 1] })) {
    const where = `${j.id} ${level} L${length} d${days} r${r} #${h.idx + 1}`
    // "Asks for less" is so against the workout just done as well, or the app says that it is a longer one.
    if (long && h.idx === long.idx + 1 && long.next?.say === 'less' && !long.next.long && hardWork(s) > hardWork(long.s) * 1.3) fail('a workout that asks for less holds no more hard work than the last one, or says so', `${where}: ${hardWork(long.s)} s, then ${hardWork(s)} s`)
    long = { ...h, s }
    if (h.idx < 6 || s.benchmark || s.light) continue
    if (s.drill) { drills++; if (s.drill.level > Math.max(1, LEVELS.indexOf(level))) fail('after two very hard workouts in a row the drill is a level below the athlete', `${where}: ${s.drill.id} ${s.drill.level}`) }
    seen++
    if (s.steps.some((x) => inMain(x) && ['push', 'shoulders', 'legs', 'core'].some((tr) => START_TIERS[level][tr] > p.tiers[tr] && TREES[tr].steps.indexOf(x.ex) - p.tiers[tr] >= 2))) far++
  }
}
if (drills < 100) fail('the check on drills sees some', `${drills}`)
if (far > seen * 0.08) fail('after hard weeks, moves stay near where the ladders stand', `${far} of ${seen} workouts have a move two or more rungs above`)

// Coming back after two weeks or more: in steps, with a free day after the first one, and "easy" adds nothing.
for (const j of JOURNEYS) for (const level of LEVELS) for (const [length, days] of [[30, 3], [45, 4], [60, 6]]) for (const [gap, steps] of [[16, 2], [60, 3]]) for (const at of [4, 7]) {
  const run = (back) => live(j.id, { level, length, days }, { rate: (i) => (i > at ? [back, 1] : [2, 1]), away: { [at]: gap }, days: gap + 45 }).slice(at + 1)
  const [easy, right] = [run(1), run(3)], where = `${j.id} ${level} L${length} d${days} #${at + 1}, ${gap} days`
  if (addDays(easy[0].date, 1) === easy[1].date) fail('the day after the first workout back is free', where)
  Array.from({ length: steps }, (_, k) => {
    const { s, p, date } = easy[k]
    const full = buildSession(j, at + 1 + k, { ...p, history: [] }, {}, { date })
    if (full.benchmark || full.light) return
    if (s.light !== 'comeback' || s.back !== k + 1) fail('the first workouts after a break are light, in steps', `${where}, day ${k + 1}: ${s.light} ${s.back}`)
    if (hardWork(s) >= hardWork(full)) fail('each of them has less work than a full one', `${where}, day ${k + 1}: ${hardWork(s)} of ${hardWork(full)} s`)
    if (!full.peakId && full.format !== 'amrap' && hardSets(s) > hardSets(full) - (k ? 0 : 1)) fail('and fewer hard sets', `${where}, day ${k + 1}: ${hardSets(s)} of ${hardSets(full)}`)
    if (k && hardWork(right[k].s) < hardWork(s)) fail('"easy" on a day of coming back adds nothing to the next', `${where}, day ${k + 1}: ${hardWork(right[k].s)} s, but ${hardWork(s)} after "easy"`)
  })
}

// Moving up a ladder keeps what someone already does well; the last rung goes on growing.
{
  const up = (did) => { const p = athlete({ level: 'advanced', tiers: { ...START_TIERS.advanced }, mastery: {}, loads: {}, history: did ? [{ date: '2027-01-20', rpe: 1, tech: 1, done: { burpee: did } }] : [] }); const k = TREES.engine.steps.indexOf('burpee') - 1, ex = TREES.engine.steps[k]; p.tiers.engine = k; p.loads[ex] = 1; p.mastery.engine = { clean: LADDER_CLEAN - 1 }; const f = applyFeedback(p, { trees: ['engine'], plan: { [ex]: TREES.engine.goals[k] } }, 1, 1, [], { [ex]: TREES.engine.goals[k] }, '2027-01-25'); return [p.loads.burpee, f.promoted.length, TREES.engine.goals[k + 1]] }
  const [fresh, a] = up(0), [known, b, goal] = up(16)
  if (a !== 1 || b !== 1 || fresh !== 0.65 || Math.abs(known - Math.min(1.3, (0.8 * 16) / goal)) > 0.011) fail('a new rung starts at 65% of its goal, or 80% of recent clean sets', JSON.stringify([fresh, known, goal]))
  const p = athlete({ level: 'advanced', tiers: { ...START_TIERS.advanced }, mastery: {}, loads: {}, history: [] }), top = TREES.push.steps.length - 1, ex = TREES.push.steps[top]
  p.tiers.push = top; p.loads[ex] = 1
  let from = 0
  const grow = (rpe) => { for (let k = 0; k < 12; k++) applyFeedback(p, { trees: ['push'], plan: { [ex]: 99 } }, rpe, 1, [], { [ex]: Math.ceil(TREES.push.goals[top] * p.loads[ex]) }, addDays('2027-02-01', (from += 3))); return p.loads[ex] }
  if (grow(3) !== 1 || grow(1) !== 1.3) fail('the last rung grows past its goal when it feels light, by at most 30%', `${p.loads[ex]}`)
}

// ---------- Honest words ----------
{
  const files = ['i18n.js', ...fs.readdirSync(new URL('../src/lib/i18n/', import.meta.url)).map((f) => `i18n/${f}`)]
  const text = files.map((f) => fs.readFileSync(new URL(`../src/lib/${f}`, import.meta.url), 'utf8')).join('\n')
  const all = text + fs.readFileSync(new URL('../src/data/journeys.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../store/listing.md', import.meta.url), 'utf8')
  for (const bad of [/fix(es)? posture/i, /posture/i, /पोस्चर/, /find your level/i, /स्तर पता चले/, /अपना स्तर पहचानें/, /balanced (muscle|body)/i, /complete (muscle|body)/i]) { const m = all.match(bad); if (m) fail('no claim the training cannot back', m[0]) }
  if (!/noPull: \['[^']*pull/.test(text)) fail('the journey page says there is no pulling work', 'noPull missing')
  const seen = new Set() // the words that change with accounts on are written again on purpose
  for (const [, key] of text.replace(/^if \(ACCOUNTS_ON\)[^]*?^\}\)/m, '').matchAll(/^ {2}(\w+): \[/gm)) { if (seen.has(key)) fail('a string is written once, in one file', key); seen.add(key) }
  for (const [, key, rest] of text.matchAll(/^ {2}(\w+): \[(.*)\],?$/gm)) if (!/[\u0900-\u097F]/.test(rest) && !['fmt_amrap', 'fmt_emom'].includes(key)) fail('every string has Hindi', key)
}

if (process.argv.includes('--timelines')) {
  const show = (name, jid, o, opt) => console.log(`${name}\n    ${line(train(jid, o, opt))}`)
  const third = (i) => (i % 3 === 2 ? [4, 1] : [3, 1])
  show('Beginner, Express, 3 days × 30 min', 'express', { level: 'beginner' })
  show('Intermediate, Strength, 4 days × 45 min', 'strength', { level: 'inter', days: 4, length: 45 })
  show('Advanced, Shred, 4 days × 60 min', 'shred', { level: 'advanced', days: 4, length: 60 })
  show('Intermediate, Strength, every third session rated 4', 'strength', { level: 'inter', days: 4, length: 45 }, { rate: third })
}

if (fails.size) {
  console.error(`Training standards: ${fails.size} rule(s) broken across ${n} sessions\n`)
  for (const [rule, where] of fails) console.error(`✗ ${rule} (${where.length})\n    ${where.slice(0, 3).join('\n    ')}${where.length > 3 ? '\n    …' : ''}`)
  process.exit(1)
}
console.log(`Training standards: all rules hold across ${n} generated sessions.`)
