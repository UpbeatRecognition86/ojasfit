// Plays whole workouts through the coach (src/lib/timeline.js) and checks how they sound.
// Usage: node scripts/check-timeline.mjs [show <journey or peak> <index> <hi|en> [level] [own]]
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JMAP, PMAP, PEAKS } from '../src/data/journeys.js'
import { EX, EXERCISES } from '../src/data/exercises.js'
import { buildSession } from '../src/lib/plan.js'
import { makeCoach } from '../src/lib/timeline.js'
import { READY, TEMPO, WON, isFirst, learnTempo, paceEnd, paceOf, pauseBetween, repsAt, restFrom, tapMeans, tempoOf, timeOfRep } from '../src/lib/pace.js'
import { ALONE, AWAY, LONG, WAIT, alive, endedAlone, goesBy, nobody, whyAsk } from '../src/lib/presence.js'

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
  assert.ok(p.grace === 12000 && WON <= 1500 && paceEnd(p) - timeOfRep(p, 12) === WON, 'the set ends with its last rep')
  for (const e of EXERCISES.filter((x) => x.type === 'reps')) for (const amount of [3, 8, 15, 30]) { const x = paceOf({ ex: e.id, type: 'reps', amount }); assert.ok(x.grace >= 10000 && x.grace >= 0.4 * amount * x.spr, `${e.id} ${amount}: someone 40% slower still finishes`) }
  assert.equal(paceOf(squat, { slow: true }).grace, 18000)
  assert.ok(paceOf(squat, { first: true, placed: true }).lead <= 1000, 'after a pause that showed the move, the first rep comes at once')
  assert.equal(paceOf({ ...squat, timed: true }), null, 'a timed Peak is done at your own pace')
  assert.equal(paceOf({ ...squat, loop: true }), null)
  assert.equal(paceOf(squat, { guided: false }), null)
  assert.equal(paceOf({ ex: 'plank', type: 'time', amount: 30 }), null)
  const q = paceOf({ ex: 'split_squat', type: 'reps', amount: 12 })
  assert.equal(timeOfRep(q, 7) - timeOfRep(q, 6), q.spr + 3500, 'time to change legs')
  for (let ms = 0; ms < paceEnd(q); ms += 100) { const k = repsAt(q, ms); assert.ok((k === 0 || timeOfRep(q, k) <= ms) && (k === 12 || timeOfRep(q, k + 1) > ms)) }
  // The pause after a counted set starts at its last rep: all of the grace, then what it leaves of the
  // planned rest (60 s of a full one, half of a short one). A tap gives the planned rest from the tap.
  const set = (rest, o = {}) => ({ ex: 'squat', type: 'reps', amount: 12, section: 'core', rest, ...o }), next = (ex = 'pushup', o = {}) => ({ ex, type: EX[ex].type, amount: 20, section: 'core', rest: 0, ...o })
  for (const grace of [10, 12, 15, 24]) for (const rest of [5, 8, 10, 20, 30, 45, 60, 75, 90]) {
    const g = pauseBetween([set(rest), next()], 0, 1, grace), least = rest >= 60 ? 60 : rest > 10 ? Math.max(10, Math.ceil(rest / 2)) : 5
    const all = grace + (rest <= 10 ? Math.min(rest, Math.max(least, rest - grace)) : Math.max(least, rest - grace))
    assert.ok(Math.abs(WON / 1000 + g.seconds - all) <= 0.5, `${rest} s after ${grace}: ${g.seconds}`)
    assert.ok(g.seconds >= grace, 'whoever is still going has all of the grace')
    assert.equal(pauseBetween([set(rest), next()], 0, 1).seconds, rest, 'a tap gives the whole planned rest')
  }
  for (const ex of ['plank', 'hollow_hold']) { assert.equal(pauseBetween([set(5), next(ex)], 0, 1).seconds, 7, 'time to get down'); assert.equal(pauseBetween([set(5), next(ex, { timed: true })], 0, 1).kind, 'gate') }
}

