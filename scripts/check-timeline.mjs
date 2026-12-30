// Plays whole workouts through the coach (src/lib/timeline.js) and checks how they sound.
// Usage: node scripts/check-timeline.mjs [show <journey or peak> <index> <hi|en> [level] [own]]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JMAP, PMAP, PEAKS } from '../src/data/journeys.js'
import { EX, EXERCISES } from '../src/data/exercises.js'
import { buildSession } from '../src/lib/plan.js'
import { makeCoach, paceOf, paceEnd, repsAt, timeOfRep, pauseBetween, isFirst } from '../src/lib/timeline.js'

const script = JSON.parse(readFileSync(new URL('../src/data/coach-script.json', import.meta.url)))
const text = Object.fromEntries(script.map((l) => [l.id, l]))
// A little longer than src/lib/sound.js expects of a phone's voice: about as long as the recordings are.
const durOf = (lang) => (ids) => 1.15 * ids.reduce((a, id) => a + 250 + text[id][lang].length * (lang === 'hi' ? 70 : 60), 0)

// ---------- every line exists in both languages, every move has a name and a cue ----------
assert.equal(new Set(script.map((l) => l.id)).size, script.length)
for (const l of script) assert.ok(l.en && l.hi, l.id)
for (const e of EXERCISES) assert.ok(text['ex_' + e.id] && text['cue_' + e.id], e.id)

// ---------- pace ----------
{
  const squat = { ex: 'squat', type: 'reps', amount: 12 }
  const p = paceOf(squat, { first: false })
  assert.deepEqual([repsAt(p, 0), repsAt(p, p.lead), repsAt(p, timeOfRep(p, 1)), repsAt(p, timeOfRep(p, 12) - 1), repsAt(p, 1e9)], [0, 0, 1, 11, 12])
  assert.ok(p.grace >= 4000 && paceEnd(p) - timeOfRep(p, 12) === p.grace, 'nobody is cut off at the last rep')
  assert.equal(paceOf({ ...squat, timed: true }), null, 'a timed Peak is done at your own pace')
  assert.equal(paceOf({ ...squat, loop: true }), null)
  assert.equal(paceOf(squat, { guided: false }), null)
  assert.equal(paceOf({ ex: 'plank', type: 'time', amount: 30 }), null)
  const q = paceOf({ ex: 'split_squat', type: 'reps', amount: 12 })
  assert.equal(timeOfRep(q, 7) - timeOfRep(q, 6), q.spr + 2500, 'time to change legs')
  for (let ms = 0; ms < paceEnd(q); ms += 100) { const k = repsAt(q, ms); assert.ok((k === 0 || timeOfRep(q, k) <= ms) && (k === 12 || timeOfRep(q, k + 1) > ms)) }
}

// ---------- a whole workout, as the player runs it ----------
// Returns [{ at, what: 'screen' | 'say' | 'sound' | 'show' | 'stop', ... }].
function play(session, { lang = 'hi', level = 'full', guided = true, slow = 1.15 } = {}) {
  let seed = 7
  const dur = durOf(lang)
  const coach = makeCoach({ script, dur, rnd: () => (seed = (seed * 16807) % 2147483647) / 2147483647 })
  const { steps } = session
  const log = []
  let now = 0, i = 0, pass = 0, phase = 'ready', kind = null, t = 0, left = 8000, total = 8000, cap = session.cap * 1000, busy = 0, waiting = false, tapped = false, core = 0, nextUp = -1
  const after = (n) => steps.findIndex((s, k) => k > n && !s.off)
  const put = (o) => log.push({ at: now, ...o })
  const work = (n) => { i = n; phase = 'work'; t = 0; waiting = false; const s = steps[n]; total = s.type === 'reps' ? 0 : s.amount * 1000; left = total; put({ what: 'screen', phase, i, kind: null, ex: s.ex }) }
  const done = () => {
    const s = steps[i], n = s.loop && cap <= 0 ? steps.findIndex((x, k) => k > i && !x.loop) : after(i)
    nextUp = n
    if (s.loop && !steps[n]?.loop && cap > 0) { pass++; return work(steps.findIndex((x) => x.loop)) }
    if (n < 0) { const f = coach.finish({ enough: true, level, test: s.timed || s.loop }); if (f.say) put({ what: 'say', ...f.say, end: now + dur(f.say.ids) }); f.sounds.forEach((x) => put({ what: 'sound', x })); return true }
    const p = pauseBetween(steps, i, n)
    if (!p) return work(n)
    phase = 'rest'; kind = p.kind; t = 0; total = left = p.seconds * 1000; put({ what: 'screen', phase, i, kind, ex: steps[n].ex, seconds: p.seconds })
  }
  for (let guard = 0; guard < 2e5; guard++) {
    const s = steps[i]
    if (phase === 'work' && s.timed) core += 100 // the player's clock has moved on before the coach is asked
    const pace = phase === 'work' ? paceOf(s, { guided, first: isFirst(steps, i, pass) }) : null
    const o = coach.tick({ steps, i, pass, next: phase === 'rest' ? nextUp : after(i), phase, kind, t, left: phase === 'work' && s.type === 'reps' ? null : left, total, pace, level, waiting, cap: s.loop ? cap : null, paused: false, busy: now < busy, now, tapped, running: core > t + 1000 })
    if (o.stop) { if (now < busy) { const last = log.findLast((e) => e.what === 'say'); last.end = now; if (!tapped) put({ what: 'stop', left: busy - now }) } busy = now }
    tapped = false
    if (o.say) { busy = now + dur(o.say.ids); put({ what: 'say', ...o.say, end: busy }) }
    o.sounds.forEach((x) => put({ what: 'sound', x }))
    if (o.show) put({ what: 'show', x: o.show })
    now += 100; t += 100; left -= 100
    if (phase === 'work' && s.loop) { cap -= 100; if (cap <= 0) { if (done()) break; continue } }
    if (phase === 'work' && s.type === 'reps') {
      const end = pace ? paceEnd(pace) : s.amount * EX[s.ex].spr * 1000 * slow
      if (t >= end) { tapped = !pace; if (done()) break }
      continue
    }
    if (s.type === 'emom' && phase === 'work' && !waiting && t >= (pace ? paceEnd(pace) : s.hold ? s.hold * 1000 : 30000)) waiting = true
    if (left > 0) continue
    if (phase === 'ready') work(i); else if (phase === 'rest') work(nextUp); else if (done()) break
  }
  return { log, end: now, steps }
}

