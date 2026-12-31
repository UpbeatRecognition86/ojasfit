// The progress-merge gate: combining two copies of someone's progress must never lose a workout.
// Usage: node scripts/check-merge.mjs
import assert from 'node:assert/strict'
import { merge, stamp, erase, restore, content, pack, rescaleProgress } from '../src/lib/merge.js'
import { moveGains, stepsClimbed, peakTimes } from '../src/lib/progress.js'
import { settle, removeTime } from '../src/lib/result.js'
import { rateWorkout } from '../src/lib/nextdiff.js'
import { applyFeedback, clearHold, holds, buildSession, ladderStatus } from '../src/lib/plan.js'
import { migrate } from '../src/lib/migrate.js'
import { JMAP } from '../src/data/journeys.js'

let n = 0
const test = (name, fn) => { try { fn(); n++ } catch (e) { console.error(`FAIL ${name}\n${e.message}`); process.exitCode = 1 } }

const DAY = 864e5
const T0 = Date.UTC(2026, 0, 1, 6)
const iso = (ms) => new Date(ms).toISOString().slice(0, 10)
const work = (id, o = {}) => ({ id, date: iso(id), title: { en: 'Legs', hi: 'पैर' }, jid: 'express', idx: 0, pid: null, minutes: 30, seconds: 1800, kcal: 200, points: 300, pb: false, moves: [{ ex: 'squat', tree: 'legs' }], done: { squat: 12 }, ...o })
const prof = (id, o = {}) => ({ id, name: id, goal: 'active', level: 'beginner', limits: [], days: 3, journeyId: 'express', progress: {}, completed: [], history: [], weights: [], pbs: {}, points: 0, volume: 1, tiers: { legs: 0 }, mastery: {}, ...o })
const state = (profiles, o = {}) => ({ v: 2, lang: 'en', profiles, activeId: profiles[0]?.id ?? null, premium: null, settings: { voice: true, sound: true, bigText: false }, ...o })
const withWork = (p, ...ids) => ({ ...p, history: [...p.history, ...ids.map((i) => work(i))], points: p.points + 300 * ids.length })
const ids = (s, pid) => (s.profiles.find((p) => p.id === pid)?.history || []).map((h) => h.id)
const edit = (s, now, fn) => { const next = structuredClone(s); fn(next); return stamp(s, next, now) }
const same = (a, b, msg) => assert.equal(content(a, '2026-12-31'), content(b, '2026-12-31'), msg)
// The rules every merge has to follow, whatever the case.
const both = (a, b) => {
  const m = merge(a, b)
  same(m, merge(b, a), 'order of the two copies must not matter')
  same(merge(m, a), m, 'merging an old copy again must change nothing')
  same(merge(m, b), m, 'merging the other copy again must change nothing')
  same(merge(m, m), m, 'merging a copy with itself must change nothing')
  return m
}

