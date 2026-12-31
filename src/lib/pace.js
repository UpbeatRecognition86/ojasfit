// The time a workout really takes: the pace of a counted set, how it ends, and the pauses between
// steps. Used by the plan (its estimate), the player and the coach, so they always agree.
import { EX } from '../data/exercises.js'

// ---------- the pace of a counted set ----------
export const HALVES = ['pistol_squat', 'split_squat'] // the other leg after half the reps
export const SWITCH = 3500 // ms to change legs
export const WON = 1200 // ms the last number stays on screen before the pause begins

// The guided count of a step, or null when the athlete sets the pace: timed Peaks, open-ended rounds
// and anything measured in seconds. `tempo`: this person's learned factor for the move, 1 = as in
// exercises.js. `lead`: ms to get into position. `grace`: the time someone slower than the count still
// has for the last reps: 40% of the set's length and at least 10 s; for someone who has been slower
// before (`slow`) 60% and at least 15 s. The set itself ends with its last counted rep, and this time
// is added to the pause after it (see pauseBetween). "Still going" is offered for as long.
export function paceOf(step, { guided = true, first = false, tempo = 1, slow = false } = {}) {
  const n = step.type === 'reps' ? step.amount : step.type === 'emom' ? step.reps : 0
  if (!guided || !n || step.timed || step.loop) return null
  const spr = Math.round(EX[step.ex].spr * tempo * 1000)
  const half = HALVES.includes(step.ex) ? n / 2 : 0
  const wait = slow || tempo > 1.05 ? Math.max(15000, n * spr * 0.6) : Math.max(10000, n * spr * 0.4)
  return { n, spr, half, lead: first ? 3500 : 2000, grace: Math.ceil(wait / 1000) * 1000 }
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
export const paceEnd = (p) => timeOfRep(p, p.n) + WON

// ---------- learning someone's pace ----------
export const TEMPO = [0.85, 1.8] // the bounds of the factor
const STEP = 0.4 // the most the factor grows after one set
const REACH = 6000 // ms after the last counted rep within which Done only means "I had to reach the phone"

// The factor after a set of `reps` that ended with a tap on Done after `ms`. `asked`: the athlete had
// asked for more time. A tap far too early or far too late says nothing about the pace.
export function learnTempo(was, step, p, ms, { asked = false, reps = p?.n } = {}) {
  if (!p || !reps) return was
  const late = ms - timeOfRep(p, p.n)
  if (!asked && reps === p.n && late >= 0 && late <= REACH) return was
  const moved = ms - p.lead - (p.half ? SWITCH : 0) - (late > 0 ? 3000 : 1000) // less the time to reach the phone
  let seen = moved / reps / (EX[step.ex].spr * 1000)
  if (asked) seen = Math.max(seen, was * 1.1)
  // The lower bound is the standard count's, not this person's: one stray tap must not make the count so
  // slow that every normal set afterwards looks too fast to be true.
  if (!(seen >= 0.6 && seen <= was * 2.5)) return was
  const next = Math.min(was + STEP, was + (seen - was) * (asked ? 0.7 : 0.5))
  return Math.round(Math.min(TEMPO[1], Math.max(TEMPO[0], next)) * 100) / 100
}
export const tempoOf = (map, ex) => { const x = map?.[ex]; return x >= TEMPO[0] && x <= TEMPO[1] ? x : 1 }

// ---------- between two steps ----------
export const READY = 8 // seconds from the tap to the first move: time to put the phone down
export const CHANGE = 10 // seconds: up to here the player stays and the next move slides in
// Timed moves on the floor or at a wall: getting there takes longer, and the clock does not wait.
const DOWN = ['plank', 'hollow_hold', 'mountain_climbers', 'wall_sit', 'cat_cow', 'cobra', 'child_pose', 'downdog']
const GATE = 15 // seconds before a clock that counts starts
const SECTION = 12 // seconds between the warm-up and the main work, and after an open-ended block

// The pause after step `i`, before step `n`: { kind: 'change' | 'rest' | 'gate', seconds }, or null for
// going straight on. `grace`: seconds of grace when the count ended the set, 0 when a tap did. Whoever
// kept to the count has been resting since the last rep, so the grace comes off the planned rest, down
// to 60 seconds of a full rest and to half of a short one, and the pause is what is left of both. A tap,
// or "Still going" and then a tap, gives all of the planned rest from that moment.
export function pauseBetween(steps, i, n, grace = 0) {
  const a = steps[i], b = steps[n]
  if (!b) return null
  const clocked = (s) => !!(s.timed || s.loop)
  const open = grace && Math.round(grace - WON / 1000) // what is left of the grace when the pause begins
  if (clocked(b) && !clocked(a)) return { kind: 'gate', seconds: open + Math.max(GATE, a.rest) }
  if (a.loop && !b.loop) return { kind: 'rest', seconds: SECTION }
  if (a.rest <= 0) return open ? { kind: 'change', seconds: open } : null
  if (a.section === 'warm' && b.section !== 'warm') return { kind: 'rest', seconds: open + Math.max(SECTION, a.rest) }
  if (a.rest <= CHANGE) return { kind: 'change', seconds: Math.max(DOWN.includes(b.ex) ? 7 : 0, open + Math.min(a.rest, Math.max(5, Math.round(a.rest - grace)))) }
  const least = a.rest >= 60 ? 60 : Math.max(10, Math.ceil(a.rest / 2))
  return { kind: 'rest', seconds: open + Math.max(least, Math.round(a.rest - grace)) }
}

// The first set of a move in this workout: it gets the form cue and more time to get ready.
export const isFirst = (steps, i, pass = 0) => !(steps[i].loop && pass > 0) && !steps.some((s, k) => k < i && !s.off && s.ex === steps[i].ex)

// ---------- how long it all takes ----------
// Seconds each step takes, with the pause after it, when nobody touches the phone. Someone who taps
// Done as they finish takes about as long: less waiting, and all of the rest. An open-ended loop is
// left out: its clock decides.
export function stepTimes(steps, tempo = {}) {
  return steps.map((s, i) => {
    const n = steps.findIndex((x, k) => k > i && !x.off)
    if (s.off || (s.loop && steps[n]?.loop)) return 0
    const p = paceOf(s, { first: isFirst(steps, i), tempo: tempoOf(tempo, s.ex) })
    const work = s.loop ? 0 : s.type === 'emom' ? 60 : p ? paceEnd(p) / 1000 : s.type === 'reps' ? s.amount * EX[s.ex].spr * tempoOf(tempo, s.ex) + 2 : s.amount
    return work + (n < 0 ? 0 : pauseBetween(steps, i, n, p && s.type === 'reps' ? p.grace / 1000 : 0)?.seconds || 0)
  })
}