const clock = (ms) => `${Math.floor(ms / 60000)}:${(ms / 1000 % 60).toFixed(1).padStart(4, '0')}`
const who = (o = {}) => ({ level: 'beginner', days: 3, limits: [], volume: 1, rest: 75, length: 30, progress: {}, history: [], ...o })
const people = [who(), who({ level: 'inter', length: 45 }), who({ level: 'advanced', length: 60, volume: 1.2 })]
if (process.argv[2] === 'show') { // WHO=0, 1 or 2 picks the person
  const [, , , id, n = 0, lang = 'hi', level, own] = process.argv
  const { log, end, steps } = play(buildSession(JMAP[id] || PMAP[id], +n, people[process.env.WHO || 0]), { lang, level, guided: !own })
  for (const e of log) {
    const s = steps[e.i]
    const line = e.what === 'say' ? `   "${e.ids.map((x) => text[x][lang]).join(' ')}"  [${((e.end - e.at) / 1000).toFixed(1)}s]`
      : e.what === 'sound' ? `        ~${e.x}` : e.what === 'show' ? `        [${Object.values(e.x).join(' ')}]` : e.what === 'stop' ? `        CUT, ${e.left} ms left`
      : e.phase === 'work' ? `== ${s.section} ${s.round || ''}/${s.rounds || ''} ${EX[e.ex].name[lang]} ${s.amount}${s.type === 'time' ? 's' : ''}` : `-- ${e.kind} ${e.seconds}s -> ${EX[e.ex].name[lang]}`
    if (!/^(rep|tick)/.test(e.x)) console.log(clock(e.at), line)
  }
  console.log(clock(end)); process.exit()
}

