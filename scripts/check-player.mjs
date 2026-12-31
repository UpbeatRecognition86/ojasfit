// Checks what a finished workout counts for: enough work done, honest Peak times, weeks in a row.
// Usage: node scripts/check-player.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JMAP, PMAP, PEAKS, SPLITS, pbKey } from '../src/data/journeys.js'
import { buildSession, applyHolds, clearHold } from '../src/lib/plan.js'
import { setHold } from '../src/lib/holds.js'
import { EX } from '../src/data/exercises.js'
import { paceOf, timeOfRep, learnTempo, stepAfter } from '../src/lib/pace.js'
import { saveLive, readLive, clearLive, keepLive, lastDay } from '../src/lib/live.js'
import { ENOUGH, SHARES, settle, markOf, outcome, recordKind, gainOf, removeTime, settleAnswered, dropStruck, hasStruck, weekRun } from '../src/lib/result.js'

const who = { level: 'inter', days: 3, limits: [], volume: 1, rest: 75, length: 45, progress: {}, history: [] }
const all = (s, ok) => Object.fromEntries(s.steps.map((x, i) => [markOf(x, i, 0), ok(x, i)]))
const main = (x) => x.section !== 'warm' && x.section !== 'cool'

// Every kind of session: everything done is all of it, everything skipped is nothing.
const formats = new Set()
for (const j of Object.values(JMAP)) for (let i = 0; i < 24; i++) {
  const s = buildSession(j, i, who); formats.add(s.format)
  const full = outcome(s, all(s, () => true)), none = outcome(s, all(s, () => false)), warm = outcome(s, all(s, (x) => !main(x)))
  assert.equal(full.share, 1, `${j.id} ${i}`); assert.equal(full.skipped, 0); assert.equal(full.clean, true)
  assert.ok(none.share === 0 && none.share < ENOUGH, `${j.id} ${i}`)
  assert.equal(warm.share, 0, 'the warm-up alone does not count')
  if (s.forTime) assert.equal(none.clean, false)
}
assert.ok(['strength', 'intervals', 'amrap', 'emom', 'fortime'].every((f) => formats.has(f)), [...formats].join())

// A Peak is clean only when none of its timed moves was skipped; the warm-up and cool-down do not matter.
for (const pk of PEAKS) for (const split of SPLITS) {
  const s = buildSession(pk, 0, who, {}, { split })
  assert.equal(outcome(s, all(s, main)).clean, true)
  s.steps.forEach((x, i) => { if (x.timed) assert.equal(outcome(s, all(s, (y, k) => k !== i)).clean, false, `${pk.id} ${split} step ${i}`) })
}

