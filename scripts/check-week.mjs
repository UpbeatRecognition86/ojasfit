// The week gate: the strip on Home never shows more sessions than the person chose.
// Usage: node scripts/check-week.mjs
// A starter: it checks the planned days. The rules of src/lib/week.js (days really trained) go here with it.
import assert from 'node:assert/strict'
import { TRAIN_DAYS, daysPerWeek } from '../src/lib/plan.js'
import { dowOf } from '../src/lib/dates.js'

let n = 0
const test = (name, fn) => { try { fn(); n++ } catch (e) { console.error(`FAIL ${name}\n${e.message}`); process.exitCode = 1 } }

test('each choice of days a week has that many days, in order, from Monday to Sunday', () => {
  for (const [d, days] of Object.entries(TRAIN_DAYS)) {
    assert.equal(days.length, Number(d), `${d} days`)
    assert.deepEqual(days, [...new Set(days)].sort((a, b) => a - b), `${d} days`)
    assert.ok(days.every((x) => x >= 0 && x <= 6), `${d} days`)
  }
})
test('any number of days saved on a phone has a pattern', () => {
  for (const d of [undefined, null, 0, 1, 2, 3, 4, 5, 6, 7, 99]) assert.ok(TRAIN_DAYS[daysPerWeek(null, { days: d })], String(d))
})
test('the week starts on Monday', () => assert.deepEqual(['2026-01-05', '2026-01-11'].map(dowOf), [0, 6]))

if (!process.exitCode) console.log(`PASS: ${n} checks on the week`)