test('an older phone never erases newer workouts', () => {
  const p = prof('a')
  const m = both(state([withWork(p, T0, T0 + DAY, T0 + 2 * DAY)]), state([withWork(p, T0)]))
  assert.deepEqual(ids(m, 'a'), [T0, T0 + DAY, T0 + 2 * DAY])
  assert.equal(m.profiles[0].points, 900)
})
test('workouts done offline on two phones are all kept, in order, and points add up', () => {
  const p = withWork(prof('a', { points: 50 }), T0) // 50 points that no workout explains
  const m = both(state([withWork(p, T0 + 3 * DAY)]), state([withWork(p, T0 + DAY, T0 + 2 * DAY)]))
  assert.deepEqual(ids(m, 'a'), [T0, T0 + DAY, T0 + 2 * DAY, T0 + 3 * DAY])
  assert.equal(m.profiles[0].points, 50 + 4 * 300)
})
test('different profiles are all kept (progress made before signing in)', () => {
  const m = both(state([withWork(prof('a'), T0)]), state([withWork(prof('b'), T0 + 5)]))
  assert.deepEqual(m.profiles.map((p) => p.id).sort(), ['a', 'b'])
  assert.ok(m.profiles.some((p) => p.id === m.activeId))
})
test('a family list keeps its order', () => {
  const s = state([withWork(prof('z'), T0), prof('m'), prof('a')])
  assert.deepEqual(merge(s, s).profiles.map((p) => p.id), ['z', 'm', 'a'])
})
test('best times keep the fastest, weights go by date, finished journeys are joined', () => {
  const m = both(
    state([prof('a', { updatedAt: 5, pbs: { x: 100, y: 50 }, weights: [{ date: '2026-01-01', kg: 70 }, { date: '2026-01-05', kg: 69 }], completed: ['express'], progress: { express: 18, shred: 2 } })]),
    state([prof('a', { updatedAt: 9, pbs: { x: 90, z: 7 }, weights: [{ date: '2026-01-05', kg: 68 }, { date: '2026-01-03', kg: 71 }], completed: ['strength'], progress: { express: 3, strength: 24 } })]))
  const p = m.profiles[0]
  assert.deepEqual(p.pbs, { x: 90, y: 50, z: 7 })
  assert.deepEqual(p.weights, [{ date: '2026-01-01', kg: 70 }, { date: '2026-01-03', kg: 71 }, { date: '2026-01-05', kg: 68 }])
  assert.deepEqual(p.completed, ['express', 'strength'])
  assert.deepEqual(p.progress, { express: 18, shred: 2, strength: 24 })
})
test('settings come from the side changed last; app settings and profile settings separately', () => {
  const base = state([prof('a')])
  const a = edit(base, T0, (s) => { s.profiles[0].name = 'Asha' })
  const b = edit(base, T0 + 10, (s) => { s.settings.voice = false })
  const m = both(a, b)
  assert.equal(m.profiles[0].name, 'Asha')
  assert.equal(m.settings.voice, false)
})
test('coaching state is taken whole from the side coached last, even if the other was renamed later', () => {
  const base = state([withWork(prof('a'), T0)])
  const a = edit(base, T0 + DAY, (s) => { Object.assign(s.profiles[0], { volume: 1.2, tiers: { legs: 2 }, mastery: { legs: { clean: 1 } }, load: { legs: 1.1 } }) })
  const b = edit(base, T0 + 2 * DAY, (s) => { s.profiles[0].name = 'New name' })
  const m = both(a, b).profiles[0]
  assert.equal(m.name, 'New name')
  assert.deepEqual([m.volume, m.tiers, m.mastery, m.load], [1.2, { legs: 2 }, { legs: { clean: 1 } }, { legs: 1.1 }])
})
test('a workout finished without a rating brings its counting pace, and leaves the coaching of the other phone alone', () => {
  const base = state([withWork(prof('a', { loads: { pushup: 0.65 }, tiers: { push: 1 }, tempo: { squat: 1 } }), T0)])
  const rated = edit(base, T0 + DAY, (s) => { s.profiles[0] = withWork(s.profiles[0], T0 + DAY); Object.assign(s.profiles[0], { loads: { pushup: 0.9 }, tiers: { push: 2 }, tempo: { squat: 1.1 } }) })
  const unrated = edit(base, T0 + 2 * DAY, (s) => { s.profiles[0] = withWork(s.profiles[0], T0 + 2 * DAY); s.profiles[0].tempo = { squat: 1.3 } })
  const m = both(rated, unrated).profiles[0]
  assert.deepEqual([m.loads, m.tiers, m.tempo, m.history.length], [{ pushup: 0.9 }, { push: 2 }, { squat: 1.3 }, 3])
})
test('fields this version does not know are kept, from the newer side', () => {
  const m = both(state([prof('a', { coachAt: 5, updatedAt: 5, future: 'old', onlyOld: 1 })], { updatedAt: 5, extra: 'old' }), state([prof('a', { coachAt: 9, updatedAt: 9, future: 'new' })], { updatedAt: 9, extra: 'new' }))
  assert.deepEqual([m.profiles[0].future, m.profiles[0].onlyOld, m.extra], ['new', 1, 'new'])
})
test('progress saved by an earlier version (no stamps): the side with the later workout leads', () => {
  const m = both(state([withWork(prof('a', { volume: 1.4 }), T0 + DAY)]), state([withWork(prof('a', { volume: 0.8 }), T0)]))
  assert.equal(m.profiles[0].volume, 1.4)
})
test('a rating given on one phone stays with its workout', () => {
  const p = withWork(prof('a'), T0)
  const rated = structuredClone(p); Object.assign(rated.history[0], { rpe: 4, tech: 1, fb: { msg: 'fb_down' } })
  assert.equal(both(state([p]), state([rated])).profiles[0].history[0].rpe, 4)
})
test('different days per week on two phones: the same share of the journey, never past it', () => {
  const m = both(state([prof('a', { days: 6, progress: { express: 12 }, updatedAt: 5 })]), state([prof('a', { days: 3, progress: { express: 5 }, updatedAt: 9 })]))
  assert.equal(m.profiles[0].days, 3)
  assert.equal(m.profiles[0].progress.express, 6) // two full weeks either way
})