// ---------- how it must sound ----------
let lines = 0
function check(tpl, n, profile, o) {
  const { log, steps } = play(buildSession(tpl, n, profile, {}, o), o)
  const name = `${tpl.id} ${n} ${JSON.stringify(o)}`
  const says = log.filter((e) => e.what === 'say')
  lines += says.length
  assert.ok(!log.some((e) => e.what === 'stop'), `${name}: a line is cut short in an undisturbed workout`)
  says.forEach((e, k) => {
    const b = says[k + 1]
    assert.ok(e.ids.every((id) => text[id]), `${name}: ${e.ids}`)
    if (!b) return
    assert.ok(b.at >= e.end, `${name}: "${b.ids}" starts during "${e.ids}"`)
    assert.notEqual(b.ids.join(), e.ids.join(), `${name}: "${b.ids}" twice in a row`)
  })
  // Each part, with what is said in it.
  const parts = log.map((e, k) => [e, k]).filter(([e]) => e.what === 'screen').map(([e, k], j, all) => ({ ...e, end: all[j + 1]?.[0].at ?? Infinity, in: log.slice(k + 1, all[j + 1]?.[1]) }))
  const firsts = new Set()
  parts.forEach((p, k) => {
    const said = p.in.filter((e) => e.what === 'say'), ids = said.flatMap((e) => e.ids)
    const where = `${name} at ${clock(p.at)}`
    if (o.level === 'off') return
    if (p.phase === 'work') {
      const s = steps[p.i]
      const before = parts[k - 1]?.phase === 'rest' ? parts[k - 1].in.filter((e) => e.what === 'say').flatMap((e) => e.ids) : log.slice(0, log.findIndex((e) => e.what === 'screen')).filter((e) => e.what === 'say').flatMap((e) => e.ids)
      const emom = s.type === 'emom' && parts[k - 1]?.phase === 'work' ? parts[k - 1].in.filter((e) => e.what === 'say').flatMap((e) => e.ids) : []
      const names = [...before, ...emom, ...ids].filter((id) => id === 'ex_' + s.ex)
      assert.equal(names.length, 1, `${where}: ${s.ex} is named ${names.length} times`)
      if (o.level !== 'essential' && !firsts.has(s.ex) && isFirst(steps, p.i)) assert.ok(ids.includes('cue_' + s.ex) || p.end - p.at < 8000, `${where}: no form cue for ${s.ex} the first time`)
      firsts.add(s.ex)
    }
    // Nothing is said over the last three seconds, except what tells the athlete what to do next.
    if (p.end < Infinity && (p.phase === 'rest' || steps[p.i].type === 'time')) for (const e of said) assert.ok(e.end <= p.end + 300, `${where}: ${e.ids} runs past the end`)
    // Quiet stretches are meant, not forgotten.
    if (o.level !== 'essential' && p.end < Infinity) {
      const marks = [p.at, ...said.flatMap((e) => [e.at, e.end]), p.end]
      const gap = Math.max(...marks.slice(1).map((m, j) => m - marks[j]))
      assert.ok(gap <= (steps[p.i].section === 'cool' || !o.guided ? 45000 : 34000), `${where} (${p.phase} ${p.kind || steps[p.i].ex}): ${gap / 1000}s without a word`)
    }
  })
  // The last three seconds of everything timed are heard, once each.
  for (const p of parts) if (p.phase === 'rest') assert.equal(p.in.filter((e) => e.what === 'sound' && /^(tick|count)/.test(e.x)).length, 3, `${name} at ${clock(p.at)}: countdown`)
  return { says, parts, log, steps }
}
for (const p of people) for (const j of Object.values(JMAP)) for (const n of [0, 1, 2, 7, 13]) for (const lang of ['en', 'hi']) for (const level of ['full', 'essential']) check(j, n, p, { lang, level, guided: n !== 2 })
for (const pk of PEAKS) for (const lang of ['en', 'hi']) {
  const { says, log, parts, steps } = check(pk, 0, people[1], { lang, level: 'full' })
  const ids = says.flatMap((e) => e.ids)
  // The test has its own start, a different line for every round, and an end.
  assert.equal(ids.filter((id) => id === 'test_start').length, 1); assert.equal(ids.filter((id) => id === 'test_stop').length, 1)
  assert.equal(log.filter((e) => e.x === 'clock').length, 1)
  const gate = parts.find((p) => p.kind === 'gate')
  assert.ok(gate && steps[gate.i].section === 'warm')
  const rounds = says.flatMap((e) => e.ids).filter((id) => /^round_/.test(id))
  assert.equal(rounds.filter((id) => id.startsWith('round_final')).length, 1)
  rounds.forEach((id, k) => assert.notEqual(id, rounds[k + 1], pk.id))
}
{
  const { log } = check(JMAP.express, 0, people[0], { level: 'off' })
  assert.equal(log.filter((e) => e.what === 'say').length, 0); assert.ok(log.filter((e) => e.what === 'sound').length > 50)
}

// ---------- taps ----------
{
  const s = { ex: 'squat', type: 'reps', amount: 12, section: 'core', round: 1, rounds: 1, rest: 60 }, b = { ...s, ex: 'pushup', rest: 0 }
  const steps = [{ ...s, section: 'warm', rest: 5 }, s, b]
  const coach = makeCoach({ script, dur: durOf('en'), rnd: () => 0.3 })
  const base = { steps, i: 1, pass: 0, next: 2, level: 'full', paused: false, waiting: false, cap: null, now: 0, tapped: false }
  const pace = paceOf(s)
  const run = (from, ms, o) => { const out = []; for (let t = 0; t <= ms; t += 100) { const r = coach.tick({ ...base, now: from + t, t, ...o(t) }); if (r.stop) out.push('stop'); if (r.say) out.push(...r.say.ids) } return out }
  run(0, 6000, () => ({ phase: 'work', left: null, total: 0, pace }))
  assert.deepEqual(coach.tick({ ...base, phase: 'work', left: null, total: 0, pace, t: 6100, now: 6100, paused: true }).say.ids, ['paused'])
  assert.equal(coach.tick({ ...base, phase: 'work', left: null, total: 0, pace, t: 6100, now: 9000, paused: true }).say, null, 'silence while paused')
  assert.match(coach.tick({ ...base, phase: 'work', left: null, total: 0, pace, t: 6100, now: 12000 }).say.ids[0], /^resume/)
  // A set skipped before its end: the line being said stops, and nobody says "good set".
  const out = run(12500, 8000, (t) => ({ phase: 'rest', kind: 'rest', left: 60000 - t, total: 60000, tapped: t === 0, skipped: true, busy: t === 0 ? true : undefined }))
  assert.equal(out[0], 'stop'); assert.equal(out[1], 'skipped'); assert.equal(out.length, 2)
  // Rest skipped at once: the name nobody has heard yet comes with the start of the work.
  assert.ok(run(21000, 3000, () => ({ i: 2, next: -1, phase: 'work', left: null, total: 0, pace: null, tapped: true })).includes('ex_pushup'))
}
console.log(`Timeline: ${lines} lines, none on top of another, no move named twice, no silence that was not meant.`)
