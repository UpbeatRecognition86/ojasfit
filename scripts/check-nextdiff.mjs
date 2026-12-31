// The "what changes next time" gate: every rating is answered in the next workout, and what the finish
// page promises is what the built session holds.
// Usage: node scripts/check-nextdiff.mjs [--all] [--part=1/4]
// Every journey, level, length and number of days is trained from start to end. The usual run rates every
// sixteenth day in every way, more of the light weeks, and always the first and some of the last; --all rates every day of
// every kind of athlete (several minutes; --part=1/4 does a quarter of them).
import assert from 'node:assert/strict'
import { buildSession, mainMoves, totalSessions, TRAIN_DAYS } from '../src/lib/plan.js'
import { nextDiff, rateWorkout, stillTrue, campAdvice, changesNow, plannedDays } from '../src/lib/nextdiff.js'
import { JOURNEYS, JMAP, PEAKS, PMAP, SPLITS, splitRounds } from '../src/data/journeys.js'
import { EX, PATTERN, START_TIERS } from '../src/data/exercises.js'
import { migrate } from '../src/lib/migrate.js'
import { merge } from '../src/lib/merge.js'
import { compareLast, leadMove, weekOf } from '../src/lib/result.js'

const ALL = process.argv.includes('--all')
const [PART, OF] = (process.argv.find((x) => x.startsWith('--part='))?.slice(7) || '1/1').split('/').map(Number)
let n = 0
const test = (name, fn) => { try { fn(); n++ } catch (e) { console.error(`FAIL ${name}\n${e.message}`); process.exitCode = 1 } }

const DATE = '2026-01-05'
const add = (s, k) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10) }
const prof = (j, o = {}) => ({ id: 'a', name: 'A', goal: 'active', level: 'inter', limits: [], days: 3, length: 45, journeyId: j.id, progress: {}, completed: [], history: [], weights: [], pbs: {}, points: 0, volume: 1, rest: 75, ladders: 3, ...o, tiers: { ...START_TIERS[o.level || 'inter'], ...o.tiers }, mastery: {} })
const build = (j, i, p, date = DATE) => buildSession(j, i, p, {}, { date })

test('the same person gets the same session twice, so a difference is always a real change', () => {
  for (const j of JOURNEYS) for (const i of [0, 1, 5]) assert.deepEqual(build(j, i, prof(j)), build(j, i, prof(j)), `${j.id} ${i}`)
})
test('building a session does not change the person', () => {
  for (const j of JOURNEYS) { const p = prof(j), before = structuredClone(p); build(j, 1, p); assert.deepEqual(p, before, j.id) }
})
test('every session has main moves to compare', () => {
  for (const j of JOURNEYS) for (const i of [0, 1, 5]) assert.ok(mainMoves(build(j, i, prof(j))).length, `${j.id} ${i}`)
})

