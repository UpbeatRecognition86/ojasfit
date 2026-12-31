// What a finished workout counts for. Pure functions, checked by scripts/check-player.mjs.
import { pbKey } from '../data/journeys.js'
import { stepSeconds } from './plan.js'

export const ENOUGH = 0.5 // share of the main work needed for a workout to count
const isMain = (s) => s.section !== 'warm' && s.section !== 'cool'
// A step's name in `marks`: the moves of an AMRAP loop come round again, the others do not.
export const markOf = (step, i, pass) => (step.loop ? `${i}-${pass}` : `${i}`)

// marks: { [markOf]: true when done, false when skipped }.
// Steps left out because something went on hold do not count; a Peak changed that way has no time.
// share: how much of the main work was done, by time. clean: nothing in the timed Peak was skipped.
export function outcome(session, marks) {
  let all = 0
  let did = 0
  let skipped = 0
  session.steps.forEach((s, i) => {
    if (!isMain(s) || s.loop || s.off) return
    const sec = stepSeconds(s)
    all += sec
    if (marks[i]) did += sec; else skipped += 1
  })
  const loop = Object.entries(marks).filter(([k]) => session.steps[parseInt(k, 10)]?.loop)
  if (session.steps.some((s) => s.loop)) {
    const done = loop.filter(([, ok]) => ok).length
    all += session.cap
    if (loop.length) did += (session.cap * done) / loop.length
    skipped += loop.length - done
  }
  return { share: all ? did / all : 1, skipped, clean: session.steps.every((s, i) => !s.timed || (marks[i] === true && !s.held && !s.off)) }
}

// Hardly anything of it was sure: then no number is shown, instead of a zero for someone who trained.
export const vague = (h) => !!h.part && !h.reps

// How much of a workout someone says they did, who had not touched the phone for long.
export const SHARES = { all: 1, most: 0.8, half: 0.5, start: 0.2 }
// Puts that answer into the workout. h.doubt: { seconds, reps, done, skipped }, what is sure without an
// answer; it always counts, and the share is taken of the whole. The day itself still counts. `part` says
// that this was put right, so that a copy on another phone does not undo it (see mergeEntry).
// h.doubt.share keeps the answer while the page is still open, where it can be changed.
export function settle(p, h, share = SHARES[h.doubt?.share] ?? 1) {
  const sure = h.doubt
  if (!sure || h.rpe != null) return
  delete h.doubt
  if (share >= 1 || h.part) return
  const of = (all, least) => Math.min(all, Math.max(least, Math.round(all * share)))
  const full = h.seconds, seconds = of(full, sure.seconds), minutes = Math.max(1, Math.round(seconds / 60)), was = h.points || 0
  h.points = Math.max(0, was - Math.max(0, h.minutes - minutes) * 10)
  h.kcal = Math.round((h.kcal * seconds) / Math.max(1, h.seconds))
  // The moves come in the order of the workout: the first ones were done.
  const all = Object.entries(h.done || {})
  h.done = { ...Object.fromEntries(all.slice(0, Math.round(all.length * share))), ...sure.done }
  Object.assign(h, { seconds, minutes, reps: of(h.reps, sure.reps), part: true })
  const skipped = Math.max(h.skipped || 0, Math.round((sure.skipped || 0) * (1 - share)))
  if (skipped) h.skipped = skipped
  if (h.work) h.work = Math.round(h.work * (seconds / Math.max(1, full)))
  delete h.sets // how many sets of each is not known
  p.points = Math.max(0, (p.points || 0) + h.points - was)
}

// The app was closed on that page: the answer that was given counts.
export function settleAnswered(state) {
  for (const p of state.profiles) for (const h of p.history) if (h.doubt?.share) settle(p, h)
  return state
}

// ---------- Peak times ----------
const keyOf = (h) => pbKey(h.pid, h.split || 'summit')
const timesBefore = (p, h) => p.history.filter((x) => x.pid && x.time > 0 && x.id < h.id && keyOf(x) === keyOf(h)).map((x) => x.time)

// 'start' the first time on a Peak, 'best' when it beat an earlier time, otherwise null. Workouts
// saved by earlier versions called a first time a personal best; the history tells them apart.
export function recordKind(p, h) {
  if (!h.pid || !(h.time > 0)) return null
  if (h.first) return 'start'
  if (!h.pb) return null
  return h.prev || timesBefore(p, h).length ? 'best' : 'start'
}
// Seconds faster than the best before it.
export const gainOf = (p, h) => (h.prev || Math.min(...timesBefore(p, h))) - h.time