// "Not all" at the finish: the share someone names, never less than what is sure, and never more than was
// saved. Someone who missed only a little keeps nearly all of it.
{
  const full = () => ({ id: 1, seconds: 1740, minutes: 29, kcal: 59, points: 310, reps: 158, work: 517, done: { squat: 12, plank: 30, crunch: 15, lunge: 12, bird_dog: 10 }, sets: { squat: 3 }, doubt: { seconds: 0, reps: 0, done: {}, skipped: 18 } })
  const say = (share, o = {}) => { const h = { ...full(), ...o }, p = { points: 1000 + h.points }; settle(p, h, SHARES[share]); assert.equal(p.points, 1000 + h.points, share); assert.ok(!h.doubt || h.rpe, share); return h }
  const { doubt, ...saved } = full()
  assert.deepEqual(say('all'), saved, 'all of it: nothing changes')
  const [most, half, start] = ['most', 'half', 'start'].map((x) => say(x))
  assert.deepEqual([most.reps, most.minutes, half.reps, half.minutes, start.reps, start.minutes], [126, 23, 79, 15, 32, 6])
  assert.ok(most.points > half.points && half.points > start.points && start.points > 0 && most.kcal > half.kcal && half.kcal > start.kcal)
  assert.ok(most.work < 517 && half.work < most.work && start.work < half.work, 'and so does the hard work the next one is compared with')
  assert.deepEqual([most, half, start].map((h) => Object.keys(h.done).length), [4, 3, 1])
  for (const h of [most, half, start]) assert.ok(h.part && !h.sets && h.skipped < 18)
  const late = say('start', { doubt: { seconds: 1200, reps: 100, done: { squat: 12, plank: 30, crunch: 15 }, skipped: 6 } })
  assert.deepEqual([late.reps, late.minutes, Object.keys(late.done)], [100, 20, ['squat', 'plank', 'crunch']], 'what is sure always counts')
  assert.deepEqual(say('half', { rpe: 3 }), { ...full(), rpe: 3 }, 'rated: it stays as it is')
  const h = say('half'), was = structuredClone(h); settle({ points: 0 }, h, 0.2); assert.deepEqual(h, was, 'a second answer changes nothing')
  // The app was closed before the page was left: the answer kept with the workout counts at the next start.
  const open = (share) => { const x = full(); if (share) x.doubt.share = share; return { profiles: [{ points: 1310, history: [x] }] } }
  assert.deepEqual(settleAnswered(open('half')).profiles[0].history[0], say('half'))
  assert.deepEqual(settleAnswered(open('all')).profiles[0].history[0], saved)
  assert.deepEqual(settleAnswered(open()), open(), 'without an answer it is asked again')
}
// A tap long after the count says that this person is slower than it; one soon after only that they had to
// reach the phone.
{
  const step = { ex: 'squat', type: 'reps', amount: 10, rest: 60, section: 'core' }, p = paceOf(step, { placed: true }), end = timeOfRep(p, p.n)
  for (const late of [1200, 3000, 6000]) assert.equal(learnTempo(1, step, p, end + late), 1, `${late}`)
  let x = 1; for (let k = 0; k < 4; k++) { const q = paceOf(step, { placed: true, tempo: x }), y = learnTempo(x, step, q, q.lead + 10 * EX.squat.spr * 1000 * 1.35 + 3000); assert.ok(y > x || x > 1.2, `${x} ${y}`); x = y }
  assert.ok(x > 1.15 && x < 1.4, `someone at 1.35 times the count is learned after four sets: ${x}`)
}
// The move after the last one of an open-ended round is its first, as long as the clock runs.
{
  let loops = 0
  for (const j of Object.values(JMAP)) for (let i = 0; i < 24; i++) {
    const { steps } = buildSession(j, i, who), a = steps.findIndex((s) => s.loop), z = steps.findLastIndex((s) => s.loop)
    steps.forEach((_, k) => { if (k !== z) assert.equal(stepAfter(steps, k, true), k + 1 < steps.length ? k + 1 : -1) })
    if (z < 0) continue
    loops++
    assert.deepEqual([stepAfter(steps, z, true), stepAfter(steps, z)], [a, z + 1], `${j.id} ${i}`)
  }
  assert.ok(loops > 5)
}

// Peak times
const run = (id, time, o = {}) => ({ id, pid: 'nilgiri', split: 'summit', time, date: '2026-12-0' + id, ...o })
const key = pbKey('nilgiri', 'summit')
{
  const p = { history: [run(1, 600, { pb: true }), run(2, 580, { pb: true }), run(3, 590), run(4, 570, { first: true }), run(5, 90, { pb: true, pid: null })] }
  assert.deepEqual(p.history.map((h) => recordKind(p, h)), ['start', 'best', null, 'start', null], 'old workouts called a first time a record')
  assert.equal(gainOf(p, p.history[1]), 20)
}
{
  // A false record from skipping: removing it brings back the real one, and it cannot return.
  const p = { pbs: { [key]: 19, [pbKey('nilgiri', 'base')]: 200 }, history: [run(1, 600, { pb: true }), run(2, 19, { pb: true }), run(3, 580)] }
  removeTime(p, key)
  assert.equal(p.pbs[key], 580); assert.equal(p.history[1].time, null); assert.equal(p.history.length, 3); assert.equal(p.pbs[pbKey('nilgiri', 'base')], 200)
  p.pbs[key] = 19; assert.ok(hasStruck(p)); dropStruck(p); assert.equal(p.pbs[key], 580); assert.ok(!hasStruck(p))
  const q = { pbs: { [key]: 1 }, history: [run(1, 1, { pb: true })] }; removeTime(q, key); assert.ok(!(key in q.pbs))
}

// Warm-up and cool-down moves have a moving picture: only the main part may use two photos.
{
  const clips = JSON.parse(readFileSync(new URL('../src/data/clips.json', import.meta.url)))
  for (const j of Object.values(JMAP)) for (const level of ['beginner', 'inter', 'advanced']) for (const length of [15, 30, 45, 60]) for (const quiet of [false, true]) for (let n = 0; n < 16; n++)
    for (const s of buildSession(j, n, { ...who, journeyId: j.id, level, length, quiet }).steps) if (['warm', 'cool'].includes(s.section)) assert.ok(clips[s.ex], `${j.id} ${n} ${level}: ${s.ex} in ${s.section} has no clip`)
}

