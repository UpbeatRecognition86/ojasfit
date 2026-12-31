// The "what changes next time" gate: what the finish page promises must be what the next session holds.
// Usage: node scripts/check-nextdiff.mjs
// A starter: it checks what the comparison rests on. The rules of src/lib/nextdiff.js go here with it.
import assert from 'node:assert/strict'
import { buildSession, mainMoves } from '../src/lib/plan.js'
import { JOURNEYS } from '../src/data/journeys.js'

let n = 0
const test = (name, fn) => { try { fn(); n++ } catch (e) { console.error(`FAIL ${name}\n${e.message}`); process.exitCode = 1 } }

const DATE = '2026-01-05'
const prof = (j, o = {}) => ({ id: 'a', name: 'A', goal: 'active', level: 'inter', limits: [], days: 3, journeyId: j.id, progress: {}, completed: [], history: [], weights: [], pbs: {}, points: 0, volume: 1, tiers: {}, mastery: {}, ...o })
const build = (j, i, p) => buildSession(j, i, p, {}, { date: DATE })

test('the same person gets the same session twice, so a difference is always a real change', () => {
  for (const j of JOURNEYS) for (const i of [0, 1, 5]) assert.deepEqual(build(j, i, prof(j)), build(j, i, prof(j)), `${j.id} ${i}`)
})
test('building a session does not change the person', () => {
  for (const j of JOURNEYS) { const p = prof(j), before = structuredClone(p); build(j, 1, p); assert.deepEqual(p, before, j.id) }
})
test('every session has main moves to compare', () => {
  for (const j of JOURNEYS) for (const i of [0, 1, 5]) assert.ok(mainMoves(build(j, i, prof(j))).length, `${j.id} ${i}`)
})

if (!process.exitCode) console.log(`PASS: ${n} checks on what changes next time`)