// ---- deletions
test('a removed profile stays removed', () => {
  const old = state([withWork(prof('a'), T0), withWork(prof('b'), T0 + 1)])
  const removed = edit(old, T0 + DAY, (s) => { s.profiles.pop() })
  const m = both(removed, old)
  assert.deepEqual(m.profiles.map((p) => p.id), ['a'])
  // Editing it on the other phone does not bring it back either.
  assert.equal(both(m, edit(old, T0 + 2 * DAY, (s) => { s.profiles[1].name = 'x' })).profiles.length, 1)
})
test('a phone with a slow clock can still remove a profile', () => {
  const old = state([withWork(prof('a'), T0), withWork(prof('b'), T0 + DAY)])
  assert.equal(both(edit(old, T0, (s) => { s.profiles.pop() }), old).profiles.length, 1)
})
test('erase everything stays erased, and starting again afterwards is kept', () => {
  const old = state([withWork(prof('a', { weights: [{ date: '2026-01-01', kg: 70 }] }), T0), prof('b')])
  const erased = erase(old, T0 + DAY)
  assert.equal(both(erased, old).profiles.length, 0)
  const again = edit(erased, T0 + 2 * DAY, (s) => { s.profiles.push(prof('c')); s.activeId = 'c' })
  const m = both(again, old)
  assert.deepEqual(m.profiles.map((p) => p.id), ['c'])
  assert.equal(m.activeId, 'c')
})
test('a workout finished after the erase, on a phone that had not heard of it, is not lost', () => {
  const old = state([withWork(prof('a', { pbs: { 'x:base': 10 } }), T0)])
  const m = both(erase(old, T0 + DAY), state([withWork(old.profiles[0], T0 + 2 * DAY)]))
  assert.deepEqual(ids(m, 'a'), [T0 + 2 * DAY])
  assert.equal(m.profiles[0].points, 300)
  assert.deepEqual(m.profiles[0].pbs, {})
})
test('restoring a backup brings back a removed profile for good, and keeps newer workouts', () => {
  const file = state([withWork(prof('a'), T0), withWork(prof('b'), T0 + 1)])
  const now = edit(edit(file, T0 + DAY, (s) => { s.profiles[0] = withWork(s.profiles[0], T0 + DAY) }), T0 + 2 * DAY, (s) => { s.profiles.pop() })
  const back = restore(now, file, T0 + 3 * DAY)
  assert.deepEqual([ids(back, 'a').length, ids(back, 'b').length], [2, 1])
  assert.equal(both(back, now).profiles.length, 2)
})

// ---- random histories: three phones that drift apart and meet in any order
test('random edits on three phones: nothing lost, any order gives the same result', () => {
  let seed = 7
  const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k }
  for (let round = 0; round < 400; round++) {
    let clock = T0
    const base = state([withWork(prof('a'), T0 - 5), prof('b')])
    const done = new Set([T0 - 5])
    const killed = new Set()
    const phones = [base, base, base].map((s) => {
      for (let k = rnd(6); k > 0; k--) {
        const now = (clock += 1000 + rnd(DAY))
        s = edit(s, now, (x) => {
          const p = x.profiles[rnd(x.profiles.length || 1)]
          if (!p) return
          const op = rnd(9)
          if (op < 4) { p.history.push(work(now)); p.points += 300; p.progress.express = (p.progress.express || 0) + 1; done.add(now) }
          else if (op === 4) { p.volume += 0.1; p.tiers = { legs: rnd(5) } }
          else if (op === 5) p.name = 'n' + rnd(99)
          else if (op === 6) x.settings.voice = !x.settings.voice
          else if (op === 7) p.weights = [...p.weights.filter((w) => w.date !== iso(now)), { date: iso(now), kg: 60 + rnd(20) }]
          else if (p.id === 'b') { p.history.forEach((h) => killed.add(h.id)); x.profiles = x.profiles.filter((q) => q !== p) }
        })
      }
      return s
    })
    const [x, y, z] = phones
    both(x, y)
    const all = merge(merge(x, y), z)
    same(all, merge(x, merge(y, z)), `round ${round}: grouping must not matter`)
    same(all, merge(merge(z, x), y), `round ${round}: order must not matter`)
    const have = new Set(all.profiles.flatMap((p) => p.history.map((h) => h.id)))
    const removedAt = all.gone?.b || 0
    for (const id of done) assert.ok(have.has(id) || killed.has(id) || id <= removedAt, `round ${round}: workout lost`)
    for (const id of killed) assert.ok(!have.has(id), `round ${round}: removed workout came back`)
  }
})