// ---------- the comparison, by hand ----------
const step = (ex, amount, o = {}) => ({ ex, type: EX[ex].type, amount, section: 'core', block: 1, round: 1, rounds: 1, rest: 75, tree: null, swapped: null, ...o })
const ses = (...steps) => ({ steps, split: null })
const thrice = (ex, amount, o) => [1, 2, 3].map((round) => step(ex, amount, { round, rounds: 3, ...o }))
test('the comparison names reps, holds, rounds, rest, other moves and moves left out', () => {
  assert.deepEqual(nextDiff(ses(step('pushup', 8)), ses(step('pushup', 7))), [{ kind: 'reps', id: 'pushup', from: 8, to: 7, dir: 'down' }])
  assert.deepEqual(nextDiff(ses(step('plank', 30)), ses(step('plank', 35))), [{ kind: 'hold', id: 'plank', from: 30, to: 35, dir: 'up' }])
  assert.deepEqual(nextDiff(ses(...thrice('squat', 12)), ses(...thrice('squat', 12).slice(1))), [{ kind: 'rounds', id: 'squat', from: 3, to: 2, dir: 'down' }])
  assert.deepEqual(nextDiff(ses(step('squat', 12)), ses(step('squat', 12, { rest: 90 }))), [{ kind: 'rest', from: 75, to: 90, dir: '' }])
  assert.deepEqual(nextDiff(ses(step('pushup', 8)), ses(step('knee_pushup', 10))), [{ kind: 'swap', id: 'pushup', to_id: 'knee_pushup', from: 8, to: 10, dir: 'down' }])
  assert.deepEqual(nextDiff(ses(step('pushup', 8), step('squat', 12)), ses(step('squat', 12))), [{ kind: 'out', id: 'pushup', from: 8, to: 0, dir: 'down' }])
  assert.deepEqual(nextDiff(ses(step('squat', 12)), ses(step('squat', 12))), [])
})
test('a rung up is one step, also for the easier move beside it', () => {
  const rows = nextDiff(ses(step('pushup', 12), step('squat', 12), step('knee_pushup', 10)), ses(step('diamond_pushup', 7), step('squat', 12), step('pushup', 10)))
  assert.deepEqual(rows.map((r) => [r.kind, r.id, r.to_id, r.dir]), [['swap', 'pushup', 'diamond_pushup', 'up'], ['swap', 'knee_pushup', 'pushup', 'up']])
})
test('warm-up and cool-down never count as a change', () => {
  assert.deepEqual(nextDiff(ses(step('squat', 8, { section: 'warm' }), step('pushup', 8)), ses(step('squat', 10, { section: 'warm' }), step('pushup', 8))), [])
})

// ---------- every day, every rating ----------
// Read from the built session, apart from the comparison: does it hold what the row says?
const work = (s) => s.steps.filter((x) => !['warm', 'cool'].includes(x.section))
const has = (s, id, amount) => work(s).some((x) => x.ex === id && (x.type === 'emom' ? x.reps ?? x.hold : x.amount) === amount)
const setsOf = (s, id) => work(s).filter((x) => x.ex === id).length
function truth(r, before, after, at, all) {
  const ok = r.kind === 'reps' || r.kind === 'hold' ? has(before, r.id, r.from) && has(after, r.id, r.to) && r.from !== r.to
    : r.kind === 'rounds' ? setsOf(before, r.id) === r.from && setsOf(after, r.id) === r.to && r.from !== r.to
    : r.kind === 'rest' ? before.steps.some((x) => x.rest === r.from) && after.steps.some((x) => x.rest === r.to) && r.from !== r.to
    : r.kind === 'swap' ? has(before, r.id, r.from) && has(after, r.to_id, r.to)
    : r.kind === 'out' ? has(before, r.id, r.from) && !work(after).some((x) => x.ex === r.id)
    : r.kind === 'in' ? has(after, r.id, r.to) && !work(before).some((x) => x.ex === r.id) : false
  assert.ok(ok, `${at}: announced ${JSON.stringify(r)}, not in the session`)
  assert.ok(stillTrue(r, after, all), `${at}: ${JSON.stringify(r)} is true but would be hidden`)
}
// Easier, counted without the comparison: not more sets in all, and no move in the workout with more to do
// than before, unless it stands in for one that rests now.
const most = (s) => { const m = {}; for (const x of s.steps) if (x.section === 'core') m[x.ex] = Math.max(m[x.ex] || 0, x.type === 'emom' ? x.reps ?? x.hold : x.amount); return m }
const loads = (s) => work(s).filter((x) => x.section !== 'drill' || EX[x.ex].area !== 'mobility').length // hard sets; stretches are no load
function eased(before, after, at) {
  const [n0, n1] = [loads(before), loads(after)]
  assert.ok(n1 <= n0, `${at}: more sets than before, ${n0} → ${n1}`)
  const was = most(before), is = most(after)
  for (const id in is) if (was[id] && is[id] > was[id]) assert.ok(after.steps.some((x) => x.ex === id && x.swapped), `${at}: ${id} asks for more than before, ${was[id]} → ${is[id]}`)
}
const RATINGS = []
for (const rpe of [1, 2, 3, 4, 5]) for (const tech of [1, 2, 3]) RATINGS.push({ rpe, tech })
for (const rpe of [2, 3, 4]) for (const how of ['hard', 'pain']) for (const which of [0, 1]) RATINGS.push({ rpe, tech: 1, how, which })
const PARTS = ['wrists', 'knees', 'back', 'shoulders', 'other']
const secs = (x) => (x.type === 'reps' ? x.amount * EX[x.ex].spr : x.amount)
function setsByPattern(s) {
  const loop = s.steps.filter((x) => x.loop).reduce((a, x) => a + secs(x), 0)
  const c = {}
  for (const x of work(s)) if (PATTERN[x.ex]) c[PATTERN[x.ex]] = (c[PATTERN[x.ex]] || 0) + (x.loop ? Math.ceil((s.cap * 0.85) / Math.max(60, loop)) : 1)
  return c
}
const CAP = { beginner: 8, inter: 10, advanced: 12 }

