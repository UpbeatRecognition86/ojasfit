// The week gate: where sessions fall (src/lib/week.js) and what the coach says about it (src/lib/coach.js).
// People who train, miss days, train extra or come back late are played day by day; every morning the
// strip, the count and the sentence have to agree. Usage: node scripts/check-week.mjs
import assert from 'node:assert/strict'
import { TRAIN_DAYS, daysPerWeek, buildSession, mainMoves, totalSessions } from '../src/lib/plan.js'
import { planWeek, plusDays, mondayOf, daysBetween } from '../src/lib/week.js'
import { coachSay, changesIn, adaptChange, changeLine, isNew } from '../src/lib/coach.js'
import { nextDiff, plannedDays, rateWorkout } from '../src/lib/nextdiff.js'
import { dowOf } from '../src/lib/dates.js'
import { JOURNEYS } from '../src/data/journeys.js'
import { EX, START_TIERS } from '../src/data/exercises.js'
import WORDS, { TIPS } from '../src/lib/i18n/home.js'

let n = 0
const test = (name, fn) => { try { fn(); n++ } catch (e) { console.error(`FAIL ${name}\n${e.message}`); process.exitCode = 1 } }
const MON = '2026-01-05'
const day = (k) => plusDays(MON, k) // 0 is a Monday
const person = (days, dates = [], o = {}) => ({ name: 'Asha', days, history: dates.map((date, k) => ({ id: k + 1, date, minutes: 30, title: { en: 'X', hi: 'X' } })), ...o })
const week = (p, today, o) => planWeek(p, today, { idx: 3, left: 30, ...o })
const planned = (w, from = 0) => w.days.filter((d) => d.kind === 'session').map((d) => daysBetween(MON, d.date)).filter((k) => k >= from)
const kindOn = (w, date) => w.days.find((d) => d.date === date)?.kind
const longAgo = plusDays(MON, -9) // an earlier workout, so that nobody is new; a Saturday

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

