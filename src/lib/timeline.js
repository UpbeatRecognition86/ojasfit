// What the coach says, which sounds play and what the screen announces, moment by moment. Pure: no
// clock, no sound and no screen in here; the player tells it the time and carries out the answer, and
// scripts/check-timeline.mjs plays whole workouts through it.
//
// Every part of a workout (a rest, a set) opens with a short list of cues. A cue is due at a moment
// (`t` ms after the start, `left` ms before the end, or after `rep` reps) and has a weight:
//   3  must be heard: names, new rounds, sides, the test clock.
//   2  the plan of a part: form cue, half way, counting. Dropped when it cannot be said in time.
//   1  company: a cheer, a thought for the middle of a rest.
// Lines wait for each other, are dropped rather than said late, and keep clear of the last 3 seconds.
// Only a tap of the athlete (done, skip, pause) cuts a line short.
import { EX } from '../data/exercises.js'

// ---------- pace of a rep set ----------
const HALVES = ['pistol_squat', 'split_squat'] // the other leg after half the reps
const SWITCH = 2500 // ms to change legs

// The guided count of a step, or null when the athlete sets the pace: timed Peaks, open-ended rounds
// and anything measured in seconds. `lead`: ms to get into position before the first rep. `grace`: ms
// after the last rep before the set ends by itself, for someone slower than the count.
export function paceOf(step, { guided = true, first = false } = {}) {
  const n = step.type === 'reps' ? step.amount : step.type === 'emom' ? step.reps : 0
  if (!guided || !n || step.timed || step.loop) return null
  const spr = EX[step.ex].spr * 1000
  const half = HALVES.includes(step.ex) ? n / 2 : 0
  const grace = Math.round(Math.min(8000, Math.max(4000, n * spr * 0.15)) / 1000) * 1000
  return { n, spr, half, lead: first ? 3500 : 2000, grace }
}
// When rep `k` is complete, and how many are complete after `ms`.
export const timeOfRep = (p, k) => p.lead + k * p.spr + (p.half && k > p.half ? SWITCH : 0)
export function repsAt(p, ms) {
  let k = Math.floor((ms - p.lead) / p.spr)
  while (k > 0 && timeOfRep(p, k) > ms) k--
  return Math.max(0, Math.min(p.n, k))
}
// Whether a rep is under way: not while getting ready or changing legs. It goes on after the last
// counted rep, for someone who has not finished yet.
export const isMoving = (p, ms) => ms >= p.lead && !(p.half && ms >= timeOfRep(p, p.half) && ms < timeOfRep(p, p.half) + SWITCH)
export const paceEnd = (p) => timeOfRep(p, p.n) + p.grace

// ---------- between two steps ----------
export const CHANGE = 10 // seconds: up to here the player stays and the next move slides in
const GATE = 15 // seconds before a clock that counts starts
const SECTION = 12 // seconds between the warm-up and the main work, and after an open-ended block

// The pause after step `i`, before step `n`: { kind: 'change' | 'rest' | 'gate', seconds }, or null for
// going straight on. The plan's rest is never shortened.
export function pauseBetween(steps, i, n) {
  const a = steps[i], b = steps[n]
  if (!b) return null
  const clocked = (s) => !!(s.timed || s.loop)
  if (clocked(b) && !clocked(a)) return { kind: 'gate', seconds: Math.max(GATE, a.rest) }
  if (a.loop && !b.loop) return { kind: 'rest', seconds: SECTION }
  if (a.rest <= 0) return null
  if (a.section === 'warm' && b.section !== 'warm') return { kind: 'rest', seconds: Math.max(SECTION, a.rest) }
  return { kind: a.rest <= CHANGE ? 'change' : 'rest', seconds: a.rest }
}

// ---------- the coach ----------
const isMain = (s) => s.section !== 'warm' && s.section !== 'cool'
const newRound = (steps, i) => {
  const s = steps[i], before = steps.slice(0, i).findLast((x) => !x.off)
  return s.rounds > 1 && (!before || before.section !== s.section || before.block !== s.block || before.round !== s.round)
}
// The first set of a move in this workout: it gets the form cue, more time to get ready and a full count.
export const isFirst = (steps, i, pass = 0) => !(steps[i].loop && pass > 0) && !steps.some((s, k) => k < i && !s.off && s.ex === steps[i].ex)
const amountId = (s) => {
  const reps = s.type === 'reps' ? s.amount : s.type === 'emom' ? s.reps : null
  if (reps) return reps >= 3 && reps <= 40 ? `reps_${reps}` : null
  const sec = s.type === 'emom' ? s.hold : s.amount
  return sec >= 10 && sec <= 120 && sec % 5 === 0 ? `secs_${sec}` : null
}
const CHEER_GAP = 35000