// ---- stamps
test('nothing changed means nothing stamped', () => {
  const s = state([prof('a')])
  assert.equal(stamp(s, structuredClone(s), T0), s)
})

// ---- days per week
test('changing days per week never finishes a journey, nor un-finishes one', () => {
  for (const from of [2, 3, 4, 5, 6]) for (const to of [2, 3, 4, 5, 6]) for (const weeks of [4, 6, 8, 10, 12]) for (let i = 0; i <= weeks * from; i++) {
    const r = rescaleProgress({ j: i }, from, to).j
    assert.equal(r >= weeks * to, i >= weeks * from, `${from}->${to} ${i}`)
    assert.equal(Math.floor(r / to), Math.floor(i / from), 'same week')
    assert.equal(r % to === 0, i % from === 0, 'a started week stays started')
  }
})

// ---- size of the backup
const big = (count, gapDays) => {
  const start = Date.UTC(2026, 11, 31) - count * gapDays * DAY
  const history = Array.from({ length: count }, (_, k) => work(start + Math.round(k * gapDays * DAY), {
    rpe: 3, tech: 1, reps: 180, format: 'intervals', split: null, time: null, trees: ['legs', 'push', 'core'],
    moves: Array.from({ length: 12 }, (_, m) => ({ ex: 'some_exercise_' + m, tree: 'push' })), done: Object.fromEntries(Array.from({ length: 12 }, (_, m) => ['some_exercise_' + m, 12])),
    fb: { delta: 1.02, msg: 'fb_sweet', promoted: [], regressed: [], swapped: [], progress: [], rest: 45, restBefore: 45, change: 2 },
  }))
  return state([prof('a', { history, points: 300 * count })])
}
test('old workouts are stored short; recent ones and every total stay complete', () => {
  const s = big(1000, 1.5)
  const text = pack(s, '2026-12-31')
  const h = JSON.parse(text).profiles[0].history
  assert.equal(h.length, 1000)
  assert.deepEqual(h.at(-1), s.profiles[0].history.at(-1))
  assert.equal(h[0].moves, undefined)
  for (const k of ['date', 'minutes', 'kcal', 'points', 'title', 'jid']) assert.deepEqual(h[0][k], s.profiles[0].history[0][k])
  assert.ok(text.length < 400000, `${text.length}`)
  // Shortening is not a change: nothing to write back.
  assert.equal(content(JSON.parse(text), '2026-12-31'), content(s, '2026-12-31'))
})
test('a very long history still fits under the limit in firestore.rules', () => {
  const s = big(9000, 0.5)
  const text = pack(s, '2026-12-31')
  assert.ok(text.length < 900000 && new TextEncoder().encode(text).length < 1e6, `${text.length}`)
  assert.equal(JSON.parse(text).profiles[0].history.length, 9000)
})
test('an athlete who stopped months ago keeps the details of their last workouts', () => {
  const s = big(60, 2)
  const h = JSON.parse(pack(s, '2027-12-31')).profiles[0].history
  assert.ok(h.at(-1).moves && h.at(-10).fb)
})

