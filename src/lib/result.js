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