const tally = { easier: 0, harder: 0, same: 0, test: 0, later: 0, full: 0, mixed: 0, long: 0 }
let rated = 0, lights = 0
function rateDay(p, j, i, s, done, date, at, r) {
  const q = structuredClone(p)
  const h = q.history.at(-1)
  const moves = mainMoves(s)
  const m = r.how && moves[r.which ? moves.length - 1 : 0]
  const flagged = m ? [{ ...m, how: r.how, ...(r.how === 'pain' && { part: PARTS[(i + r.rpe) % 5] }) }] : []
  const here = `${at} rated ${r.rpe}/${r.tech}${m ? ` ${r.how} ${m.ex}` : ''}`
  const was = structuredClone(q)
  rateWorkout(q, h, { rpe: r.rpe, tech: r.tech, flagged }, { today: date, now: Date.parse(date) })
  rated++
  const days = plannedDays(was, date)
  const first = days[0]
  assert.ok(first && first.idx === i + 1, `${here}: the next session is the next one in the journey`)
  const target = h.next
  assert.ok(target, `${here}: nothing said about the next workout`)
  const last = totalSessions(j, p) - 1
  if (first.idx === last) { assert.equal(target.say, 'test', here); assert.deepEqual(h.diff, [], here); tally.test++; return }
  const day = days.find((d) => d.idx === target.idx)
  const a = build(j, target.idx, was, day.date), b = build(j, target.idx, q, day.date)
  for (const row of h.diff) truth(row, a, b, here, h.diff)
  // The light day that comes next never gets more sets or rounds from a rating, whatever the answer, and no
  // light day gets a longer Peak. (Later ones keep their share of a week that can have another extra pair.)
  for (const [k, d] of days.slice(0, 3).entries()) {
    const x = build(j, d.idx, was, d.date), y = build(j, d.idx, q, d.date)
    if (!x.light || x.benchmark) continue
    if (!k) { assert.ok(loads(y) <= loads(x), `${here}: the light #${d.idx} goes from ${loads(x)} to ${loads(y)} hard sets`); lights++ }
    assert.ok(!x.split || SPLITS.indexOf(y.split) <= SPLITS.indexOf(x.split), `${here}: the light #${d.idx} gets a longer Peak`)
  }
  // Nothing real is kept quiet either.
  assert.deepEqual(h.diff, nextDiff(a, b), here)
  const downs = h.diff.filter((x) => x.dir === 'down'), ups = h.diff.filter((x) => x.dir === 'up')
  const hard = r.rpe >= 4 || r.tech === 3
  if (hard || flagged.length) {
    assert.equal(target.idx, i + 1, `${here}: the very next session has to change`)
    assert.ok(downs.length, `${here}: nothing got easier ${JSON.stringify(h.diff)}`)
    assert.equal(ups.length, 0, `${here}: something got harder ${JSON.stringify(ups)}`)
    eased(a, b, here)
    // Less than planned can still be more than the workout just done: then the page says so.
    const longer = b.work > h.work * 1.25
    assert.equal(!!target.long, longer, `${here}: ${h.work} s of hard work, then ${b.work} s`)
    if (longer) tally.long++
    if (!flagged.length) assert.ok(b.light || b.minutes >= Math.min(a.minutes, b.target * 0.65), `${here}: cut from ${a.minutes} to ${b.minutes} min`)
    tally.easier++
  } else if (r.rpe <= 2 && r.tech === 1) {
    // Nothing to add: a whole Peak with no extra work, and only the closing test after it.
    if (target.wait === 'light' && target.idx === i + 1) { assert.ok(a.light && !days.some((d) => d.idx > target.idx && d.idx < last), `${here}: a full day after the light one could have answered`); tally.full++; return }
    if (target.wait === 'full' && target.say === 'same') { assert.ok(a.peakId && a.split === 'summit' && !a.accessory && !days.some((d) => d.idx > target.idx && d.idx < last), `${here}: says there is no room for more`); tally.full++; return }
    assert.ok(ups.length, `${here}: nothing went up ${JSON.stringify(h.diff)}`)
    if (downs.length) { tally.mixed++; if (process.argv.includes("--mix")) console.log("MIX", here, target.idx - i, JSON.stringify(h.diff)) }
    tally.harder++
    if (target.idx !== i + 1) { tally.later++; assert.equal(target.wait, build(j, i + 1, was, first.date).light ? 'light' : 'full', `${here}: why it waits`) }
  } else {
    if (r.tech === 2) assert.equal(ups.length, 0, `${here}: form slipped and something went up ${JSON.stringify(ups)}`)
    if (!downs.length && !ups.length) tally.same++
  }
  const says = { less: downs.length && !ups.length, more: ups.length && !downs.length, mix: ups.length && downs.length, same: !ups.length && !downs.length }
  assert.ok(says[target.say], `${here}: says "${target.say}" for ${JSON.stringify(h.diff)}`)
  // Still a session that keeps the rules.
  for (const [k, v] of Object.entries(setsByPattern(b))) assert.ok(v <= CAP[p.level], `${here}: ${k} ${v} sets`)
  for (const x of b.steps) assert.ok(x.type === 'time' ? x.amount <= 90 || x.ex === 'breathing' : x.type === 'emom' || ((x.amount >= 3 || x.section === 'drill') && x.amount <= 60), `${here}: ${x.ex} ${x.amount}`)
  assert.ok(b.minutes <= { 30: 34, 45: 49, 60: 65 }[p.length], `${here}: ${b.minutes} min`)
  // A Peak keeps its recipe: only its rounds change.
  if (b.peakId && !flagged.length) assert.ok(b.steps.filter((x) => x.timed).length === splitRounds(PMAP[b.peakId], b.split) * PMAP[b.peakId].items.length, here)
  // The one after that is not held back or pushed by this rating's one-off change.
  const { nudge, ...plain } = q
  if (nudge?.idx === target.idx && target.idx + 1 < last) assert.deepEqual(build(j, target.idx + 1, q, day.date), build(j, target.idx + 1, plain, day.date), `${here}: a one-off change stays with its session`)
}