// script: the lines (src/data/coach-script.json). dur(ids): about how many ms they take to say.
export function makeCoach({ script, dur, rnd = Math.random }) {
  const has = new Set(script.map((l) => l.id))
  const groups = {}
  for (const l of script) if (l.group) (groups[l.group] ||= []).push(l.id)
  groups.calm = ['rest_mid_1', 'rest_mid_5'].filter((id) => has.has(id)) // for a long stretch
  const amounts = {} // the amount last said for each move
  const used = {} // the last lines of each group
  let seg = null // the part being played: { key, cues, ... }
  let named = '' // the step whose name was said last
  let lastSaid = ''
  let until = 0 // when the line being said ends
  let cheered = -Infinity
  let longs = 0
  let stretches = 0
  let count = 9 // last whole second heard in a countdown
  let capCount = 9
  let capMin = false
  let wasPaused = false

  // '@group' stands for any line of that group, never one of the last few.
  const pick = (id) => {
    if (id[0] !== '@') return has.has(id) ? id : null
    const all = groups[id.slice(1)] || []
    const old = (used[id] ||= [])
    const free = all.filter((x) => !old.includes(x))
    const x = (free.length ? free : all)[Math.floor(rnd() * (free.length || all.length))]
    old.push(x)
    while (old.length > Math.min(4, all.length - 1)) old.shift()
    return x || null
  }
  const lengthOf = (ids) => dur(ids.map((id) => (id[0] === '@' ? (groups[id.slice(1)] || []).reduce((a, b) => (dur([b]) > dur([a]) ? b : a)) : id)).filter((id) => has.has(id)))

  // The name with its amount; `always` also when the amount is the same as last time.
  const nameOf = (s, always = true) => {
    const amt = amountId(s)
    return ['ex_' + s.ex, ...(amt && (always || amounts[s.ex] !== amt) ? [amt] : [])]
  }
  const roundLine = (x, i) => {
    const s = x.steps[i]
    if (s.loop) return x.pass > 0 && x.steps.findIndex((y) => y.loop && !y.off) === i ? ['@round_new'] : null
    if (s.type === 'emom') return s.round === s.rounds ? ['@round_final'] : s.round % 3 === 1 && s.round > 1 ? ['emom_next'] : null
    if (!newRound(x.steps, i)) return null
    if (s.section === 'skill' || s.block > 1) return s.round === s.rounds ? ['last_set'] : null
    if (s.round === s.rounds) return ['@round_final']
    return s.round <= 6 ? [`round_${s.round}`] : ['@round_new']
  }

  // ---------- the cues of each part ----------
  const ready = (x) => {
    const s = x.steps[x.i]
    return [{ t: 200, say: [[x.resumed ? '@resume' : '@ready', ...nameOf(s)], ['ex_' + s.ex]], p: 3, late: 4000, names: true }]
  }

  const rest = (x) => {
    const s = x.steps[x.i], n = x.steps[x.next], T = x.total
    const name = nameOf(n)
    const say = (at, ...lines) => ({ ...at, say: lines, p: 3, late: 3000, names: true })
    const nice = (at, line, p = 1) => ({ ...at, say: [line], p, full: true })
    const over = (s.timed && !n.timed) || (s.loop && !n.loop) // the clock just stopped
    if (x.kind === 'gate') return [
      nice({ t: 300 }, ['test_intro'], 2),
      say({ left: 7500 }, ['@next_is', ...name], name),
    ]
    if (x.kind === 'change') return [say({ t: 150 }, ['@next_is', ...name], name, ['ex_' + n.ex])]
    const intro = n.section === 'cool' && s.section !== 'cool' ? 'sec_cool' : s.section === 'warm' && n.section !== 'warm' ? 'sec_main' : null
    if (over) return [{ t: 150, say: [[s.loop ? 'time_up' : 'test_stop']], p: 3, sound: 'stop' }, say({ left: Math.min(T - 4000, 13000) }, [intro || '@next_is', ...name], name)]
    if (intro) return [say({ t: 300 }, [intro, ...(intro === 'sec_main' ? ['@next_is'] : []), ...name], ['@next_is', ...name])]
    if (T < 26000) return [x.skipped ? say({ t: 300 }, ['skipped', ...name], name) : say({ t: 300 }, ['@rest_next', ...name], name)]
    const out = [nice({ t: 400 }, [x.skipped ? 'skipped' : '@rest_open'], 2)]
    if (T < 40000) return [...out, say({ left: 14000 }, ['@next_is', ...name], name)]
    // One thought in the middle; every other very long rest has room for two.
    const two = T >= 75000 && longs++ % 2 === 0
    for (const at of two ? [0.28, 0.52] : [0.38]) out.push(nice({ t: T * at }, ['@rest_mid']))
    return [...out, say({ left: 22000 }, ['@next_is', ...name], name), nice({ left: 10800 }, ['rest_10'], 2)]
  }

  const work = (x) => {
    const s = x.steps[x.i], out = []
    const first = isFirst(x.steps, x.i, x.pass), calm = s.section === 'cool'
    const T = x.total
    const add = (at, line, p, o = {}) => out.push({ ...at, say: [line], p, full: p < 3, ...o })
    // ----- how it opens -----
    const round = roundLine(x, x.i)
    const name = named === x.step ? [] : nameOf(s, first)
    const opens = !!(s.timed || s.loop) && x.prev && !(x.prev.timed || x.prev.loop) && x.fresh
    const afterThis = x.steps.findIndex((y, k) => k > x.i && !y.off)
    const lastTimed = !!s.timed && !x.steps.some((y, k) => k > x.i && y.timed && !y.off)
    const lead = []
    if (opens) lead.push('test_start')
    else if (round) lead.push(...round)
    else if (lastTimed) { /* said below */ }
    else if (afterThis < 0 && x.steps.length > 1) lead.push('last_one')
    else if (x.steps[afterThis]?.section === 'cool' && isMain(s) && !s.loop) lead.push('last_move')
    const open = [...lead, ...name]
    let at = 300
    if (open.length) {
      add({ t: at }, open, 3, { late: 3000, names: name.length > 0, sound: opens ? 'clock' : undefined })
      at += lengthOf(open) + 500
    }
    if (s.section === 'warm' && !x.prev) { add({ t: at }, ['sec_warm'], 2); at += lengthOf(['sec_warm']) + 500 }
    if (lastTimed && s.rounds > 1) add({ t: at }, ['test_push'], 3, { late: 4000 })
    else if (first) { add({ t: at + (open.length ? 0 : 300) }, ['cue_' + s.ex], 2, { late: 2500 }); at += lengthOf(['cue_' + s.ex]) + 800 }
    else if (!open.length && x.rested) add({ t: 200 }, ['@go'], 2, { late: 600 })
    // ----- while it lasts -----
    if (s.type === 'time') {
      if (s.section === 'warm' && !x.prev && T >= 30000) add({ t: at + 2500 }, ['safe'], 2)
      if (s.ex === 'breathing') { add({ t: T * 0.5 }, ['rest_mid_6'], 2); return out }
      if (EX[s.ex].sides && T >= 20000) add({ left: Math.floor(T / 2000) * 1000 }, ['@switch_sides'], 3, { show: { kind: 'sides' }, sound: 'half' })
      else if (calm) { if (T >= 30000 && stretches++ % 2 === 0) add({ left: T / 2 }, ['@calm'], 1) } // every other stretch passes in silence
      else if (T >= 40000) add({ left: T / 2 }, ['@halfway'], 2, { show: { kind: 'half' }, sound: 'half' })
      else if (T >= 20000 && !first && isMain(s)) add({ t: T * 0.45 }, ['@cheer'], 1)
      if (isMain(s) && T >= 60000 && !EX[s.ex].sides) add({ t: T * 0.25 }, ['@cheer'], 1)
      if (isMain(s) && T >= 45000) add({ left: 11000 }, ['@last_10'], 2, { late: 500 })
      else if (isMain(s) && T >= 30000) add({ left: 6200 }, ['last_5'], 2, { late: 300, close: true })
      return out
    }
    if (s.type === 'emom') {
      if (!s.reps) add({ t: s.hold * 1000 }, ['@rest_open'], 2, { sound: 'rest' })
      const n = x.steps[afterThis]
      if (n?.type === 'emom') add({ left: 13000 }, ['@next_is', ...nameOf(n, n.ex !== s.ex)], 2, { names: true, full: false, late: 2000, soon: true })
    }
    const p = x.pace
    if (!p) {
      // At the athlete's own pace: a word about half way through a longer set.
      const usual = (s.type === 'reps' ? s.amount : s.reps || 0) * EX[s.ex].spr * 1000
      if (usual >= 25000) add({ t: Math.max(at + 4000, usual * 0.55) }, ['@cheer'], 1)
      return out
    }
    // Counted aloud the first time a move comes up, and the end of it in the last round; otherwise a
    // soft tick keeps the pace.
    const aloud = first || (s.rounds > 1 && s.round === s.rounds)
    const long = p.n * p.spr > 45000 // too long to leave without a number
    const num = (k) => { if (k <= 30) add({ rep: k }, [`num_${k}`], 2, { late: 350, number: true }) }
    for (let k = 1; k <= p.n; k++) {
      if (p.half && k === p.half) { add({ rep: k }, ['@switch_sides'], 3, { show: { kind: 'sides' }, sound: 'half' }); continue }
      if (k === p.n) { out.push({ rep: k, sound: 'rest', p: 2, ends: true }); if (aloud) num(k); continue }
      const tick = { rep: k, sound: 'rep', p: 0 }
      out.push(tick)
      const lines = out.length
      if (k === p.n - 3 && p.n >= 6) add({ rep: k }, ['last_3'], 2, { late: 400, number: true })
      else if (!aloud && !(long && k % 5 === 0)) continue
      else if (aloud && k === p.n - 1) add({ rep: k }, ['last_rep'], 2, { late: 400, number: true })
      else if ((first && p.n <= 10) || k % 5 === 0 || k === p.n - 2) num(k)
      tick.spoken = out.length > lines // the number takes the place of the tick
    }
    if (s.type === 'emom' && s.round % 3 === 1) add({ t: timeOfRep(p, p.n) + 900 }, ['@rest_open'], 1)
    if (!aloud && !long && p.n >= 10 && p.n * p.spr >= 18000) add({ t: timeOfRep(p, Math.ceil(p.n / 2)) + 200 }, [rnd() < 0.5 ? '@mid_reps' : '@cheer'], 1, { half: true, late: 800 })
    return out
  }

  // ---------- one moment ----------
  // x: { steps, i, pass, next, phase: 'ready'|'work'|'rest', kind, t, left, total, pace, reps, level,
  //      paused (or 'quiet'), waiting, cap, busy, now, tapped, skipped, resumed, running }. Times in ms;
  //      `left` is null when nothing counts down; `cap` is what is left of an open-ended block; `busy`:
  //      a line is playing; `running`: the timed test began before this part.
  // Returns { stop, say: { ids, p }, sounds, buzz, show }.
  function tick(x) {
    const out = { stop: false, say: null, sounds: [], buzz: false, show: null }
    const full = x.level !== 'essential'
    const talks = x.level !== 'off'
    let busy = x.busy ?? x.now < until
    const speak = (ids, p) => {
      if (!talks || !ids.length) return false
      const key = ids.join()
      if (key === lastSaid && p < 3) return false
      lastSaid = key
      until = x.now + dur(ids)
      busy = true
      out.say = { ids, p }
      return true
    }
    if (x.paused !== wasPaused) {
      const quiet = x.paused === 'quiet' || wasPaused === 'quiet' // a question is on screen
      wasPaused = x.paused
      out.stop = true; busy = false
      if (full && x.t > 0 && !quiet) speak([pick(x.paused ? 'paused' : '@resume')].filter(Boolean), 2)
      return out
    }
    if (x.paused) return out

    // ----- a new part -----
    const step = `${x.i}-${x.pass}`
    const key = `${step}-${x.phase}`
    if (seg?.key !== key) {
      const was = seg
      const s = x.steps[x.i]
      if (busy && x.tapped) { out.stop = true; busy = false }
      const y = { ...x, step, prev: x.steps.slice(0, x.i).findLast((z) => !z.off), rested: was?.phase === 'rest' && was.y.total > CHANGE * 1000, fresh: x.pass === 0 && !x.running }
      const cues = x.phase === 'ready' ? ready(y) : x.phase === 'rest' ? rest(y) : work(y)
      seg = { key, phase: x.phase, i: x.i, y, paced: !!x.pace, cues }
      count = 9
      const over = was?.phase === 'work' && x.phase === 'rest'
      if (x.phase === 'work' && was) {
        const turn = roundLine(y, x.i)
        const opens = cues.some((c) => c.sound === 'clock')
        if (!opens) out.sounds.push(turn && s.type !== 'emom' ? 'round' : 'go')
        if (opens) out.show = { kind: 'clock' }
        else if (s.loop ? turn : newRound(x.steps, x.i) && s.type !== 'emom') out.show = { kind: 'round', n: s.round, of: s.rounds, last: s.round === s.rounds, set: s.section === 'skill' || s.block > 1, loop: !!s.loop }
      } else if (over && !was.ended && !cues.some((c) => c.sound === 'stop')) out.sounds.push('rest')
    }

    // The athlete switched between the guided count and their own pace: the count starts again, or stops.
    if (x.phase === 'work' && seg.paced !== !!x.pace) {
      seg.paced = !!x.pace
      seg.cues = [...seg.cues.filter((c) => c.rep == null), ...(x.pace ? work({ ...seg.y, pace: x.pace }).filter((c) => c.rep != null) : [])]
    }

    // ----- countdown: soft ticks for the last three seconds of anything timed -----
    const beat = (ms, last) => { const n = Math.ceil(ms / 1000); if (n < last && n <= 3 && n >= 1) { out.sounds.push((seg.phase === 'rest' && x.kind === 'gate' ? 'count' : 'tick') + (n === 1 ? '_1' : '')); out.buzz = true } return n }
    if (x.left != null) count = beat(x.left, x.left > 3200 ? 9 : count)
    if (x.cap != null && x.phase === 'work' && x.steps[x.i].loop) {
      if (!capMin && x.cap <= 60000) { capMin = true; if (x.cap > 50000) seg.cues.push({ t: x.t, say: [['min_left']], p: 3, late: 4000 }) }
      capCount = beat(x.cap, x.cap > 3200 ? 9 : capCount)
    }

    // ----- cues that are due -----
    const ahead = (c) => (c.rep != null ? timeOfRep(x.pace, c.rep) - x.t : c.t != null ? c.t - x.t : x.left - c.left)
    const next = []
    for (const c of seg.cues) {
      if (c.rep != null && x.waiting) continue
      const away = c.rep != null && !x.pace ? Infinity : ahead(c)
      if (away > 0) { next.push(c); continue }
      if (away === Infinity) continue
      if (!c.done) {
        if (c.sound && !(c.spoken && talks && full)) out.sounds.push(c.sound)
        if (c.ends) seg.ended = true // the last rep already had the sound of a finished set
        if (c.show) out.show = c.show
        c.done = true
      }
      if (!c.say || !talks || (c.full && !full)) continue
      if (x.waiting && !c.soon && c.p < 3 && !c.sound) continue
      if (busy) { if (-away < (c.late ?? (c.p === 3 ? 4000 : 1500))) next.push(c); continue }
      const company = c.say[0].includes('@cheer')
      if (company && x.now - cheered < CHEER_GAP) { if (!c.half) continue; c.say = [['@mid_reps']] }
      // Room until the next line that matters as much, and until the countdown.
      const room = Math.min(...seg.cues.filter((o) => o !== c && o.say && !(o.full && !full) && o.p >= Math.max(2, c.p)).map(ahead).filter((ms) => ms > 0).concat(Infinity),
        x.cap != null && c.p < 3 ? x.cap - 3300 : Infinity,
        x.left == null ? Infinity : x.left - (c.p === 3 && x.phase !== 'work' ? 300 : c.close ? 3000 : 3300))
      const line = c.say.find((ids) => lengthOf(ids) <= room) || (c.p === 3 ? c.say.at(-1) : null)
      if (!line) continue
      const ids = line.map(pick).filter(Boolean)
      if (!speak(ids, c.p)) continue
      if (company) cheered = x.now
      if (c.names) {
        const n = x.phase === 'rest' || c.soon ? x.next : x.i
        named = `${n}-${x.pass}`
        amounts[x.steps[n].ex] = amountId(x.steps[n])
      }
    }
    seg.cues = next
    return out
  }

  // The end. share: how much of the main work was done (see result.js); test: the clock was still running.
  function finish({ enough, level, test }) {
    const ids = level === 'off' ? [] : [...(test ? ['test_stop'] : []), enough ? pick('@done') : level === 'full' ? 'done_part' : null].filter(Boolean)
    return { stop: true, say: ids.length ? { ids, p: 3 } : null, sounds: [enough ? 'finish' : 'rest'], buzz: false, finish: enough }
  }
  return { tick, finish }
}