// ---------- a whole workout, as the player runs it ----------
// Returns [{ at, what: 'screen' | 'say' | 'sound' | 'show' | 'stop', ... }].
function play(session, { lang = 'hi', level = 'full', guided = true, tempo = {} } = {}) {
  let seed = 7
  const dur = durOf(lang)
  const coach = makeCoach({ script, dur, rnd: () => (seed = (seed * 16807) % 2147483647) / 2147483647 })
  const { steps } = session
  const log = []
  let now = 0, i = 0, pass = 0, phase = 'ready', kind = null, t = 0, left = READY * 1000, total = READY * 1000, cap = session.cap * 1000, busy = 0, waiting = false, tapped = false, core = 0, nextUp = -1, placed = true
  const after = (n) => steps.findIndex((s, k) => k > n && !s.off)
  const put = (o) => log.push({ at: now, ...o })
  const work = (n) => { if (phase === 'work') placed = false; i = n; phase = 'work'; t = 0; waiting = false; const s = steps[n]; total = s.type === 'reps' ? 0 : s.amount * 1000; left = total; put({ what: 'screen', phase, i, kind: null, ex: s.ex }) }
  const done = (waited = 0) => {
    const s = steps[i], n = s.loop && cap <= 0 ? steps.findIndex((x, k) => k > i && !x.loop) : after(i)
    nextUp = n
    if (s.loop && !steps[n]?.loop && cap > 0) { pass++; return work(steps.findIndex((x) => x.loop)) }
    if (n < 0) { const f = coach.finish({ enough: true, level, test: s.timed || s.loop }); if (f.say) put({ what: 'say', ...f.say, end: now + dur(f.say.ids) }); f.sounds.forEach((x) => put({ what: 'sound', x })); return true }
    const p = pauseBetween(steps, i, n, waited)
    if (!p) return work(n)
    phase = 'rest'; kind = p.kind; t = 0; total = left = p.seconds * 1000; put({ what: 'screen', phase, i, kind, ex: steps[n].ex, seconds: p.seconds })
  }
  for (let guard = 0; guard < 2e5; guard++) {
    const s = steps[i]
    if (phase === 'work' && s.timed) core += 100 // the player's clock has moved on before the coach is asked
    const pace = phase === 'work' ? paceOf(s, { guided, first: isFirst(steps, i, pass), placed, tempo: tempoOf(tempo, s.ex) }) : null
    const o = coach.tick({ steps, i, pass, next: phase === 'rest' ? nextUp : after(i), phase, kind, t, left: phase === 'work' && s.type === 'reps' ? null : left, total, pace, level, waiting, cap: s.loop ? cap : null, paused: false, busy: now < busy, now, tapped, running: core > t + 1000 })
    if (o.stop) { if (now < busy) { const last = log.findLast((e) => e.what === 'say'); last.end = now; if (!tapped) put({ what: 'stop', left: busy - now }) } busy = now }
    tapped = false
    if (o.say) { busy = now + dur(o.say.ids); put({ what: 'say', ...o.say, end: busy }) }
    o.sounds.forEach((x) => put({ what: 'sound', x }))
    if (o.show) put({ what: 'show', x: o.show })
    now += 100; t += 100; left -= 100
    if (phase === 'work' && s.loop) { cap -= 100; if (cap <= 0) { if (done()) break; continue } }
    if (phase === 'work' && s.type === 'reps') {
      const end = pace ? paceEnd(pace) : s.amount * EX[s.ex].spr * 1000 + 2000
      if (t >= end) { tapped = !pace; if (done(pace ? pace.grace / 1000 : 0)) break }
      continue
    }
    if (s.type === 'emom' && phase === 'work' && !waiting && t >= (pace ? paceEnd(pace) : s.hold ? s.hold * 1000 : 30000)) waiting = true
    if (left > 0) continue
    if (phase !== 'work') placed = true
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
let lines = 0, off = 0
let nearly = 0
function check(tpl, n, profile, o) {
  const session = buildSession(tpl, n, profile, {}, o)
  const { log, steps } = play(session, o)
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
      const heard = [...before, ...ids]
      if (o.level !== 'essential' && !firsts.has(s.ex) && isFirst(steps, p.i)) assert.ok(heard.includes('cue_' + s.ex) || p.end - p.at < 8000, `${where}: no form cue for ${s.ex} the first time`)
      firsts.add(s.ex)
    }
    // Nothing is said over the last three seconds, except what tells the athlete what to do next.
    // "Almost there" and "few more" only when it is so: in the last third of the set.
    if (p.phase === 'work' && p.end < Infinity) for (const e of said) if (e.ids.some((id) => ['cheer_5', 'cheer_10'].includes(id))) { nearly++; assert.ok(e.at - p.at >= ((p.end - p.at) * 2) / 3 - 1500, `${where}: ${e.ids} ${Math.round((p.end - e.at) / 1000)} s before the end`) }
    if (p.end < Infinity && (p.phase === 'rest' || steps[p.i].type === 'time')) for (const e of said) assert.ok(e.end <= p.end + 300, `${where}: ${e.ids} runs past the end`)
    // Quiet stretches are meant, not forgotten.
    if (o.level !== 'essential' && p.end < Infinity) {
      const marks = [p.at, ...said.flatMap((e) => [e.at, e.end]), p.end]
      const gap = Math.max(...marks.slice(1).map((m, j) => m - marks[j]))
      assert.ok(gap <= (steps[p.i].section === 'cool' || !o.guided ? 45000 : steps[p.i].section === 'warm' && p.phase === 'work' ? 17000 : 34000), `${where} (${p.phase} ${p.kind || steps[p.i].ex}): ${gap / 1000}s without a word`)
    }
  })
  // A set that was counted to its end is never doubted, and the pause begins within two seconds of the last rep.
  assert.ok(!says.some((e) => e.ids.some((id) => id.startsWith('set_end'))), `${name}: asks whether the set is done`)
  log.forEach((e, k) => { if (e.x?.kind !== 'set') return; const s = steps[log.slice(0, k).findLast((y) => y.what === 'screen').i]; const b = log.slice(k).find((y) => y.what === 'screen'); if (s.type === 'reps' && b) assert.ok(b.at - e.at <= 2000, `${name} at ${clock(e.at)}: ${b.at - e.at} ms until the pause`) })
  // Five, four, three, two, one: before the first move, and at the end of every hold of 20 s or more in the main work.
  if (o.level !== 'off') for (const p of [{ at: 0, end: parts[0].at, in: log.slice(0, log.findIndex((e) => e.what === 'screen')), i: -1 }, ...parts]) {
    const s = steps[p.i]
    if (p.i >= 0 && !(p.phase === 'work' && s.type === 'time' && s.amount >= 20 && !s.loop && !['warm', 'cool'].includes(s.section))) continue
    const five = p.in.filter((e) => e.what === 'say' && /^num_/.test(e.ids[0]))
    assert.deepEqual(five.map((e) => e.ids[0]), ['num_5', 'num_4', 'num_3', 'num_2', 'num_1'], `${name} at ${clock(p.at)}: the last five seconds`)
    five.forEach((e, k) => assert.ok(Math.abs(p.end - e.at - (5 - k) * 1000) <= 300, `${name} at ${clock(p.at)}: ${e.ids} at ${p.end - e.at} ms before the end`))
    assert.equal(p.in.filter((e) => e.what === 'sound' && /^tick/.test(e.x)).length, 5)
  }
  // The promised length is the real one, for someone who never touches the phone.
  const real = parts.at(-1).at / 1000 + (steps[parts.at(-1).i].amount || 0)
  if (o.level === 'full' && o.guided !== false) { off = Math.max(off, Math.abs(real - session.seconds)); assert.ok(Math.abs(real - session.seconds) <= 60, `${name}: promised ${session.seconds} s, took ${real} s`) }
  // No thought for the rest comes twice before all have been said.
  const thoughts = says.flatMap((e) => e.ids).filter((id) => /^rest_mid_/.test(id)), many = script.filter((l) => l.group === 'rest_mid').length
  assert.equal(new Set(thoughts.slice(0, many)).size, Math.min(many, thoughts.length), `${name}: a thought comes again before all have been said`)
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
  // "Still going": back in a set the count had ended. One kind word, no name, no start sound, no count.
  const back = makeCoach({ script, dur: durOf('en'), rnd: () => 0.3 }), heard = [], sounds = []
  const go = (from, ms, o) => { for (let t = 0; t <= ms; t += 100) { const r = back.tick({ ...base, now: from + t, t, ...o(t) }); if (r.say) heard.push(...r.say.ids); sounds.push(...r.sounds) } }
  go(0, 3000, () => ({ phase: 'work', left: null, total: 0, pace }))
  go(3100, 2000, (t) => ({ phase: 'rest', kind: 'rest', left: 60000 - t, total: 60000 }))
  heard.length = sounds.length = 0
  go(5200, 40000, (t) => ({ phase: 'work', left: null, total: 0, pace: null, again: true, t: t + 30000, tapped: t === 0 }))
  assert.equal(heard.length, 1, heard.join()); assert.match(heard[0], /^set_end_[13]$/); assert.deepEqual(sounds, [])
}