const MOODS = { steady: () => [3, 1], tired: (i) => (i % 3 ? [4, 1] : [5, 1]), keen: () => [1, 1] }
// Days that only the full run found once: a Peak with other moves standing in, extra work that changed
// ladders, and the fullest hour. They are always rated.
const KNOWN = { 'strength advanced L30 d3 steady': 21, 'strength advanced L60 d5 steady': 37, 'strength advanced L30 d4 tired': 21, 'strength advanced L60 d6 tired': 45, 'express advanced L60 d4 tired': 19 }
let seen = 0
let kind = -1
const failed = []
for (const j of JOURNEYS) for (const level of ['beginner', 'inter', 'advanced']) for (const length of [30, 45, 60]) for (const days of [2, 3, 4, 5, 6]) for (const [mood, rate] of Object.entries(MOODS)) {
  kind++
  const known = KNOWN[`${j.id} ${level} L${length} d${days} ${mood}`]
  if (known === undefined || ALL) if (ALL ? kind % OF !== PART - 1 : Object.keys(MOODS).indexOf(mood) !== Math.floor(kind / 3) % 3) continue
  const p = prof(j, { level, length, days })
  const total = totalSessions(j, p)
  try {
    for (let i = 0; i < total - 1; i++) {
      const date = add(DATE, Math.floor(i / days) * 7 + TRAIN_DAYS[days][i % days])
      const s = build(j, i, p, date)
      const done = {}
      for (const x of work(s)) if (x.type !== 'emom') done[x.ex] = Math.max(done[x.ex] || 0, x.amount)
      const h = { id: Date.parse(date), date, title: s.title, jid: j.id, idx: i, pid: s.forTime ? s.peakId : null, split: s.split, minutes: s.minutes, seconds: s.seconds, kcal: 1, points: 1, trees: s.trees, plan: s.plan, light: s.light, quiet: s.quiet, moves: mainMoves(s), done, work: s.work }
      p.history = [...p.history.slice(-3), h]
      p.progress[j.id] = i + 1
      seen++
      if (ALL || seen % 16 === 0 || i === 0 || (s.light && seen % 5 === 0) || (i === total - 2 && seen % 3 === 0) || i === known) for (const r of RATINGS) { try { rateDay(p, j, i, s, done, date, `${j.id} ${level} L${length} d${days} ${mood} #${i + 1}/${total}`, r) } catch (e) { failed.push(e.message.split('\n')[0]) } }
      const [rpe, tech] = rate(i)
      rateWorkout(p, h, { rpe, tech, flagged: [] }, { today: date, now: Date.parse(date) })
    }
    n++
  } catch (e) { console.error(`FAIL ${e.message.split('\n')[0]}`); process.exitCode = 1 }
}