// Takes a wrong time off a Peak; the next best real time takes its place. The time is remembered
// in p.struck so that a copy from another phone cannot bring it back (see dropStruck).
export function removeTime(p, key) {
  const time = p.pbs?.[key]
  if (!time) return
  p.struck = { ...p.struck, [key]: [...(p.struck?.[key] || []), time] }
  for (const h of p.history) if (h.pid && h.time === time && keyOf(h) === key) { h.time = null; h.pb = false; h.first = false }
  dropStruck(p)
}
const wrong = (p) => Object.keys(p.struck || {}).filter((k) => p.struck[k].includes(p.pbs?.[k]))
export const hasStruck = (p) => wrong(p).length > 0
export function dropStruck(p) {
  for (const key of wrong(p)) {
    const left = p.history.filter((h) => h.pid && h.time > 0 && keyOf(h) === key && !p.struck[key].includes(h.time)).map((h) => h.time)
    if (left.length) p.pbs[key] = Math.min(...left)
    else delete p.pbs[key]
  }
}

// ---------- What the finish page says ----------
// The move that stands for a workout: a ladder move of its main part, never one of the drill. Workouts
// saved before moves were marked as `main` go by the ladders they trained.
export function leadMove(h, ok = () => true) {
  const all = (h.moves || []).filter((m) => ok(m.ex))
  const main = all.filter((m) => m.main)
  const list = main.length ? main : all
  return (list.find((m) => m.tree && (m.main || h.trees?.includes(m.tree))) || list[0])?.ex || null
}

// How this workout compares with the last time the same one was done, only where that is good news or
// neutral: { kind: 'first' }, { kind: 'more', of: 'rounds' | 'reps', n }, { kind: 'same', of } or
// { kind: 'count', n } (how many times it has been done). A Peak time has its own words (recordKind).
export function compareLast(p, h) {
  const name = (x) => `${x.title?.en}|${x.pid || ''}|${x.split || ''}`
  const before = p.history.filter((x) => x.id < h.id && name(x) === name(h))
  const last = before.at(-1)
  if (!last) return { kind: 'first' }
  const of = h.loops > 0 ? 'rounds' : 'reps'
  const [a, b] = of === 'rounds' ? [last.loops, h.loops] : [last.reps, h.reps]
  // A light week asks for less, so it is not measured against a full one.
  if (a > 0 && b > 0 && !h.light && !last.light) {
    if (b > a) return { kind: 'more', of, n: b - a }
    if (b === a) return { kind: 'same', of }
  }
  return { kind: 'count', n: before.length + 1 }
}

// Different days trained in the week of a workout, up to that workout: { n, goal }.
export function weekOf(p, h) {
  const w = monday(h.date)
  const days = new Set(p.history.filter((x) => x.id <= h.id && monday(x.date) === w).map((x) => x.date))
  return { n: days.size, goal: h.goal || p.days || 3 }
}

// The person as they were before their last workout, for what is new since: badges and rank.
export function beforeLast(p, h) {
  const history = p.history.filter((x) => x !== h)
  const pbs = { ...p.pbs }
  if (h.pid && h.first) delete pbs[keyOf(h)]
  const over = h.jid && (p.completed || []).includes(h.jid) && !history.some((x) => x.jid === h.jid && x.idx >= h.idx)
  return { ...p, history, pbs, points: (p.points || 0) - (h.points || 0), completed: over ? p.completed.filter((j) => j !== h.jid) : p.completed }
}

// ---------- Weeks in a row ----------
const at = (str) => { const [y, m, d] = str.split('-').map(Number); return Date.UTC(y, m - 1, d) }
const monday = (str) => { const t = at(str); return t - ((new Date(t).getUTCDay() + 6) % 7) * 864e5 }

// Weeks in a row (Monday to Sunday) in which the weekly goal was met. This week adds to the run once
// its goal is met and never breaks it before that. The goal is the one the week was trained with.
export function weekRun(p, today) {
  const weeks = new Map()
  for (const h of p.history) {
    const w = monday(h.date)
    const x = weeks.get(w) || { days: new Set(), goal: 0 }
    x.days.add(h.date)
    if (h.goal) x.goal = h.goal
    weeks.set(w, x)
  }
  const met = (w) => { const x = weeks.get(w); return !!x && x.days.size >= (x.goal || p.days || 3) }
  const now = monday(today)
  let run = met(now) ? 1 : 0
  for (let w = now - 7 * 864e5; met(w); w -= 7 * 864e5) run++
  return run
}