// ---- what the Progress tab says survives the shortened backup
test('gains, ladder steps and Peak times read the same from an old, shortened backup', () => {
  const start = Date.UTC(2026, 0, 5)
  const history = Array.from({ length: 120 }, (_, k) => work(start + k * 3 * DAY, {
    rpe: k % 7 === 5 ? 4 : 3, tech: 1, done: { squat: 10 + Math.floor(k / 12), ...(k % 2 ? { plank: 20 + k / 4 } : { lunge: 8 }) }, flags: k === 0 ? [{ ex: 'squat', how: 'pain' }] : [],
    fb: { msg: 'x', promoted: k % 30 === 20 ? [{ tree: 'legs', ex: 'lunge' }] : [], regressed: [] },
  }))
  const p = prof('a', { history, best: { squat: 19, plank: 49, lunge: 8 } })
  const back = JSON.parse(pack(state([p]), '2026-12-31')).profiles[0]
  assert.equal(back.history[50].moves, undefined)
  const brief = (x) => moveGains(x).better.map((m) => [m.ex, m.from, m.to, m.since]).sort()
  assert.deepEqual(brief(back), brief(p))
  assert.deepEqual(stepsClimbed(back), stepsClimbed(p))
  assert.deepEqual(peakTimes(back), peakTimes(p))
})
test('a Peak time removed on one phone does not come back from another', () => {
  const h = [work(T0, { pid: 'nilgiri', split: 'summit', time: 1, pb: true }), work(T0 + DAY, { pid: 'nilgiri', split: 'summit', time: 400 })]
  const mine = prof('a', { history: structuredClone(h), pbs: { 'nilgiri:summit': 1 } }), other = structuredClone(mine)
  removeTime(mine, 'nilgiri:summit')
  for (const m of [merge(state([mine]), state([other])), merge(state([other]), state([mine]))]) assert.equal(m.profiles[0].pbs['nilgiri:summit'], 400)
})

// ---- pain on one phone, ratings on the other
const HOUR = 36e5
const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
// Someone on incline push-ups, one clean workout away from the next rung.
const athlete = (o = {}) => migrate(state([withWork(prof('a', { level: 'inter', ladders: 3, rest: 75, journeyId: 'strength', length: 45, tiers: { push: 1, shoulders: 1, legs: 1, hips: 1, core: 1, engine: 1 }, loads: { incline_pushup: 1, squat: 1 }, mastery: { push: { clean: 1, hard: 0, ex: 'incline_pushup', at: day(T0 - 5 * DAY), got: [T0 - 5 * DAY] }, legs: { clean: 1, hard: 0, ex: 'squat', at: day(T0 - 5 * DAY), got: [T0 - 5 * DAY] } }, ...o }), T0 - 5 * DAY)]))
const rate = (s, t, { pain, part, rpe = 3 } = {}) => edit(s, t, (x) => {
  const p = x.profiles[0]
  const done = { incline_pushup: 12, squat: 18 }
  const h = work(t, { rpe, tech: 1, done, trees: ['push', 'legs'], date: day(t) })
  p.history.push(h); p.points += 300
  h.fb = applyFeedback(p, { trees: ['push', 'legs'], plan: done }, rpe, 1, pain ? [{ ex: pain, how: 'pain', part }] : [], done, day(t), t)
})
const back = (s, t, what) => edit(s, t, (x) => clearHold(x.profiles[0], what, t))
const p0 = (s) => s.profiles[0]
const heldOn = (s, t) => holds(p0(s), day(t)).map((h) => h.ex || h.part).sort()