// ---------- learning someone's pace ----------
{
  const s = { ex: 'squat', type: 'reps', amount: 12 }
  const learn = (was, over, o) => { const p = paceOf(s, { tempo: was }); return learnTempo(was, s, p, timeOfRep(p, 12) + over, o) }
  assert.equal(learn(1, 0), 1); assert.equal(learn(1, 6000), 1, 'walking to the phone says nothing')
  assert.ok(learn(1, 12000) > 1.05, 'late: slower next time'); assert.ok(learn(1, -8000) < 0.95, 'early: faster next time')
  assert.ok(learn(1, 12000, { asked: true }) > learn(1, 12000), 'asking for time counts for more'); assert.ok(learn(1, 1000, { asked: true }) > 1)
  assert.equal(learn(1, -25000), 1, 'a set given up is not a fast one'); assert.equal(learn(1, 300000), 1, 'nor is a phone call a slow one')
  let f = 1; for (let k = 0; k < 40; k++) f = learn(f, 0.6 * 12 * 2500 * f, { asked: true }); assert.equal(f, TEMPO[1], 'bounded')
  // One stray tap (asked for time, came back after a minute) is forgotten within a few normal sets.
  f = learnTempo(1, s, paceOf(s), 58000, { asked: true }); assert.ok(f > 1 && f <= 1.4, `stray ${f}`)
  for (const start of [f, 1.8]) { let g = start; for (let k = 0; k < 6; k++) { const p = paceOf(s, { tempo: g }); g = learnTempo(g, s, p, p.lead + 12 * 2500 + 2000) } assert.ok(g < 1.12, `recovers from ${start}: ${g}`) }
  // Someone who really needs 4 s a squat is matched within a few sets.
  f = 1; for (let k = 0; k < 5; k++) { const p = paceOf(s, { tempo: f }); f = learnTempo(f, s, p, p.lead + 12 * 4000 + 3000) } assert.ok(Math.abs(f - 1.6) < 0.1, `${f}`)
  assert.ok(learnTempo(1, s, paceOf(s), 26000, { reps: 7 }) > learnTempo(1, s, paceOf(s), 26000), 'fewer reps in the same time is slower')
  assert.deepEqual([tempoOf({}, 'squat'), tempoOf({ squat: 9 }, 'squat'), tempoOf({ squat: 1.2 }, 'squat'), tempoOf(undefined, 'x')], [1, 1, 1.2, 1])
  // Someone 30% slower on every move gets a plan at their own pace, at most 5 minutes over the chosen length.
  // (It was 4 before seven moves got a calmer count: a rushed count is worse than an honest extra minute.)
  const tempo = Object.fromEntries(EXERCISES.map((e) => [e.id, 1.3]))
  for (const p of people) for (const n of [1, 3, 8]) { const session = buildSession(JMAP.strength, n, { ...p, tempo }); const { log, steps } = play(session, { tempo }); const end = log.findLast((e) => e.what === 'screen'); assert.ok(Math.abs(end.at / 1000 + steps[end.i].amount - session.seconds) <= 60); assert.ok(session.minutes <= p.length + 5, `${n} ${session.minutes}`) }
}