for (const m of failed.slice(0, process.argv.includes('--list') ? 1e9 : 20)) console.error(`FAIL ${m}`)
if (failed.length) { console.error(`${failed.length} of ${rated} ratings`); process.exitCode = 1 }

// An easy answer may cost a set of the extra work when the hour is full (the page says so). It has to stay
// rare: about 5% of the days in the usual run, about 8% of all days.
if (tally.mixed > tally.harder * (ALL ? 0.1 : 0.06)) { console.error(`FAIL easy answers that also took something away: ${tally.mixed} of ${tally.harder}`); process.exitCode = 1 }

// ---------- the days that are special ----------
const finished = (j, i, o = {}, date = DATE) => {
  const p = prof(j, { ...o, progress: { [j.id]: i } })
  const s = build(j, i, p, date)
  const done = {}
  for (const x of work(s)) if (x.type !== 'emom') done[x.ex] = x.amount
  const h = { id: Date.parse(date), date, title: s.title, jid: j.id, idx: i, pid: null, trees: s.trees, plan: s.plan, light: s.light, quiet: s.quiet, moves: mainMoves(s), done }
  return { p: { ...p, history: [h], progress: { [j.id]: i + 1 } }, h, s }
}
const give = (x, rpe, tech = 1, flagged = [], today = x.h.date) => { rateWorkout(x.p, x.h, { rpe, tech, flagged }, { today, now: Date.parse(today) }); return x }
test('a Peak that comes after a hard day is climbed at an easier camp', () => {
  let lower = 0
  for (const j of JOURNEYS) for (const level of ['inter', 'advanced']) for (let i = 0; i < totalSessions(j, prof(j)) - 2; i++) {
    const x = finished(j, i, { level })
    const a = build(j, i + 1, x.p, '2026-01-07')
    if (!a.peakId || a.split === 'base') continue
    for (const rpe of [4, 5]) {
      const y = structuredClone(x); y.h = y.p.history[0]; give(y, rpe)
      const b = build(j, i + 1, y.p, '2026-01-07')
      assert.equal(b.peakId, a.peakId)
      assert.ok(SPLITS.indexOf(b.split) < SPLITS.indexOf(a.split), `${j.id} ${level} #${i + 1} ${a.split} → ${b.split}`)
      assert.ok(y.h.diff.some((r) => r.kind === 'rounds' && r.split?.[0] === a.split && r.split[1] === b.split), JSON.stringify(y.h.diff))
      lower++
    }
  }
  assert.ok(lower > 20, `${lower}`)
})
test('a Peak rated hard comes with the advice to take an easier camp, down to Base Camp', () => {
  assert.equal(campAdvice({ pid: 'nilgiri', split: 'summit', rpe: 4, tech: 1 }), 'ridge')
  assert.equal(campAdvice({ pid: 'nilgiri', split: 'ridge', rpe: 5, tech: 1 }), 'base')
  assert.equal(campAdvice({ pid: 'nilgiri', split: 'summit', rpe: 3, tech: 3 }), 'ridge')
  for (const h of [{ pid: 'nilgiri', split: 'base', rpe: 5 }, { pid: 'nilgiri', split: 'summit', rpe: 3, tech: 1 }, { pid: null, rpe: 5 }]) assert.equal(campAdvice(h), null)
})
test('a Peak or drill done on its own also changes the next workout of the journey', () => {
  for (const pk of PEAKS) for (const rpe of [1, 4, 5]) {
    const x = finished(JMAP.strength, 1)
    const s = buildSession(pk, 0, x.p, {}, { split: 'ridge', date: DATE })
    const h = { id: 5, date: DATE, title: s.title, jid: null, idx: null, pid: pk.id, split: 'ridge', trees: s.trees, plan: s.plan, light: null, quiet: false, moves: mainMoves(s), done: {} }
    x.p.history.push(h)
    const at = x.p.progress.strength
    rateWorkout(x.p, h, { rpe, tech: 1, flagged: [] }, { today: DATE, now: 5 })
    assert.equal(h.next.idx, at)
    assert.ok(h.diff.some((r) => r.dir === (rpe === 1 ? 'up' : 'down')), `${pk.id} ${rpe}`)
  }
})
test('a second rating before the next session adds to the first, and takes nothing back that was promised', () => {
  const x = give(finished(JMAP.strength, 1), 4)
  const first = build(JMAP.strength, 2, x.p, '2026-01-07')
  const extra = { id: 9, date: DATE, title: { en: 'x' }, jid: null, pid: 'nilgiri', split: 'base', trees: [], plan: {}, moves: [], done: {} }
  x.p.history.push(extra)
  const keep = structuredClone(x)
  rateWorkout(x.p, extra, { rpe: 3, tech: 1, flagged: [] }, { today: DATE, now: 9 })
  assert.ok(!nextDiff(first, build(JMAP.strength, 2, x.p, '2026-01-07')).some((r) => r.dir === 'up' && x.h.diff.some((d) => d.id === r.id)), 'an ordinary extra workout undoes the easing')
  rateWorkout(keep.p, keep.p.history[1], { rpe: 5, tech: 1, flagged: [] }, { today: DATE, now: 9 })
  assert.ok(nextDiff(first, build(JMAP.strength, 2, keep.p, '2026-01-07')).some((r) => r.dir === 'down'))
})
test('the first session of a journey is a test: it stays the same, and the one after it changes', () => {
  for (const j of JOURNEYS) for (const [rpe, dir] of [[1, 'up'], [5, 'down']]) {
    const p = prof(j)
    const h = { id: 5, date: DATE, title: { en: 'x' }, jid: null, pid: 'nilgiri', split: 'ridge', trees: [], plan: {}, moves: [], done: {} }
    p.history.push(h)
    const was = structuredClone(p)
    rateWorkout(p, h, { rpe, tech: 1, flagged: [] }, { today: DATE, now: 5 })
    assert.deepEqual(build(j, 0, p).steps.filter((x) => x.timed), build(j, 0, was).steps.filter((x) => x.timed))
    assert.deepEqual([h.next.idx, h.next.wait], [1, 'test'], j.id)
    assert.ok(h.diff.some((r) => r.dir === dir), j.id)
  }
})
test('a finished journey has no next workout to promise', () => {
  const j = JMAP.express
  const x = finished(j, totalSessions(j, prof(j)) - 1)
  give(x, 5)
  assert.deepEqual([x.h.next, x.h.diff], [{ say: 'end' }, []])
})
test('a rating given days later is about the session that is next on that day', () => {
  const x = finished(JMAP.strength, 1)
  give(x, 4, 1, [], add(DATE, 14)) // by now the next one is the light session after a break
  const [d] = plannedDays(x.p, add(DATE, 14))
  const s = build(JMAP.strength, 2, x.p, d.date)
  assert.equal(s.light, 'comeback')
  for (const r of x.h.diff) assert.ok(stillTrue(r, s, x.h.diff), JSON.stringify(r))
  assert.ok(x.h.diff.some((r) => r.dir === 'down'))
})
test('easy on a day of coming back adds nothing, and the finish says why', () => {
  for (const j of JOURNEYS) for (const level of ['beginner', 'inter', 'advanced']) for (const i of [3, 5, 8]) {
    const date = '2026-02-20', next = '2026-02-22', p = prof(j, { level, progress: { [j.id]: i }, history: [{ id: 1, date: DATE, title: { en: 'x' }, minutes: 30 }] })
    const s = build(j, i, p, date)
    assert.deepEqual([s.light, s.back], ['comeback', 1])
    const h = { id: 2, date, title: s.title, jid: j.id, idx: i, trees: s.trees, plan: s.plan, light: s.light, moves: mainMoves(s), done: s.plan, work: s.work }
    p.history.push(h); p.progress[j.id] = i + 1
    const was = build(j, i + 1, p, next)
    rateWorkout(p, h, { rpe: 1, tech: 1, flagged: [] }, { today: date, now: 3 })
    const b = build(j, i + 1, p, next)
    assert.equal(h.next.wait, 'back')
    assert.ok(!h.diff.some((r) => r.dir === 'up') && b.work <= was.work, `${j.id} ${level} ${i}: ${was.work} → ${b.work}`)
  }
})
test('an unrated workout changes nothing and promises nothing', () => {
  const x = finished(JMAP.strength, 1)
  assert.equal(x.h.diff, undefined)
  assert.deepEqual(build(JMAP.strength, 2, x.p), build(JMAP.strength, 2, { ...x.p, history: x.p.history.map(({ moves, ...h }) => h) }))
})
test('rating again is refused: the first answer counts', () => {
  const x = give(finished(JMAP.strength, 1), 4)
  const one = structuredClone(x.p)
  give(x, 1)
  assert.deepEqual(x.p, one)
})
test('a row that the session no longer holds is recognised', () => {
  const s = ses(...thrice('squat', 12))
  assert.ok(!stillTrue({ kind: 'reps', id: 'squat', from: 14, to: 13 }, s))
  assert.ok(!stillTrue({ kind: 'out', id: 'squat', from: 14, to: 0 }, s))
  assert.ok(!stillTrue({ kind: 'rounds', id: 'squat', from: 4, to: 2 }, s))
  assert.ok(!stillTrue({ kind: 'nonsense' }, s) && !stillTrue(null, s))
})