test('pain flagged on one phone survives a rating made on another, whichever came last', () => {
  const base = athlete()
  for (const [painAt, rateAt] of [[T0, T0 + HOUR], [T0 + HOUR, T0]]) {
    const m = both(rate(base, painAt, { pain: 'incline_pushup', part: 'wrists' }), rate(base, rateAt))
    assert.deepEqual(heldOn(m, T0 + DAY), ['incline_pushup', 'wrists'])
    assert.ok(p0(m).frozen.push && p0(m).swaps.incline_pushup && p0(m).avoids.wrists)
    assert.equal(p0(m).tiers.push, 1, 'no promotion on the ladder that hurt')
    assert.equal(p0(m).mastery.push.clean, 0)
    assert.ok(p0(m).loads.incline_pushup <= 0.65)
    for (let i = 1; i < 6; i++) for (const x of buildSession(JMAP.strength, i, p0(m), {}, { date: day(T0 + DAY) }).steps) assert.ok(!['incline_pushup', 'pushup', 'knee_pushup'].includes(x.ex), x.ex)
  }
})
test('a promotion earned before the pain, and other ladders, are kept', () => {
  const base = athlete()
  const b = rate(base, T0)
  assert.deepEqual([p0(b).tiers.push, p0(b).tiers.legs], [2, 2])
  const later = rate(b, T0 + 3 * DAY) // same phone again, still unaware
  const m = both(rate(base, T0 + HOUR, { pain: 'squat', part: 'knees' }), later)
  assert.equal(p0(m).tiers.push, 2)
  assert.equal(p0(m).tiers.legs, 2, 'earned an hour before it hurt')
  assert.equal(p0(m).mastery.legs.clean, 0)
  assert.equal(ladderStatus(p0(m), null, day(T0 + 4 * DAY)).legs.frozen, p0(m).frozen.legs)
})
test('a body part on hold also takes back what other ladders that load it were given', () => {
  const base = athlete()
  const a = rate(base, T0, { pain: 'jumping_jacks', part: 'knees' })
  const m = both(a, rate(base, T0 + HOUR))
  assert.equal(p0(m).tiers.legs, 1)
  assert.equal(p0(m).tiers.push, 2, 'push loads no knees')
})
test('three phones: the hold is there and the ladder waits, in every order', () => {
  const base = athlete()
  const a = rate(base, T0, { pain: 'incline_pushup', part: 'wrists' }), b = rate(base, T0 + HOUR), c = rate(rate(base, T0 + 2 * HOUR), T0 + 3 * DAY, { rpe: 2 })
  const all = merge(merge(a, b), c)
  for (const m of [merge(a, merge(b, c)), merge(merge(c, a), b), merge(merge(b, c), a), merge(c, merge(b, a)), merge(all, b), merge(all, a), merge(c, all)]) same(m, all, 'order must not matter')
  assert.deepEqual([heldOn(all, T0 + 4 * DAY), p0(all).tiers.push], [['incline_pushup', 'wrists'], 1])
})
test('"Bring back" wins over the older hold on a phone that had not heard of it', () => {
  const a = rate(athlete(), T0, { pain: 'incline_pushup', part: 'wrists' })
  const lifted = back(a, T0 + DAY, { ex: 'incline_pushup' })
  const m = both(lifted, rate(a, T0 + 2 * DAY)) // the stale phone trains on
  assert.deepEqual(heldOn(m, T0 + 3 * DAY), ['wrists'])
  assert.equal(p0(m).frozen.push, undefined)
  assert.deepEqual(heldOn(both(back(lifted, T0 + DAY + 5, { part: 'wrists' }), a), T0 + 2 * DAY), [])
  // Lifting it on a phone whose clock is behind counts all the same.
  assert.deepEqual(heldOn(both(back(a, T0 - DAY, { ex: 'incline_pushup' }), a), T0 + DAY), ['wrists'])
})
test('when one phone says it hurt and another says the same workout was easy, nothing goes up', () => {
  const done = { incline_pushup: 12, squat: 18 }
  const base = edit(athlete(), T0, (x) => { p0(x).history.push(work(T0, { idx: 1, done, trees: ['push', 'legs'], plan: done, date: day(T0), moves: [{ ex: 'incline_pushup', tree: 'push', main: true }, { ex: 'squat', tree: 'legs', main: true }] })); p0(x).progress.strength = 2 })
  const rated = (at, rpe, pain) => edit(base, at, (x) => rateWorkout(p0(x), p0(x).history.at(-1), { rpe, tech: 1, flagged: pain ? [{ ex: 'incline_pushup', tree: 'push', how: 'pain', part: 'wrists' }] : [] }, { today: day(T0), now: at }))
  for (const [painAt, easyAt] of [[T0 + 1, T0 + HOUR], [T0 + HOUR, T0 + 1]]) {
    const hurt = rated(painAt, 3, true), easy = rated(easyAt, 1), m = both(hurt, easy)
    const h = p0(m).history.at(-1)
    assert.deepEqual([h.rpe, h.flags], [3, p0(hurt).history.at(-1).flags], 'the answer that names pain is the one kept')
    for (const k of ['volume', 'tiers', 'loads', 'nudge', 'mastery']) assert.deepEqual(p0(m)[k], p0(hurt)[k], `${k}: with the coaching that came with it`)
    assert.ok(p0(m).coachAt > p0(easy).coachAt, 'later than the easy one, for a phone that only looks at the time')
    assert.notDeepEqual(p0(easy).loads, p0(hurt).loads)
  }
})
test('a workout that was put right at the finish stays so, whatever the other copy holds', () => {
  const s = athlete(), p = s.profiles[0]
  p.history = [{ id: T0, date: day(T0), title: { en: 'X' }, minutes: 30, seconds: 1800, reps: 200, kcal: 200, points: 320, done: { squat: 12, pushup: 8 } }]
  p.points = 320
  const q = structuredClone(s), h = q.profiles[0].history[0]
  h.doubt = { seconds: 600, reps: 60, done: { squat: 12 }, skipped: 9 }
  settle(q.profiles[0], h, 0.2)
  assert.deepEqual([h.minutes, h.reps, h.points, h.kcal, h.skipped, q.profiles[0].points], [10, 60, 120, 67, 7, 120])
  const m = both(s, q).profiles[0]
  assert.deepEqual([m.history[0].minutes, m.history[0].reps, m.history[0].done, m.points], [10, 60, { squat: 12 }, 120])
  // A phone with an earlier version fills the numbers up again and keeps the mark: the right ones win here.
  const full = structuredClone(s)
  Object.assign(full.profiles[0].history[0], { part: true, skipped: 7 })
  assert.deepEqual([both(q, full).profiles[0].history[0].reps, both(q, full).profiles[0].points], [60, 120])
})
test('the open question about a workout ends with an answer or a rating, on whichever phone', () => {
  const s = state([withWork(prof('a'), T0)]), h = s.profiles[0].history[0]
  Object.assign(h, { reps: 100, doubt: { seconds: 60, reps: 5, done: {}, skipped: 9 } })
  assert.ok(both(s, s).profiles[0].history[0].doubt, 'it is kept until then')
  assert.deepEqual(migrate(structuredClone(s)).profiles[0].history[0].doubt, h.doubt, 'and saved')
  const part = structuredClone(s); settle(part.profiles[0], part.profiles[0].history[0], 0.5)
  const rated = structuredClone(s); Object.assign(rated.profiles[0].history[0], { rpe: 3, tech: 1, ratedAt: T0 + 9 }); delete rated.profiles[0].history[0].doubt
  for (const x of [part, rated]) assert.equal(both(s, x).profiles[0].history[0].doubt, undefined)
  const odd = structuredClone(s); odd.profiles[0].history[0].doubt = { seconds: 'x' }
  assert.equal(migrate(odd).profiles[0].history[0].doubt, undefined, 'a damaged one is dropped')
})
test('pain again after "Bring back" is a new hold', () => {
  const a = rate(athlete(), T0, { pain: 'incline_pushup', part: 'wrists' })
  const lifted = back(a, T0 + HOUR, { ex: 'incline_pushup' })
  const again = rate(lifted, T0 + 2 * HOUR, { pain: 'incline_pushup' }) // even the same day
  for (const old of [a, lifted]) assert.ok(heldOn(both(again, old), T0 + DAY).includes('incline_pushup'))
  // Flagged on a phone that never heard of the lifting.
  assert.ok(heldOn(both(lifted, rate(a, T0 + 2 * HOUR, { pain: 'incline_pushup' })), T0 + DAY).includes('incline_pushup'))
})
test('lifting one of two moves on a ladder keeps the other on hold', () => {
  const a = rate(athlete(), T0, { pain: 'incline_pushup' }), b = rate(athlete(), T0 + 5, { pain: 'wall_pushup' })
  const m = both(back(a, T0 + HOUR, { ex: 'incline_pushup' }), b)
  assert.deepEqual([heldOn(m, T0 + DAY), !!p0(m).frozen.push], [['wall_pushup'], true])
})
test('holds saved by the earlier version are kept, and still combine', () => {
  const old = athlete(); const until = day(T0 + 28 * DAY)
  for (const p of old.profiles) { delete p.holds; Object.assign(p, { swaps: { incline_pushup: until }, avoids: { wrists: until }, frozen: { push: until } }) }
  const now = migrate(structuredClone(old))
  assert.deepEqual(migrate(structuredClone(now)), now)
  assert.deepEqual(heldOn(both(now, rate(athlete(), T0 + DAY)), T0 + DAY), ['incline_pushup', 'wrists'])
  assert.deepEqual(heldOn(both(back(now, T0 + DAY, { ex: 'incline_pushup' }), now), T0 + DAY), ['wrists'])
})