// Weeks in a row. 28 Dec 2026 is a Monday.
{
  const days = (...list) => ({ days: 3, history: list.map((date) => ({ date })) })
  const w1 = ['2026-12-14', '2026-12-16', '2026-12-18'], w2 = ['2026-12-21', '2026-12-23', '2026-12-27']
  assert.equal(weekRun(days(), '2026-12-28'), 0)
  assert.equal(weekRun(days(...w1, ...w2), '2026-12-28'), 2, 'a new week does not break the run')
  assert.equal(weekRun(days(...w1, ...w2), '2027-01-03'), 2, 'not even on its last day')
  assert.equal(weekRun(days(...w1, ...w2), '2027-01-04'), 0, 'a missed week does')
  assert.equal(weekRun(days(...w1, ...w2, '2026-12-28', '2026-12-30', '2027-01-01'), '2027-01-01'), 3, 'and it runs across the new year')
  assert.equal(weekRun(days(...w2.slice(0, 2), w2[1]), '2026-12-28'), 0, 'two workouts on one day are one day')
  const p = days(...w1, ...w2); p.days = 5; p.history.forEach((h) => { h.goal = 3 })
  assert.equal(weekRun(p, '2026-12-28'), 2, 'raising the goal does not undo earlier weeks')
}
assert.ok(PMAP.nilgiri)
// Something goes on hold while a workout is under way: nothing still to come asks for it, every step
// keeps its place, and what is left can still be finished.
for (const j of Object.values(JMAP)) for (let i = 0; i < 12; i++) for (const part of ['wrists', 'knees', 'back', 'shoulders']) {
  const p = structuredClone(who), s = buildSession(j, i, p), from = Math.floor(s.steps.length / 3)
  assert.equal(applyHolds(s, from, p).session, s, 'nothing on hold, nothing changes')
  const move = s.steps.slice(from).find((x) => EX[x.ex].stress.includes(part))
  if (!move) continue
  setHold(p, 'ex', move.ex, '2099-01-01', true, 5); setHold(p, 'part', part, '2099-01-01', true, 5)
  const { session, changes } = applyHolds(s, from, p, undefined, from)
  assert.equal(session.steps.length, s.steps.length)
  const loops = s.steps.some((x, k) => x.loop && k >= from)
  session.steps.forEach((x, k) => {
    if (k === from || (k < from && !(loops && x.loop))) return assert.equal(x, s.steps[k])
    if (x.off) return
    assert.ok(x.ex !== move.ex && !EX[x.ex].stress.includes(part), `${j.id} ${i} ${x.ex} loads ${part}`)
    assert.ok(x.type === 'emom' ? (x.reps || x.hold) > 0 : x.amount > 0)
  })
  assert.ok(changes.length || move === s.steps[from])
  assert.ok(session.steps.some((x, k) => k > from && !x.off))
  assert.equal(applyHolds(session, from, p, undefined, from).session, session, 'once is enough')
  const marks = Object.fromEntries(session.steps.flatMap((x, k) => (x.off ? [] : [[markOf(x, k, 0), true]])))
  assert.equal(outcome(session, marks).share, 1)
  if (s.forTime && changes.length && session.steps.some((x) => x.timed && (x.held || x.off))) assert.equal(outcome(session, all(session, () => true)).clean, false)
  clearHold(p, { ex: move.ex, part }); assert.deepEqual([p.swaps, p.avoids, p.frozen], [{}, {}, {}])
}

// Unfinished workouts: one for each person, until the end of the day, or of the next when left late.
const store = {}
globalThis.localStorage = new Proxy({ getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v) }, removeItem: (k) => { delete store[k] } }, { ownKeys: () => Object.keys(store), getOwnPropertyDescriptor: (_, k) => (k in store ? { value: store[k], enumerable: true, configurable: true } : undefined) })
assert.deepEqual([[20, 59], [21, 0], [23, 59], [0, 5]].map(([h, m]) => lastDay(new Date(2026, 11, 28, h, m))), ['2026-12-28', '2026-12-29', '2026-12-29', '2026-12-28'])
const one = { ...who, id: 'a' }, two = { ...who, id: 'b' }
const half = (p) => ({ v: 1, profileId: p.id, date: lastDay(Date.now()), route: {}, session: buildSession(JMAP.strength, 1, p), pos: { i: 4 } })
const now = lastDay(Date.now())
saveLive(half(one)); saveLive(half(two))
assert.equal(readLive(one, now).profileId, 'a'); assert.equal(readLive(two, now).profileId, 'b')
clearLive('b'); assert.ok(readLive(one, now) && !readLive(two, now))
assert.equal(readLive(one, '2099-01-01'), null)
saveLive(half(one)); keepLive(['b']); assert.equal(readLive(one, now), null)

console.log('Player: what counts, Peak times and weeks in a row all hold.')