test('what the recap shows is checked against the plan as it is now', () => {
  const x = give(finished(JMAP.strength, 1), 4)
  const now = changesNow(x.p, x.h, DATE)
  assert.deepEqual([now.say, now.rows], ['less', x.h.diff])
  // Something else changed the plan: what is no longer true is not shown.
  const y = structuredClone(x.p)
  y.nudge = undefined; y.volume = 1.6
  const later = changesNow(y, y.history[0], DATE)
  assert.ok(later.rows.length < x.h.diff.length)
  for (const r of later.rows) assert.ok(stillTrue(r, later.session, y.history[0].diff))
  // That workout is done, or an earlier version saved the rating.
  assert.equal(changesNow({ ...x.p, progress: { strength: 3 } }, x.h, DATE), null)
  assert.equal(changesNow(x.p, { id: 1, rpe: 3, fb: {} }, DATE), null)
})

// ---------- the finish page ----------
const entry = (id, o = {}) => ({ id, date: add('2026-01-05', id), title: { en: 'Push Day' }, reps: 100, ...o })
test('the comparison with the last time is true, and never bad news', () => {
  const at = (...list) => compareLast({ history: list }, list.at(-1))
  assert.deepEqual(at(entry(1)), { kind: 'first' })
  assert.deepEqual(at(entry(1), entry(2, { title: { en: 'Leg Day' } })), { kind: 'first' })
  assert.deepEqual(at(entry(1), entry(2, { title: { en: 'Leg Day' }, reps: 900 }), entry(3, { reps: 112 })), { kind: 'more', of: 'reps', n: 12 })
  assert.deepEqual(at(entry(1), entry(2)), { kind: 'same', of: 'reps' })
  assert.deepEqual(at(entry(1), entry(2, { reps: 80 })), { kind: 'count', n: 2 })
  assert.deepEqual(at(entry(1, { loops: 5 }), entry(2, { loops: 7, reps: 50 })), { kind: 'more', of: 'rounds', n: 2 })
  assert.deepEqual(at(entry(1, { light: 'deload', reps: 60 }), entry(2)), { kind: 'count', n: 2 })
  assert.deepEqual(at(entry(1, { pid: 'nilgiri', split: 'base' }), entry(2, { pid: 'nilgiri', split: 'summit' })), { kind: 'first' })
})
test('the week counts days, not workouts, up to this one', () => {
  const list = [entry(0), entry(0.5, { date: '2026-01-05' }), entry(2), entry(7)]
  assert.deepEqual(list.map((h) => weekOf({ history: list, days: 3 }, h).n), [1, 1, 2, 1])
})
test('the picture shows a move of the main workout, never of the drill', () => {
  for (const j of JOURNEYS) for (let i = 0; i < 12; i++) {
    const s = build(j, i, prof(j)), h = { moves: mainMoves(s), trees: s.trees }
    const lead = leadMove(h)
    assert.ok(s.steps.some((x) => x.section === 'core' && (x.block || 1) === 1 && x.ex === lead), `${j.id} ${i} ${lead}`)
  }
  assert.equal(leadMove({ moves: [{ ex: 'bird_dog', tree: null }, { ex: 'pushup', tree: 'push' }], trees: ['push'] }), 'pushup')
  assert.equal(leadMove({ moves: [] }), null)
})