// ---------- ratings, and what they changed ----------
const RATED = (rpe, at) => ({ rpe, tech: 1, ratedAt: at, flags: [], fb: { change: rpe > 3 ? 'easier' : 'harder', extra: rpe }, diff: [{ kind: 'reps', id: 'squat', from: 12, to: rpe > 3 ? 11 : 13, dir: rpe > 3 ? 'down' : 'up' }], next: { say: rpe > 3 ? 'less' : 'more', jid: 'express', idx: 1 } })
const rateIt = (s, id, rpe, at, nudge) => edit(s, at, (x) => { const p = x.profiles[0]; Object.assign(p.history.find((h) => h.id === id), RATED(rpe, at)); p.volume = 1 + (3 - rpe) / 10; if (nudge) p.nudge = nudge; else delete p.nudge })
const entry = (s, id) => s.profiles[0].history.find((h) => h.id === id)
test('one workout rated on two phones: one whole answer is kept, the later one, never a mix', () => {
  const base = state([withWork(prof('a'), T0)])
  const a = rateIt(base, T0, 5, T0 + 100, { jid: 'express', idx: 1, step: -1, until: '2026-01-20' }), b = rateIt(base, T0, 1, T0 + 200)
  const m = both(a, b)
  const { rpe, fb, diff, next, ratedAt } = entry(m, T0)
  assert.deepEqual({ rpe, tech: 1, ratedAt, flags: [], fb, diff, next }, RATED(1, T0 + 200))
  // The plan is the one that answer gave, without a one-off change left over from the other.
  assert.deepEqual([m.profiles[0].volume, m.profiles[0].nudge], [1.2, undefined])
  const c = rateIt(base, T0, 4, T0 + 300, { jid: 'express', idx: 1, step: -2, until: '2026-01-20' })
  for (const x of [merge(merge(a, b), c), merge(a, merge(b, c)), merge(merge(c, a), b)]) { assert.deepEqual(entry(x, T0).next.say, 'less'); assert.equal(x.profiles[0].nudge.step, -2); same(x, merge(merge(a, b), c)) }
})
test('an unrated copy never takes a rating away, and unrated workouts stay unrated', () => {
  const base = state([withWork(prof('a'), T0, T0 + DAY)])
  const m = both(rateIt(base, T0, 4, T0 + DAY + 5), edit(base, T0 + 3 * DAY, (s) => { s.profiles[0].name = 'Asha' }))
  assert.deepEqual([entry(m, T0).rpe, entry(m, T0).diff.length, entry(m, T0 + DAY).rpe, entry(m, T0 + DAY).diff], [4, 1, undefined, undefined])
})
test('a rating saved by an earlier version, without a time or a list of changes, still merges', () => {
  const base = state([withWork(prof('a'), T0)])
  const old = structuredClone(base); Object.assign(entry(old, T0), { rpe: 3, tech: 1, fb: { change: 'same' } })
  assert.equal(entry(both(old, base), T0).rpe, 3)
  const m = both(old, rateIt(base, T0, 5, T0 + 100))
  assert.deepEqual([entry(m, T0).rpe, entry(m, T0).fb.change], [5, 'easier'])
  // The same rating, once shortened: the details come back.
  const short = structuredClone(rateIt(base, T0, 5, T0 + 100)); for (const k of ['diff', 'next', 'flags']) delete entry(short, T0)[k]
  assert.equal(entry(both(short, rateIt(base, T0, 5, T0 + 100)), T0).diff.length, 1)
})
test('the cloud keeps what changed for the last ten workouts only', () => {
  const s = state([prof('a', { history: Array.from({ length: 14 }, (_, i) => work(T0 + i * DAY, RATED(4, T0 + i * DAY))) })])
  const kept = JSON.parse(pack(s, '2026-01-15')).profiles[0].history.map((h) => !!h.diff && !!h.next)
  assert.deepEqual(kept, [...Array(4).fill(false), ...Array(10).fill(true)])
  assert.equal(JSON.parse(pack(s, '2026-01-15')).profiles[0].history[0].fb.change, 'easier')
})

if (!process.exitCode) console.log(`Progress merge: ${n} checks hold.`)
