// Damaged data must never break the app: every value of a real state is replaced by junk, one at a
// time, and everything that reads it has to cope. Usage: node scripts/check-repair.mjs
import assert from 'node:assert/strict'
import { migrate } from '../src/lib/migrate.js'
import { isBackup } from '../src/lib/repair.js'
import { merge, content, pack, restore, covers } from '../src/lib/merge.js'
import { EX } from '../src/data/exercises.js'
import { JOURNEYS, PMAP } from '../src/data/journeys.js'
import { rateWorkout, stillTrue, campAdvice } from '../src/lib/nextdiff.js'
import { buildSession, applyFeedback, holds, ladderStatus, mainMoves, totalSessions } from '../src/lib/plan.js'
import { moveGains, peakTimes, stepsClimbed } from '../src/lib/progress.js'
import { weekRun, recordKind, hasStruck, dropStruck, removeTime } from '../src/lib/result.js'

const TODAY = '2026-12-28'
const NOW = Date.parse(TODAY) + 12 * 36e5
const j = JOURNEYS[1]
const p = migrate({ profiles: [{ id: 'a', name: 'Asha', goal: 'strong', level: 'inter', limits: ['knees'], quiet: false, kg: 60, cm: 160, days: 3, length: 45, journeyId: j.id, progress: { [j.id]: 3 }, completed: ['express'], history: [], weights: [{ date: '2026-12-01', kg: 60 }], pbs: {}, points: 0, volume: 1, rest: 75, ladders: 3, adapt: { date: TODAY, quiet: true, sore: ['back'], time: 0 } }] }).profiles[0]
for (let i = 0; i < 4; i++) {
  const t = NOW - (12 - i * 3) * 864e5
  const date = new Date(t).toISOString().slice(0, 10)
  const s = i === 2 ? buildSession(PMAP.nilgiri, 0, p, {}, { date }) : buildSession(j, i, p, {}, { date })
  const moves = mainMoves(s)
  const h = { id: t, date, title: s.title, jid: i === 2 ? null : j.id, idx: i, pid: s.peakId, split: s.split, format: s.format, minutes: 40, seconds: 2400, time: i === 2 ? 400 : null, kcal: 200, points: 300, pb: false, reps: 150, goal: 3, trees: s.trees, plan: s.plan, moves, done: { ...s.plan } }
  p.history.push(h)
  p.points += 300
  p.progress[j.id] = 3
  rateWorkout(p, h, { rpe: i === 1 ? 1 : 4, tech: 1, flagged: i === 3 ? [{ ex: moves[0].ex, how: 'pain', part: 'wrists' }] : [] }, { today: date, now: t })
}
for (const h of p.history) h.diff = [h.diff[0], ...h.diff.filter((r) => r.kind === 'swap').slice(0, 1)] // enough to damage
assert.ok(p.nudge && p.history.every((h) => h.diff.length && h.next && h.ratedAt), 'the sample has everything a rating saves')
p.pbs = { 'nilgiri:summit': 400 }
removeTime(p, 'nilgiri:summit')
const good = { v: 2, lang: 'hi', profiles: [p], activeId: 'a', premium: null, settings: { voice: true, sound: true, bigText: false, coach: 'essential', pace: 'own' }, updatedAt: NOW, viewAt: NOW, gone: { z: 5 }, erasedAt: 5 }

function use(s, at) {
  const again = JSON.stringify(migrate(structuredClone(s)))
  assert.equal(again, JSON.stringify(s), `${at}: repairing twice changes nothing`)
  for (const q of s.profiles) {
    for (const x of JOURNEYS) for (const i of [0, 1, 5, totalSessions(x, q) - 1]) assert.ok(buildSession(x, i, q, q.adapt || {}, { date: TODAY }).steps.length, at)
    buildSession(PMAP.nilgiri, 0, q, {}, { split: 'ridge' })
    assert.ok(q.name[0] && q.history.every((h) => h.date && h.minutes >= 0), at)
    assert.ok(Number.isFinite(q.points + q.history.reduce((a, h) => a + h.minutes + h.kcal, 0)), at)
    moveGains(q); peakTimes(q); stepsClimbed(q); weekRun(q, TODAY); q.history.forEach((h) => recordKind(q, h)); holds(q, TODAY); ladderStatus(q, j, TODAY)
    if (hasStruck(q)) dropStruck(q)
    const s2 = buildSession(j, 3, q, {}, { date: TODAY })
    for (const h of q.history) { campAdvice(h); for (const r of h.diff || []) { stillTrue(r, s2, h.diff); assert.ok(r.kind === 'rest' || EX[r.id], at) } }
    if (q.history.length) { const w = structuredClone(q); const h = w.history.at(-1); delete h.rpe; rateWorkout(w, h, { rpe: 4, tech: 1 }, { today: TODAY, now: NOW }) }
    applyFeedback(structuredClone(q), { trees: ['push'], plan: {} }, 3, 1, [], { pushup: 12 }, TODAY, NOW)
  }
  const m = merge(good, s)
  assert.equal(m.profiles.find((q) => q.id === 'a').history.length >= 4, true, `${at}: nothing is lost from the good copy`)
  merge(s, good); content(s, TODAY); pack(s, TODAY); covers(s, m, TODAY)
  if (s.profiles.length) restore(good, s, NOW)
}

assert.deepEqual(migrate(structuredClone(good)), good, 'sound data is left alone')
use(structuredClone(good), 'good')

// The voice switch of earlier versions becomes a level, and the two stay in step with a phone that still has the switch.
for (const [was, coach, voice] of [[{ voice: true }, 'full', true], [{ voice: false }, 'off', false], [{}, 'full', true], [{ voice: true, coach: 'essential' }, 'essential', true],
  [{ voice: false, coach: 'essential' }, 'off', false], [{ voice: true, coach: 'off' }, 'full', true], [{ voice: true, coach: 'x', pace: 7 }, 'full', true]]) {
  const x = migrate({ ...structuredClone(good), settings: { sound: false, ...was } })
  assert.deepEqual([x.settings.coach, x.settings.voice, x.settings.pace, x.settings.sound], [coach, voice, 'guided', false], JSON.stringify(was))
  assert.deepEqual(migrate(structuredClone(x)), x)
}

const JUNK = [undefined, null, 'x', '', -1, 0, 1.5, NaN, true, {}, [], [null], { x: 1 }, 'zzz-unknown']
let n = 0
function walk(node, path) {
  for (const k of Object.keys(node)) {
    const at = [...path, k]
    for (const junk of JUNK) {
      const s = structuredClone(good)
      let t = s
      for (const x of path) t = t[x]
      if (junk === undefined) delete t[k]; else t[k] = structuredClone(junk)
      n++
      // As it would come from storage or a file.
      try { use(migrate(JSON.parse(JSON.stringify(s))), `${at.join('.')} = ${JSON.stringify(junk)}`) } catch (e) { console.error(`FAIL ${at.join('.')} = ${JSON.stringify(junk)}: ${e.message.split('\n')[0]}`); process.exitCode = 1 }
    }
    if (node[k] && typeof node[k] === 'object') walk(node[k], at)
  }
}
walk(good, [])

for (const bad of [null, 5, 'x', [], {}, { profiles: [] }, { profiles: [{ id: 'a', history: [] }] }, { profiles: [null] }, { profiles: 'x' }, { profiles: [{ id: 'a', name: 'X' }] }]) assert.equal(isBackup(bad), false, JSON.stringify(bad))
assert.equal(isBackup(good), true)
if (!process.exitCode) console.log(`Damaged data: ${n} kinds of damage survived.`)