// ---------- two phones ----------
const state = (p) => migrate({ v: 2, lang: 'en', profiles: [structuredClone(p)], activeId: 'a', settings: {} })
test('two phones rate two workouts: what is still shown is what the session holds', () => {
  const x = finished(JMAP.strength, 1)
  for (const [ra, rb] of [[4, 1], [1, 5], [5, 5], [2, 3]]) {
    const mk = (id, rpe) => {
      const y = structuredClone(x.p)
      const h = { id, date: DATE, title: { en: 'x' }, jid: null, pid: 'nilgiri', split: 'base', minutes: 5, kcal: 1, points: 1, trees: [], plan: {}, moves: [], done: {} }
      y.history.push(h)
      rateWorkout(y, h, { rpe, tech: 1, flagged: [] }, { today: DATE, now: id })
      y.coachAt = id
      return state(y)
    }
    const a = mk(Date.parse(DATE) + 10, ra), b = mk(Date.parse(DATE) + 20, rb)
    for (const m of [merge(a, b), merge(b, a)]) {
      const p = m.profiles[0]
      const s = build(JMAP.strength, 2, p, '2026-01-07')
      const last = p.history.at(-1)
      assert.equal(last.rpe, rb)
      assert.ok(last.diff.every((r) => stillTrue(r, s, last.diff)), 'the later rating is the one that counts')
    }
  }
})

if (!process.exitCode) console.log(`What changes next time: ${n} checks hold over ${rated} ratings. ${tally.easier} made the next workout easier (${tally.long} said it still holds more work than the last), ${tally.harder} harder (${tally.later} of them one workout later, after a day that was full or light), ${tally.same} left it as it was and said so, ${tally.test} came before the closing test. ${lights} light days got no more sets.`)