// ---------- a tap on the page ----------
// Someone slower than the count taps when really done: that must never cost the rest.
{
  let tried = 0
  for (const p of people) for (const n of [0, 1, 3, 8]) for (const slow of [false, true]) {
    const { steps } = buildSession(JMAP.strength, n, p)
    steps.forEach((s, i) => {
      const x = paceOf(s, { slow }), to = steps.findIndex((y, k) => k > i && !y.off)
      if (!x || s.type !== 'reps' || to < 0) return
      const gap = pauseBetween(steps, i, to, x.grace / 1000)
      if (!gap) return
      for (let at = 100; at <= 15000 && at < gap.seconds * 1000; at += 100) {
        const placed = gap.kind === 'change' || gap.seconds * 1000 - at < 10000
        // Whether "Still going" is still there or not, and however short the next page has been on.
        for (const going of [true, false]) for (const on of [0, 5000]) assert.equal(tapMeans({ phase: 'rest', type: s.type, on, placed, going, grace: x.grace, at }), 'finished', `${s.ex}: a tap ${at} ms after the count`)
        tried++
      }
      const rest = restFrom(steps, i, to)
      assert.ok(rest >= Math.max(5, s.rest) && rest === Math.max(5, pauseBetween(steps, i, to, 0).seconds), `${s.ex}: all of the planned rest from that tap`)
    })
  }
  assert.ok(tried > 5000, `${tried}`)
  const rest = { phase: 'rest', type: 'reps', on: 9000, at: 40000, grace: 12000 }
  assert.equal(tapMeans({ ...rest, placed: false }), null, 'on a full rest page only the card starts the next set')
  assert.equal(tapMeans({ ...rest, placed: true }), 'start')
  assert.equal(tapMeans({ ...rest, grace: 0, at: 3000, placed: false }), null, 'nor after a set that a tap ended')
  assert.equal(tapMeans({ phase: 'work', type: 'reps', on: 1400 }), null)
  assert.equal(tapMeans({ phase: 'work', type: 'reps', on: 1600 }), 'done')
  assert.equal(tapMeans({ phase: 'work', type: 'time', on: 9000 }), null, 'a hold runs to its end')
  assert.deepEqual([true, false].map((counts) => tapMeans({ phase: 'work', type: 'emom', on: 9000, counts })), ['minute', null])
}

