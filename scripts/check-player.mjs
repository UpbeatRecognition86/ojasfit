// Checks what a finished workout counts for: enough work done, honest Peak times, weeks in a row.
// Usage: node scripts/check-player.mjs
import assert from 'node:assert/strict'
import { JMAP, PMAP, PEAKS, SPLITS, pbKey } from '../src/data/journeys.js'
import { buildSession } from '../src/lib/plan.js'
import { ENOUGH, markOf, outcome, recordKind, gainOf, removeTime, dropStruck, hasStruck, weekRun } from '../src/lib/result.js'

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
console.log('Player: what counts, Peak times and weeks in a row all hold.')
