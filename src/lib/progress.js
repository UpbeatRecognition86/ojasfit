// What the Progress tab may say about someone getting stronger. Everything is read from saved
// workouts; when there is nothing to compare yet these functions return no comparison.
import { EX } from '../data/exercises.js'
import { PMAP, SPLITS, defaultLength } from '../data/journeys.js'

// The same rule the ladders use: strict form and effort 3 or less.
const isClean = (h) => h.done && h.tech === 1 && h.rpe <= 3
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)

// Per move: the biggest set of the first clean workout that had it, and the best clean set since.
// `from` and `to` are equal until a later workout beats the first one.
export function moveGains(p) {
  const moves = {}
  for (const h of [...(p.history || [])].sort(byDate)) {
    if (!isClean(h)) continue
    const hurt = (h.flags || []).filter((f) => f.how === 'pain').map((f) => f.ex)
    for (const [ex, n] of Object.entries(h.done)) {
      if (!EX[ex] || !(n > 0) || hurt.includes(ex)) continue
      const m = (moves[ex] ||= { ex, from: n, to: n, since: h.date, times: 0 })
      m.times += 1
      m.to = Math.max(m.to, n)
    }
  }
  // The best set counts even when the workout it came from has been shortened (see compact in merge.js).
  for (const m of Object.values(moves)) m.to = Math.max(m.to, p.best?.[m.ex] || 0)
  const all = Object.values(moves)
  return {
    better: all.filter((m) => m.to > m.from).sort((a, b) => b.to / b.from - a.to / a.from || b.times - a.times),
    level: all.filter((m) => m.to === m.from).sort((a, b) => b.times - a.times || b.to - a.to),
  }
}

// Per Peak and split: first and latest time. A lower time is better.
export function peakTimes(p) {
  const runs = {}
  for (const h of [...(p.history || [])].sort(byDate)) {
    if (!h.pid || !(h.time > 0) || !PMAP[h.pid]) continue
    const split = SPLITS.includes(h.split) ? h.split : 'summit'
    ;(runs[`${h.pid}:${split}`] ||= { pid: h.pid, split, list: [] }).list.push({ time: h.time, date: h.date })
  }
  const all = Object.values(runs).map(({ pid, split, list }) => {
    const first = list[0]
    const last = list[list.length - 1]
    return { pid, split, first, last, best: Math.min(...list.map((x) => x.time)), faster: list.length > 1 ? first.time - last.time : null }
  })
  return { again: all.filter((x) => x.faster !== null).sort((a, b) => b.faster - a.faster), once: all.filter((x) => x.faster === null).sort((a, b) => (a.last.date < b.last.date ? 1 : -1)) }
}

export const weeklyGoal = (p) => (p.days || 3) * (p.length || defaultLength(p.level))

// Net steps climbed per ladder, from what the coach changed after each workout.
export function stepsClimbed(p) {
  const n = {}
  for (const h of p.history || []) {
    for (const x of h.fb?.promoted || []) n[x.tree] = (n[x.tree] || 0) + 1
    for (const x of h.fb?.regressed || []) n[x.tree] = (n[x.tree] || 0) - 1
  }
  return n
}
