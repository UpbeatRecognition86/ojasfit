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
// The last five seconds before the first move and of a hold in the main work are counted aloud.
// A counted set ends with its last number. Nobody is asked whether they are done (see pace.js).
// Only a tap of the athlete (done, skip, pause) cuts a line short.
import { EX } from '../data/exercises.js'
import { isFirst, stepTimes, timeOfRep } from './pace.js'

// ---------- the coach ----------
const isMain = (s) => s.section !== 'warm' && s.section !== 'cool'
const newRound = (steps, i) => {
  const s = steps[i], before = steps.slice(0, i).findLast((x) => !x.off)
  return s.rounds > 1 && (!before || before.section !== s.section || before.block !== s.block || before.round !== s.round)
}
const amountId = (s) => {
  const reps = s.type === 'reps' ? s.amount : s.type === 'emom' ? s.reps : null
  if (reps) return reps >= 3 && reps <= 40 ? `reps_${reps}` : null
  const sec = s.type === 'emom' ? s.hold : s.amount
  return sec >= 10 && sec <= 120 && sec % 5 === 0 ? `secs_${sec}` : null
}
const CHEER_GAP = 35000

// script: the lines (src/data/coach-script.json). dur(ids): about how many ms they take to say.
const NEARLY = ['cheer_5', 'cheer_10'] // "few more", "almost there": only in the last third of a set
export function makeCoach({ script, dur, rnd = Math.random }) {
  const has = new Set(script.map((l) => l.id))
  const groups = {}
  for (const l of script) if (l.group) (groups[l.group] ||= []).push(l.id)
  const CALM = ['rest_mid_1', 'rest_mid_5', 'rest_mid_7', 'rest_mid_6', 'rest_mid_13'] // of the thoughts for a rest, those that suit a long stretch
  const amounts = {} // the amount last said for each move
  const used = {} // the last lines of each group
  let seg = null // the part being played: { key, cues, ... }
  let named = '' // the step whose name was said last
  let lastSaid = ''
  let until = 0 // when the line being said ends
  let cheered = -Infinity
  const told = {} // what is said once in a workout
  const tips = {} // form tips given in rests, for each move
  let tipped = '' // the step whose form tip was given in the rest before it
  let times = null
  // How much of the workout is behind once step `i` is done, 0 to 1.
  const share = (steps, i) => { times ||= stepTimes(steps); const sum = (list) => list.reduce((a, b) => a + b, 0); return sum(times.slice(0, i + 1)) / sum(times) }
  let stretches = 0
  let count = 9 // last whole second heard in a countdown
  let capCount = 9
  let capMin = false
  let wasPaused = false

  // '@group' stands for any line of that group: none comes again until all have been said. `early`: the
  // end of the set is still far away, so nothing that says it is near.
  const pick = (id, early) => {
    if (id[0] !== '@') return has.has(id) ? id : null
    if (id === '@calm') { // only one that has not been said yet; otherwise the stretch passes in silence
      const old = (used['@rest_mid'] ||= [])
      const x = CALM.find((y) => has.has(y) && !old.includes(y)) || null
      if (x) old.push(x)
      return x
    }
    const all = (groups[id.slice(1)] || []).filter((x) => !early || !NEARLY.includes(x))
    let old = (used[id] ||= [])
    if (old.length >= all.length) old = used[id] = old.slice(-1)
    const free = all.filter((x) => !old.includes(x))
    const x = (free.length ? free : all)[Math.floor(rnd() * (free.length || all.length))]
    old.push(x)
    return x || null
  }
  const lengthOf = (ids) => dur(ids.map((id) => (id[0] === '@' ? (groups[id === '@calm' ? 'rest_mid' : id.slice(1)] || []).reduce((a, b) => (dur([b]) > dur([a]) ? b : a)) : id)).filter((id) => has.has(id)))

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
  // The last five seconds, spoken a moment after the number on screen has changed.
  const five = () => [5, 4, 3, 2, 1].map((k) => ({ left: k * 1000 - 100, say: [[`num_${k}`]], p: 3, late: 500, last: true }))
  const ready = (x) => {
    const s = x.steps[x.i]
    return [{ t: 200, say: [[x.resumed ? '@resume' : '@ready', ...nameOf(s)], [x.resumed ? '@resume' : '@ready', 'ex_' + s.ex], nameOf(s), ['ex_' + s.ex]], p: 3, late: 1500, names: true }, ...five()]
  }

  const rest = (x) => {
    const s = x.steps[x.i], n = x.steps[x.next], T = x.total
    const name = nameOf(n)
    const say = (at, ...lines) => ({ ...at, say: lines, p: 3, late: 3000, names: true })
    const nice = (at, line, p = 1) => ({ ...at, say: [line], p, full: true })
    const over = (s.timed && !n.timed) || (s.loop && !n.loop) // the clock just stopped
    // A move that comes for the first time: how it is done, right after its name (which is said `at` ms after
    // the start), while there is time to take the place. What does not fit here is said in the set.
    const how = (at, line) => {
      const from = at + lengthOf(line) + 400
      if (!isFirst(x.steps, x.next, x.pass) || from + lengthOf(['cue_' + n.ex]) > T - 3400) return []
      tipped = `${x.next}-${x.pass}`
      return [nice({ t: from }, ['cue_' + n.ex], 2)]
    }
    if (x.kind === 'gate') return [
      nice({ t: 300 }, ['test_intro'], 2),
      say({ left: 7500 }, ['@next_is', ...name], name),
    ]
    if (x.kind === 'change') {
      const out = [say({ t: 150 }, ['@next_is', ...name], name, ['ex_' + n.ex]), ...how(150, ['@next_is', ...name])]
      return out
    }
    const intro = n.section === 'cool' && s.section !== 'cool' ? 'sec_cool' : s.section === 'warm' && n.section !== 'warm' ? 'sec_main' : null
    if (over) return [{ t: 150, say: [[s.loop ? 'time_up' : 'test_stop']], p: 3, sound: 'stop' }, say({ left: Math.min(T - 4000, 13000) }, [intro || '@next_is', ...name], name), ...how(Math.max(4000, T - 13000), [intro || '@next_is', ...name])]
    if (intro && T >= 26000) return [{ t: 300, say: [[intro]], p: 3, late: 3000 }, ...(T >= 38000 ? [nice({ t: T * 0.35 }, ['@rest_mid'])] : []), say({ left: 14000 }, ['@next_is', ...name], name), ...how(T - 14000, ['@next_is', ...name])]
    if (intro) return [say({ t: 300 }, [intro, ...(intro === 'sec_main' ? ['@next_is'] : []), ...name], ['@next_is', ...name]), ...how(300, [intro, ...(intro === 'sec_main' ? ['@next_is'] : []), ...name])]
    if (T < 26000) return [x.skipped ? say({ t: 300 }, ['skipped', ...name], name) : say({ t: 300 }, ['@rest_next', ...name], name), ...how(300, [x.skipped ? 'skipped' : '@rest_next', ...name])]
    const out = [nice({ t: 200 }, [x.skipped ? 'skipped' : '@rest_open'], 2)]
    if (T < 40000) return [...out, say({ left: 14000 }, ['@next_is', ...name], name), ...how(T - 14000, ['@next_is', ...name])]
    if (T < 60000) return [...out, nice({ t: T * 0.4 }, ['@rest_mid']), say({ left: 22000 }, ['@next_is', ...name], name), ...how(T - 22000, ['@next_is', ...name]), nice({ left: 10800 }, ['rest_10'], 2)]
    // A full rest has time for something useful: how far along the workout is, then the next move with
    // a tip on its form. The tip comes at most twice for one move; after that, a thought for the rest.
    const far = share(x.steps, x.i)
    const where = !told.left_1 && far >= 0.45 && far <= 0.7 ? 'left_1' : !told.left_2 && far >= 0.78 ? 'left_2' : null
    if (where) told[where] = true
    const tip = (tips[n.ex] || 0) < 2
    if (tip) { tips[n.ex] = (tips[n.ex] || 0) + 1; tipped = `${x.next}-${x.pass}` }
    return [...out, nice({ t: T * 0.26 }, [where || '@rest_mid'], where ? 2 : 1), say({ t: T * 0.5 }, ['@next_is', ...name], name),
      nice({ t: T * 0.5 + 12000 }, [tip ? 'cue_' + n.ex : '@rest_mid'], 2), nice({ left: 10800 }, ['rest_10'], 2)]
  }

  const work = (x) => {
    const s = x.steps[x.i], out = []
    // Back in a set that was not finished: nobody counts now, it ends with a tap.
    if (x.again) return [{ t: x.t + 200, say: [[rnd() < 0.5 ? 'set_end_1' : 'set_end_3']], p: 2, late: 2500 }]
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
    if (x.began && !open.length) { add({ t: 0 }, ['@go'], 3, { late: 600 }); at = lengthOf(['@go']) + 400 }
    if (open.length) {
      add({ t: at }, open, 3, { late: 3000, names: name.length > 0, sound: opens ? 'clock' : undefined })
      at += lengthOf(open) + 500
    }
    if (s.section === 'warm' && !x.prev) { add({ t: at }, ['sec_warm'], 2); at += lengthOf(['sec_warm']) + 500 }
    const pushes = lastTimed && s.rounds > 1, tipsHere = first && tipped !== x.step && !pushes
    if (pushes) add({ t: at }, ['test_push'], 3, { late: 4000 })
    else if (tipsHere) { add({ t: at + (open.length ? 0 : 300) }, ['cue_' + s.ex], 2, { late: 2500 }); at += lengthOf(['cue_' + s.ex]) + 800 }
    else if (!open.length && x.rested && !x.began) add({ t: 200 }, ['@go'], 2, { late: 600 })
    // ----- while it lasts -----
    if (s.type === 'time') {
      if (s.section === 'warm' && !x.prev && T >= 30000) add({ t: at + 2500 }, ['safe'], 2)
      if (s.section === 'warm' && !EX[s.ex].sides) {
        // Easy company through the warm-up: never more than about 15 seconds alone.
        for (const w of T >= 55000 ? [0.3, 0.75] : T < 35000 ? (T >= 25000 ? [0.5] : []) : x.prev ? [0.34, 0.67] : [0.75]) add({ t: T * w }, ['@warm_mid'], 1)
        if (T < 55000 && x.prev) return out
      }
      if (s.ex === 'breathing') { add({ t: T * 0.5 }, ['@calm'], 1); return out }
      if (EX[s.ex].sides && T >= 20000) add({ left: Math.floor(T / 2000) * 1000 }, ['@switch_sides'], 3, { show: { kind: 'sides' }, sound: 'half' })
      else if (calm) { if (T >= 30000 && stretches++ % 2 === 0) add({ left: T / 2 }, ['@calm'], 1) } // every other stretch passes in silence
      else if (T >= 40000) add({ left: T / 2 }, ['@halfway'], 2, { show: { kind: 'half' }, sound: 'half' })
      else if (T >= 20000 && !first && isMain(s)) add({ t: T * 0.45 }, ['@cheer'], 1)
      if (isMain(s) && T >= 60000 && !EX[s.ex].sides) add({ t: T * 0.25 }, ['@cheer'], 1)
      if (isMain(s) && T >= 20000) out.push(...five())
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
    // Counted aloud: the first set in the warm-up, so everyone knows how it goes, the first set of each
    // move in the main work, and the end of its last round. Otherwise a soft tick keeps the pace.
    const before = (same) => x.steps.some((y, k) => k < x.i && !y.off && same(y))
    const intro = s.section === 'warm' ? !before((y) => y.type === 'reps') : isMain(s) && !before((y) => isMain(y) && y.ex === s.ex)
    const aloud = intro || (isMain(s) && s.rounds > 1 && s.round === s.rounds)
    const long = p.n * p.spr > 45000 // too long to leave without a number
    // The first set of a move opens with how it is done, when the pause before had no time for that. The
    // numbers begin after it; until then the ticks count.
    const heard = tipsHere ? at : 0
    const num = (k) => { if (k <= 30 && timeOfRep(p, k) >= heard) add({ rep: k }, [`num_${k}`], 2, { late: 350, number: true }) }
    for (let k = 1; k <= p.n; k++) {
      if (p.half && k === p.half) { add({ rep: k }, ['@switch_sides'], 3, { show: { kind: 'sides' }, sound: 'half' }); continue }
      if (k === p.n) {
        out.push({ rep: k, sound: 'set', show: { kind: 'set', n: p.n }, p: 2, ends: true })
        if (aloud) num(k)
        continue
      }
      const tick = { rep: k, sound: 'rep', p: 0 }
      out.push(tick)
      const lines = out.length
      if (k === p.n - 3 && p.n >= 6) add({ rep: k }, ['last_3'], 2, { late: 400, number: true })
      else if (!aloud && !(long && k % 5 === 0)) continue
      else if (aloud && k === p.n - 1) add({ rep: k }, ['last_rep'], 2, { late: 400, number: true })
      else if ((intro && p.n <= 10) || k % 5 === 0 || k === p.n - 2) num(k)
      tick.spoken = out.length > lines // the number takes the place of the tick
    }
    if (s.section === 'warm' && !aloud) { add({ t: timeOfRep(p, Math.ceil(p.n / 3)) + 200 }, ['@warm_mid'], 1); return out }
    if (!aloud && !long && p.n >= 10 && p.n * p.spr >= 18000) add({ t: timeOfRep(p, Math.ceil(p.n / 2)) + 200 }, [rnd() < 0.5 ? '@mid_reps' : '@cheer'], 1, { half: true, late: 800 })
    return out
  }

  // ---------- one moment ----------
  // x: { steps, i, pass, next, phase: 'ready'|'work'|'rest', kind, t, left, total, pace, reps, level,
  //      paused (true, or 'quiet' and 'asked' while a question is on screen), waiting, cap, busy, now, tapped, skipped, resumed, running }. Times in ms;
  //      `left` is null when nothing counts down; `cap` is what is left of an open-ended block; `busy`:
  //      a line is playing; `running`: the timed test began before this part; `again`: back in a set that
//      had been taken for finished.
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
      const quiet = typeof (x.paused || wasPaused) === 'string' // a question is on screen
      wasPaused = x.paused
      if (x.paused === 'asked') return out // the question itself is being said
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
      const y = { ...x, step, prev: x.steps.slice(0, x.i).findLast((z) => !z.off), rested: was?.phase === 'rest' && was.y.kind !== 'change', began: was?.phase === 'ready', fresh: x.pass === 0 && !x.running }
      const cues = x.phase === 'ready' ? ready(y) : x.phase === 'rest' ? rest(y) : work(y)
      seg = { key, phase: x.phase, i: x.i, y, paced: !!x.pace, cues }
      count = 9
      const over = was?.phase === 'work' && x.phase === 'rest'
      if (x.again) { /* the set goes on where it was */ } else if (x.phase === 'work' && was) {
        const turn = roundLine(y, x.i)
        const opens = cues.some((c) => c.sound === 'clock')
        if (!opens) out.sounds.push(turn && s.type !== 'emom' ? 'round' : 'go')
        if (opens) out.show = { kind: 'clock' }
        else if (s.loop ? turn : newRound(x.steps, x.i) && s.type !== 'emom') out.show = { kind: 'round', n: s.round, of: s.rounds, last: s.round === s.rounds, set: s.section === 'skill' || s.block > 1, loop: !!s.loop }
      } else if (over && !was.ended && !cues.some((c) => c.sound === 'stop')) out.sounds.push(x.tapped && !x.skipped && x.steps[was.i]?.type === 'reps' ? 'set' : 'rest')
    }

    // The athlete switched between the guided count and their own pace: the count starts again, or stops.
    if (x.phase === 'work' && seg.paced !== !!x.pace) {
      seg.paced = !!x.pace
      seg.cues = [...seg.cues.filter((c) => c.rep == null), ...(x.pace ? work({ ...seg.y, pace: x.pace }).filter((c) => c.rep != null) : [])]
    }

    // ----- countdown: soft ticks for the last three seconds of anything timed, five where they are spoken -----
    const five = seg.cues.some((c) => c.last) || seg.five
    seg.five = five
    const beat = (ms, last) => { const n = Math.ceil(ms / 1000); if (n < last && n <= (five ? 5 : 3) && n >= 1) { out.sounds.push((seg.phase === 'rest' && x.kind === 'gate' ? 'count' : 'tick') + (n === 1 ? '_1' : '')); out.buzz = true } return n }
    if (x.left != null) count = beat(x.left, x.left > 5200 ? 9 : count)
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
        x.left == null || c.last ? Infinity : x.left - (c.p === 3 && x.phase !== 'work' ? 300 : 3300))
      const line = c.say.find((ids) => lengthOf(ids) <= room) || (c.p === 3 ? c.say.at(-1) : null)
      if (!line) continue
      const length = x.pace ? timeOfRep(x.pace, x.pace.n) : x.left == null ? Infinity : x.t + x.left
      const ids = line.map((id) => pick(id, x.phase === 'work' && x.t < (length * 2) / 3)).filter(Boolean)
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
  // Nobody has touched the phone for a long time (see presence.js).
  const ask = ({ level }) => ({ stop: true, say: level === 'off' ? null : { ids: ['still_there'], p: 3 }, sounds: ['half'], buzz: false })
  return { tick, finish, ask }
}