// ---------- is anybody there? ----------
{
  const p = nobody(), min = (n, o) => { for (let k = 0; k < n * 600; k++) goesBy(p, 100, o) }
  min(20, { counting: false, hidden: true }); assert.equal(whyAsk(p, 'now'), null, 'timed moves and rests go on with the screen locked'); assert.equal(whyAsk(p, 'end'), null, 'nothing to doubt')
  alive(p); min(9, { counting: true }); endedAlone(p, 3, '3'); endedAlone(p, 3, '3'); assert.equal(whyAsk(p, 'end'), null); min(2.9, { counting: true }); assert.equal(whyAsk(p, 'set'), null)
  min(0.2, { counting: true }); assert.equal(whyAsk(p, 'now'), null, 'never in the middle of a set'); assert.equal(whyAsk(p, 'set'), 'alone'); assert.equal(whyAsk(p, 'end'), 'end'); assert.equal(p.unsure.length, 1)
  alive(p); assert.equal(whyAsk(p, 'set'), null); assert.equal(p.unsure.length, 0)
  min(1.4, { counting: true, hidden: true }); assert.equal(whyAsk(p, 'now'), null); min(0.2, { counting: true, hidden: true }); assert.equal(whyAsk(p, 'now'), 'away')
  alive(p); min(9, { counting: false }); endedAlone(p, 1, '1'); assert.equal(whyAsk(p, 'end'), null); min(1.1, { counting: false }); assert.equal(whyAsk(p, 'end'), 'end')
  alive(p); min(3.9, { waiting: true }); assert.equal(whyAsk(p, 'now'), null); min(0.2, { waiting: true }); assert.equal(whyAsk(p, 'now'), 'wait', 'a set that waits for a tap does not wait, and count, for ever'); alive(p); assert.equal(whyAsk(p, 'now'), null)
  assert.ok(WAIT === 240000 && ALONE === 720000 && AWAY === 90000 && LONG === 600000)
}
console.log(`Timeline: ${lines} lines, none on top of another, no move named twice, no silence that was not meant; lengths off by at most ${Math.round(off)} s.`)
