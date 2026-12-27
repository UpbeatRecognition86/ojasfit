import { stats, dayStr, addDays, weekStart } from './store.jsx'
import { recordKind, weekRun } from './result.js'

// What the Coach says on Home. Rule-based: it reads the person's recent history
// and explains what it is doing, so the adaptation is visible rather than hidden.
export function coachMessage(p, ctx) {
  const st = stats(p)
  const today = dayStr()
  const last = p.history[p.history.length - 1]
  const name = p.name.split(' ')[0]
  if (!last) return { key: 'c_welcome', vars: { name } }
  if (ctx.finished) return { key: 'c_journeyDone', vars: { name } }
  if (ctx.weekDone) return { key: 'c_weekDone', vars: { n: ctx.dpw } }
  const doneToday = st.days.has(today)
  const record = doneToday && recordKind(p, last)
  if (record) return { key: record === 'best' ? 'c_pb' : 'c_start', vars: { name } }
  // Only promise what the next session really does.
  if (ctx.comeback) return { key: 'c_longGap', vars: { name } }
  if (last.fb?.pain) return { key: 'c_pain', vars: {} }
  if (last.rpe && last.rpe <= 2 && last.fb?.change > 0) return { key: 'c_easy', vars: {} }
  if (last.rpe && last.rpe >= 4) return { key: 'c_hard', vars: {} }
  // The habit is counted in weeks that met the goal: rest days are part of the plan, not a broken streak.
  const run = weekRun(p, today)
  const toGo = p.days - st.weekCount
  if (doneToday) return { key: run >= 2 && toGo <= 0 ? 'c_weekRun' : 'c_doneToday', vars: { n: run } }
  let gap = 0
  let d = addDays(today, -1)
  while (!st.days.has(d) && gap < 30) { gap++; d = addDays(d, -1) }
  // Longer than the plan's own rest days, not a reminder about them.
  if (gap >= (p.days >= 5 ? 2 : p.days >= 3 ? 3 : 4)) return { key: 'c_gap', vars: { n: gap } }
  if (run >= 2 && toGo > 0) return { key: 'c_keepWeeks', vars: { n: run, left: toGo } }
  if (ctx.left === 1) return { key: 'c_lastOfWeek', vars: {} }
  return { key: 'c_ready', vars: { n: ctx.left } }
}

// Minutes trained in each of the last `n` calendar weeks (oldest first).
export function weeklyMinutes(p, n = 8) {
  const ws = weekStart()
  return Array.from({ length: n }, (_, i) => {
    const start = addDays(ws, -7 * (n - 1 - i))
    const end = addDays(start, 7)
    const items = p.history.filter((h) => h.date >= start && h.date < end)
    return { start, minutes: items.reduce((a, h) => a + h.minutes, 0), sessions: items.length }
  })
}