// ---------- Single mornings ----------
test('someone on schedule trains on the usual days', () => {
  for (const d of [2, 3, 4, 5, 6]) assert.deepEqual(planned(week(person(d, [longAgo]), day(0))).filter((k) => k < 7), TRAIN_DAYS[d], `${d} days`)
})
test('after Monday and Wednesday, Thursday is for rest and Friday is planned', () => {
  const w = week(person(3, [longAgo, day(0), day(2)]), day(3))
  assert.equal(kindOn(w, day(3)), 'rest')
  assert.deepEqual(planned(w).filter((k) => k < 7), [4])
  assert.deepEqual([w.done, w.todo, w.moved], [2, 1, null])
})
test('a missed Wednesday moves to Thursday, and the next one is not on Friday', () => {
  const w = week(person(3, [longAgo, day(0)]), day(3))
  assert.deepEqual(planned(w).filter((k) => k < 7), [3, 5])
  assert.equal(w.moved, day(2))
})
test('a missed Monday: it is Monday\'s workout that is on Tuesday, and still on Wednesday', () => {
  assert.equal(week(person(3, [longAgo]), day(1)).moved, day(0))
  assert.equal(week(person(3, [longAgo]), day(2)).moved, day(0))
})
test('nothing from last week is owed on Monday', () => assert.equal(week(person(3, [longAgo]), day(0)).moved, null))
test('late in the week the plan is smaller, not crowded', () => {
  const w = week(person(3, [longAgo]), day(5)) // Saturday
  assert.deepEqual(planned(w).filter((k) => k < 7), [5])
  assert.deepEqual([w.done, w.todo, w.goal], [0, 1, 3])
})
test('an extra day counts, and pushes the next one away from it', () => {
  const w = week(person(3, [longAgo, day(0), day(1)]), day(2))
  assert.equal(kindOn(w, day(2)), 'rest')
  assert.deepEqual(planned(w).filter((k) => k < 7), [4])
})
test('once the goal is met the rest of the week is free', () => {
  for (const d of [2, 3, 4, 5, 6]) {
    const w = week(person(d, [longAgo, ...Array.from({ length: d }, (_, k) => day(k))]), day(Math.min(6, d)))
    assert.deepEqual([w.todo, planned(w).filter((k) => k < 7).length], [0, 0], `${d} days`)
  }
})
test('two workouts on one day are one trained day', () => {
  const w = week(person(3, [longAgo, day(0), day(0)]), day(0))
  assert.equal(w.done, 1)
  assert.equal(w.days.find((d) => d.date === day(0)).entries.length, 2)
})
test('the first workout ever is today, whatever day it is, and the day after is free', () => {
  for (const d of [2, 3, 4, 5, 6]) for (let k = 0; k < 7; k++) {
    const w = planWeek(person(d), day(k), { idx: 0, left: 24 })
    assert.deepEqual([kindOn(w, day(k)), kindOn(w, day(k + 1)), w.moved, w.away], ['session', 'rest', null, null], `${d} days, day ${k}`)
    const after = planWeek(person(d, [day(k)]), day(k), { idx: 1, left: 23 })
    assert.equal(kindOn(after, day(k + 1)), 'rest', `${d} days, trained on day ${k}`)
  }
})
test('sessions are numbered in order, and the journey ends after the last', () => {
  const w = planWeek(person(3, [longAgo]), day(0), { idx: 20, left: 2 })
  assert.deepEqual(w.days.filter((d) => d.idx != null).map((d) => d.idx), [20, 21])
  assert.equal(w.days.filter((d) => d.kind === 'end').length, 1)
  assert.equal(kindOn(w, day(4)), 'end')
  assert.equal(kindOn(planWeek(person(3, [longAgo]), day(1), { idx: 24, left: 0 }), day(1)), 'end')
  const done = planWeek(person(3, [longAgo, day(1)]), day(1), { idx: 24, left: 0 })
  assert.deepEqual([kindOn(done, day(1)), kindOn(done, day(2)), done.todo], ['done', 'end', 0])
})
test('the strip runs from two weeks back to a week ahead, every day once', () => {
  for (const today of ['2026-12-31', '2027-01-01', '2028-02-29', '2026-03-01', '2026-11-30']) {
    const w = week(person(3, ['2025-01-01']), today)
    assert.deepEqual(w.days.map((d) => d.date), Array.from({ length: 22 }, (_, k) => plusDays(today, k - 14)), today)
  }
  assert.equal(week(person(3), MON).days[0].date, MON, 'a new person has no empty weeks behind')
  // The strip shows the week the line above it counts, so all of it is there whatever day it is.
  for (let k = 0; k < 7; k++) for (const p of [person(3), person(3, [day(k)])]) {
    const dates = week(p, day(k)).days.map((d) => d.date)
    for (let d = 0; d < 7; d++) assert.ok(dates.includes(day(d)), `day ${d} of the week is missing on day ${k}`)
  }
})
test('a week over the border of a month or a year is one week', () => {
  const w = week(person(3, ['2026-12-20', '2026-12-28', '2026-12-30']), '2027-01-01') // a Friday
  assert.deepEqual([w.done, w.todo, kindOn(w, '2027-01-01')], [2, 1, 'session'])
  assert.equal(mondayOf('2027-01-01'), '2026-12-28')
  assert.equal(mondayOf('2028-03-01'), '2028-02-28')
})
test('the phone\'s time zone and summer time make no difference', () => {
  const p = person(4, ['2026-03-20', '2026-03-23', '2026-03-24', '2026-10-24', '2026-11-01'])
  const all = () => ['2026-03-08', '2026-03-28', '2026-03-29', '2026-03-30', '2026-10-25', '2026-10-26', '2026-11-01', '2026-11-02'].map((d) => JSON.stringify(week(p, d)))
  const home = process.env.TZ
  const want = all()
  for (const tz of ['Asia/Kolkata', 'America/New_York', 'Europe/London', 'America/Sao_Paulo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) { process.env.TZ = tz; assert.deepEqual(all(), want, tz) }
  if (home === undefined) delete process.env.TZ; else process.env.TZ = home
})
test('flying west: a workout dated tomorrow counts once and today is not crowded', () => {
  const w = week(person(3, [longAgo, day(3)]), day(2))
  assert.deepEqual([w.done, kindOn(w, day(2)), kindOn(w, day(3))], [1, 'rest', 'done'])
})
test('old and odd profiles still get a week', () => {
  for (const p of [{}, { history: [] }, { days: 0, history: [{}, null, { date: 'x' }, { date: day(0) }] }, { days: 7, history: [{ date: '2019-02-28' }] }, { days: '4', history: [] }]) {
    const w = planWeek(p, day(2), { left: 5 })
    assert.ok(w.days.length >= 9 && w.goal >= 2 && w.goal <= 6, JSON.stringify(p))
  }
})
test('other days a week from now on: the plan follows at once', () => {
  const w = week(person(5, [longAgo, day(0), day(2)]), day(3))
  assert.equal(w.done + w.todo, 5)
  assert.deepEqual([week(person(2, [longAgo, day(0), day(2)]), day(3)).todo], [0])
})

// ---------- Twelve weeks, day by day ----------
const LIMIT = { 2: 1, 3: 1, 4: 2, 5: 3, 6: 6 }
const rng = (seed) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const KEEPS = { always: () => 1, mostly: () => 0.8, seldom: () => 0.4, waves: (k) => (Math.floor(k / 14) % 2 ? 0.1 : 0.9) }
const REST = ['say_rest', 'say_goalMet', 'say_restOn', 'say_nothing']
const GOAL = ['say_goalMet', 'say_weeks']
let sentences = 0
let answers = 0

function check(p, today, w, said, at) {
  const now = w.days.find((d) => d.date === today)
  const mon = mondayOf(today)
  const real = new Set(p.history.filter((h) => h.date >= mon && h.date <= plusDays(mon, 6)).map((h) => h.date)).size
  const inWeek = w.days.filter((d) => d.date >= mon && d.date <= plusDays(mon, 6))
  assert.equal(w.done, real, `${at}: the count is of days trained`)
  assert.equal(inWeek.filter((d) => d.kind === 'session').length, w.todo, `${at}: the strip shows what is still planned`)
  assert.ok(w.done + w.todo <= Math.max(w.goal, w.done), `${at}: never more than the person chose`)
  // No day is planned into a longer row than the plan allows, days trained included.
  for (const [k, d] of w.days.entries()) if (d.kind === 'session') {
    let run = 1
    for (let x = k - 1; ['done', 'session'].includes(w.days[x]?.kind); x--) run++
    for (let x = k + 1; ['done', 'session'].includes(w.days[x]?.kind); x++) run++
    assert.ok(run <= LIMIT[w.goal], `${at}: ${run} in a row, around ${d.date}`)
  }
  // The sentence and the strip say the same.
  for (const [d, list] of said) {
    sentences++
    const keys = list.map((x) => x.key)
    const where = `${at} ${d.date} ${d.kind} ${keys}`
    assert.ok(list.length >= 1 && list.length <= 2, where)
    for (const x of list) {
      assert.ok(WORDS[x.key], `${where}: no words`)
      const holes = [...WORDS[x.key].join().matchAll(/\{(\w+)\}/g)].map((m) => m[1])
      for (const v of holes) assert.ok(x.vars?.[v] != null, `${where}: {${v}} is empty`)
      if (x.vars?.x) assert.ok(EX[x.vars.x.ex], where)
    }
    assert.equal(keys.some((k) => REST.includes(k)), d.kind === 'rest' || (d.kind === 'done' && keys.includes('say_goalMet')), where)
    if (keys.some((k) => GOAL.includes(k))) assert.ok(w.done >= w.goal, where)
    if (keys.includes('say_good')) assert.ok(w.done < w.goal, where)
    const next = list.find((x) => x.key === 'say_next' || x.key === 'say_nextTomorrow')
    if (next) assert.equal(kindOn(w, next.vars.d.day), 'session', where)
    if (keys.includes('say_nextTomorrow')) assert.equal(next.vars.d.day, plusDays(today, 1), where)
    if (keys.includes('say_moved')) { const m = list[0].vars.d.day; assert.ok(kindOn(w, m) === 'rest' && m >= mon && m < today, where) }
    if (keys.includes('say_lastOne') || keys.includes('say_keep1')) assert.equal(w.todo, 1, where)
    if (keys.includes('say_keep')) assert.equal(list[0].vars.m, w.todo, where)
  }
  return now
}

// What is saved of a workout done as asked, and whether what the coach says holds against that.
// `asks`: what it asks for, with the moves on the minute, which are not saved with an amount.
function amounts(s, asks) {
  const done = {}, sets = {}
  for (const x of s.steps) if (!['warm', 'cool'].includes(x.section) && (asks || x.type !== 'emom')) { done[x.ex] = Math.max(done[x.ex] || 0, x.type === 'emom' ? x.reps ?? x.hold : x.amount); sets[x.ex] = (sets[x.ex] || 0) + 1 }
  return { done, sets, work: s.work }
}
const told = {}
function truths(p, [, lines, s], at) {
  const last = (id) => p.history.findLast((h) => h.moves.some((m) => m.ex === id)), now = amounts(s, true)
  for (const { key, vars } of lines) {
    const [, kind, way] = /^say_(reps|hold|rounds)_(up|down|now)$/.exec(key) || []
    if (kind) {
      const id = vars.x.ex, was = last(id), of = kind === 'rounds' ? 'sets' : 'done'
      assert.equal(vars.b, now[of][id], `${at}: ${key} ${id} is not what the workout has`)
      if (way !== 'now') assert.ok(was[of][id] === vars.a && (way === 'up') === (vars.b > vars.a) && vars.a !== vars.b, `${at}: ${key} ${JSON.stringify(vars)}, last time ${was[of][id]}`)
    } else if (key === 'say_new') assert.ok(p.history.every((h) => h.done?.[vars.x.ex] == null && !h.moves.some((m) => m.ex === vars.x.ex)), `${at}: ${vars.x.ex} is not new`)
    else if (key === 'say_peakSame') assert.equal(p.history.findLast((h) => h.pid === s.peakId)?.split, s.split, `${at}: the climb was another one`)
    else if (key === 'say_rung') assert.ok(!isNew(p, vars.x.ex), `${at}: ${vars.x.ex} is new`)
    else continue
    told[key] = (told[key] || 0) + 1
  }
}
for (const j of JOURNEYS) for (const days of j.id === 'strength' ? [2, 3, 4, 5, 6] : [3]) for (const [who, keeps] of Object.entries(KEEPS)) test(`twelve weeks: ${j.id}, ${days} days, ${who}`, () => {
  const rand = rng(days * 7 + who.length + j.id.length * 31)
  const p = { name: 'Asha', level: 'inter', days, length: 45, goal: 'strong', journeyId: j.id, limits: [], progress: {}, history: [], pbs: {}, tiers: { ...START_TIERS.inter }, loads: {}, mastery: {}, best: {}, moved: {}, swaps: {}, avoids: {}, frozen: {}, volume: 1, rest: 75, tempo: {} }
  const start = plusDays(MON, Math.floor(rand() * 7))
  const total = totalSessions(j, p)
  for (let k = 0; k < 84; k++) {
    const today = plusDays(start, k)
    const look = (when) => {
      const idx = p.progress[j.id] || 0
      const w = planWeek(p, today, { idx, left: total - idx })
      const coming = w.next && buildSession(j, w.next.idx, p, {}, { date: w.next.date })
      const said = w.days.filter((d) => d.date >= plusDays(today, -1)).map((d) => {
        const session = d.kind === 'session' ? buildSession(j, d.idx, p, {}, { date: d.date }) : null
        return [d, coachSay({ p, today, day: d, week: w, session, usual: session, adapt: {}, nextTitle: coming?.title, benchAgain: j.weeks }), session]
      })
      return { now: check(p, today, w, said, `${today} ${when}`), w, said }
    }
    const { now, w, said } = look('morning')
    // The finish looks at the same days as the strip.
    const next = plannedDays(p, today).filter((d) => d.date <= plusDays(today, 7))
    assert.deepEqual(next.map(({ idx, date }) => ({ idx, date })), w.days.filter((d) => d.kind === 'session').map(({ idx, date }) => ({ idx, date })).slice(0, next.length), `${today}: the finish and Home plan other days`)
    // What the coach says about the last answer goes the way of that answer, and only so.
    if (now.kind === 'session' && p.history.length) {
      const h = p.history.at(-1), [a, b] = said.find(([d]) => d === now)[1].map((x) => x.key)
      const up = /_up$|say_new/.test(b), down = /_down$|say_out/.test(b)
      if (['say_hard', 'say_tooHard'].includes(a) || /^say_hurt/.test(a)) assert.ok(!up, `${today}: ${a}, ${b}`)
      if (a === 'say_easy') assert.ok(!down, `${today}: ${a}, ${b}`)
      if (a === 'say_form') assert.ok(!up, `${today}: ${a}, ${b}`)
      truths(p, said.find(([d]) => d === now), today)
      if (up || down) { assert.equal(h.next.idx, now.idx, today); answers++ }
    }
    const extra = rand() < 0.04
    if ((now.kind === 'session' && rand() < keeps(k)) || (now.kind === 'rest' && extra && (p.progress[j.id] || 0) < total)) {
      const i = p.progress[j.id] || 0
      const s = said.find(([d]) => d === now)[2] || buildSession(j, i, p, {}, { date: today })
      const h = { id: k + 1, date: today, title: s.title, jid: j.id, idx: i, goal: days, minutes: s.minutes, moves: mainMoves(s), pid: s.peakId, split: s.split, trees: s.trees, plan: s.plan, light: s.light, quiet: s.quiet, ...amounts(s) }
      p.history.push(h)
      p.progress[j.id] = i + 1
      look('evening, not rated')
      const moves = rand() < 0.1 ? [{ ex: h.moves[0].ex, how: rand() < 0.5 ? 'pain' : 'hard', part: 'knees', tree: h.moves[0].tree }] : []
      rateWorkout(p, h, { rpe: 1 + Math.floor(rand() * 5), tech: 1 + Math.floor(rand() * 3), flagged: moves }, { today, now: k })
      look('evening')
    }
  }
  if (who === 'always') { // whoever does what the strip says meets the goal in every whole week
    for (let w = plusDays(mondayOf(start), 7); w < plusDays(start, 70); w = plusDays(w, 7)) {
      if ((p.progress[j.id] || 0) >= total && p.history.at(-1).date < plusDays(w, 6)) break
      assert.ok(new Set(p.history.filter((h) => h.date >= w && h.date < plusDays(w, 7)).map((h) => h.date)).size >= days, `week of ${w}`)
    }
  }
})

// ---------- Only true changes ----------
const base = () => ({ name: 'Asha', level: 'inter', days: 3, length: 45, journeyId: 'strength', limits: [], progress: { strength: 2 }, history: [], tiers: { ...START_TIERS.inter }, loads: {}, volume: 1, rest: 75 })
const strength = JOURNEYS.find((j) => j.id === 'strength')
test('a change is only named when the session has it', () => {
  const s = buildSession(strength, 2, base(), {}, { date: MON })
  const m = s.steps.find((x) => x.section === 'core' && x.block === 1 && x.type === 'reps')
  const right = { kind: 'reps', id: m.ex, from: m.amount - 1, to: m.amount, dir: 'up' }
  const h = { rpe: 2, tech: 1, next: { say: 'more', jid: 'strength', idx: 2 }, diff: [{ ...right, to: m.amount + 5 }, right, { kind: 'rounds', id: m.ex, from: 9, to: 8 }, { kind: 'swap', id: 'burpee', to_id: 'sprawl', from: 8, to: 8 }, { kind: 'nonsense' }] }
  const at = { jid: 'strength', idx: 2 }
  assert.deepEqual(changesIn(h, s, at), [right])
  // Up and down are said against what was really done the last time, not against the plan.
  const did = (n, o = {}) => ({ history: [{ date: MON, done: { [m.ex]: n }, moves: [{ ex: m.ex }], ...o }] })
  assert.deepEqual(changeLine(right, did(m.amount - 3)), { key: 'say_reps_up', vars: { x: { ex: m.ex }, a: m.amount - 3, b: m.amount } })
  for (const p of [did(m.amount), did(m.amount + 4), { history: [] }]) assert.equal(changeLine(right, p).key, 'say_reps_now')
  const less = { kind: 'rounds', id: m.ex, from: 4, to: 3 }
  assert.equal(changeLine(less, did(9, { sets: { [m.ex]: 4 } })).vars.a, 4)
  for (const p of [did(9, { sets: { [m.ex]: 3 } }), did(9)]) assert.equal(changeLine(less, p).key, 'say_rounds_now')
  // New only if it was in no workout before; not claimed when an old workout was saved without its moves.
  const won = { kind: 'swap', id: 'sprawl', to_id: 'burpee', won: true }
  assert.equal(changeLine(won, did(9)).key, 'say_new')
  assert.equal(changeLine(won, { history: [{ done: { burpee: 9 } }, ...did(9).history] }).key, 'say_rung')
  assert.equal(changeLine(won, { history: [{ date: MON, minutes: 20 }] }).key, 'say_rung')
  assert.deepEqual(changesIn(h, s, { ...at, idx: 3 }), [], 'it was promised for another session')
  assert.deepEqual(changesIn({ ...h, rpe: null }, s, at), [], 'nothing before it is rated')
  assert.deepEqual(changesIn({ rpe: 3 }, s, at), [], 'an old workout without details')
  const old = { rpe: 2, tech: 1, fb: { amounts: [{ ex: m.ex, from: m.amount - 1, to: m.amount }, { ex: m.ex, from: 1, to: 99 }] } }
  assert.deepEqual(changesIn(old, s, at), [right], 'a workout rated by an earlier version')
})
test('what an answer calls for is named before what made room for it', () => {
  const p = { ...base(), id: 'a', progress: { strength: 3 }, completed: [], mastery: {} }
  for (const [rpe, dir] of [[1, 'up'], [2, 'up'], [4, 'down'], [5, 'down']]) {
    const s = buildSession(strength, 2, p, {}, { date: MON })
    const q = structuredClone(p)
    const h = { id: 1, date: MON, title: s.title, jid: 'strength', idx: 2, trees: s.trees, plan: s.plan, light: s.light, quiet: s.quiet, moves: mainMoves(s), done: s.plan }
    q.history.push(h)
    const day = planWeek(q, MON, { idx: 3, left: 20 }).next
    const before = buildSession(strength, 3, q, {}, day)
    rateWorkout(q, h, { rpe, tech: 1 }, { today: MON, now: 1 })
    const after = buildSession(strength, 3, q, {}, day)
    const rows = changesIn(h, after, { jid: 'strength', idx: 3 })
    assert.equal(rows.length, nextDiff(before, after).length, `${rpe}`)
    assert.equal(rows[0].dir, dir, `${rpe} ${JSON.stringify(rows)}`)
  }
})
test('every kind of change has words', () => {
  for (const c of [{ kind: 'reps', id: 'squat', from: 9, to: 8 }, { kind: 'hold', id: 'plank', from: 30, to: 35 }, { kind: 'hold', id: 'plank', from: 35, to: 30 }, { kind: 'rounds', id: 'squat', from: 4, to: 3 }, { kind: 'rounds', id: 'squat', from: 3, to: 4 }, { kind: 'rounds', id: 'squat', from: 5, to: 4, split: ['summit', 'ridge'] }, { kind: 'in', id: 'squat', from: 0, to: 9 }, { kind: 'swap', id: 'squat', to_id: 'glute_bridge' }, { kind: 'swap', id: 'squat', to_id: 'tempo_squat', won: true }, { kind: 'out', id: 'squat' }]) for (const n of [undefined, 1, 99]) {
    const p = { history: n ? [{ done: { squat: n, plank: n, tempo_squat: n }, sets: { squat: n } }] : [] }
    assert.ok(WORDS[changeLine(c, p).key], c.kind)
  }
})
test('what the sheet says about a change is so', () => {
  for (const j of JOURNEYS) for (const i of [0, 1, 2, 3, 4, 5, 9]) for (const a of [{ quiet: true }, { tight: true }, { time: 20 }, { time: 15 }, { sore: ['knees'] }, { quiet: true, tight: true, time: 15, sore: ['back', 'wrists'] }]) {
    const p = { ...base(), journeyId: j.id }
    const usual = buildSession(j, i, p, {}, { date: MON })
    const now = buildSession(j, i, p, a, { date: MON })
    const c = adaptChange(usual, now)
    const at = `${j.id} ${i} ${JSON.stringify(a)}`
    const ids = (s) => new Set(s.steps.filter((x) => x.section === 'core' && x.block === 1).map((x) => x.ex))
    assert.deepEqual(c.min, [usual.minutes, now.minutes], at)
    for (const x of c.swaps) assert.ok(ids(usual).has(x.id) && !ids(now).has(x.id) && now.steps.some((s) => s.ex === x.to), at)
    for (const id of c.gone) assert.ok(!ids(now).has(id), at)
    if (c.cut.includes('drill')) assert.ok(!now.steps.some((s) => s.section === 'drill'), at)
    if (c.same) assert.deepEqual(now.steps.map((s) => s.ex), usual.steps.map((s) => s.ex), at)
  }
  assert.ok(adaptChange(buildSession(strength, 1, base(), {}, { date: MON }), buildSession(strength, 1, base(), {}, { date: MON })).same)
})
// People who always give the same answer hear the lines that a mixed one hardly brings.
test('what the coach says of the last answer is so for every kind of athlete', () => {
  for (const j of JOURNEYS) for (const level of ['beginner', 'inter', 'advanced']) for (const [length, days] of [[30, 3], [60, 5]]) for (const rpe of [1, 3, 4]) {
    const p = { ...base(), name: 'Asha', level, days, length, journeyId: j.id, tiers: { ...START_TIERS[level] }, loads: {}, mastery: {}, best: {}, moved: {}, frozen: {}, tempo: {} }
    const total = totalSessions(j, p)
    for (let k = 0; k < 63 && (p.progress[j.id] || 0) < total; k++) {
      const today = plusDays(MON, k), i = p.progress[j.id] || 0
      const w = planWeek(p, today, { idx: i, left: total - i }), day = w.days.find((d) => d.date === today)
      if (day.kind !== 'session') continue
      const s = buildSession(j, i, p, {}, { date: today })
      truths(p, [day, coachSay({ p, today, day, week: w, session: s, usual: s, adapt: {}, benchAgain: j.weeks }), s], `${j.id} ${level} ${length} ${rpe} ${today}`)
      const h = { id: k + 1, date: today, title: s.title, jid: j.id, idx: i, minutes: s.minutes, moves: mainMoves(s), pid: s.peakId, split: s.split, trees: s.trees, plan: s.plan, light: s.light, quiet: s.quiet, ...amounts(s) }
      p.history.push(h)
      p.progress[j.id] = i + 1
      rateWorkout(p, h, { rpe, tech: 1 }, { today, now: k })
    }
  }
  // Two workouts in a row never ask for the very same, so the coach has no words that say so.
  assert.ok(!Object.values(WORDS).some(([en]) => /same numbers/i.test(en)))
  assert.ok(told.say_peakSame, 'and the same climb is seen')
  for (const k of ['say_new', 'say_rung', 'say_reps_up', 'say_reps_down', 'say_reps_now']) assert.ok(told[k] > 10, `${k} was said ${told[k]} times`)
})
test('every word is there in both languages, with the same places to fill', () => {
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join()
  for (const [k, [en, hi]] of Object.entries(WORDS)) { assert.ok(en && hi, k); assert.equal(holes(en), holes(hi), k) }
  for (const tip of TIPS) assert.equal(tip.filter(Boolean).length, 2)
})

if (!process.exitCode) console.log(`PASS: ${n} checks on the week, ${sentences} sentences against the strip, ${answers} of them about the last answer`)
