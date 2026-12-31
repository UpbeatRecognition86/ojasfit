// Where the sessions of a week fall. The week runs from Monday to Sunday and follows the days that were
// really trained, with any workout, not a place in a list:
//   - never more sessions than the person chose, and none once the week's goal is met;
//   - a missed day moves forward to the first day that suits it, and is never called a failure;
//   - with 2 or 3 days a week there is a day between two workouts, with 4 at most two in a row,
//     with 5 at most three;
//   - the first workout ever is today, whatever day it is, and the day after it is free, as it is after
//     the first workout of someone who has been away for two weeks or more;
//   - when the rest of the week has no room for all of them, the plan is smaller, not more crowded.
// Pure functions on days saved as text ("2026-12-31"), checked by scripts/check-week.mjs. They count in
// whole calendar days, so summer time and a phone taken to another time zone make no difference.
import { TRAIN_DAYS, FRESH_DAYS, daysPerWeek } from './plan.js'

const DAY = 864e5
const ms = (date) => { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y, m - 1, d) }
export const plusDays = (date, n) => new Date(ms(date) + n * DAY).toISOString().slice(0, 10)
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY)
export const mondayOf = (date) => plusDays(date, -((new Date(ms(date)).getUTCDay() + 6) % 7))
export const goalOf = (p) => daysPerWeek(null, p)

const IN_A_ROW = { 2: 1, 3: 1, 4: 2, 5: 3, 6: 6 } // most training days without a free one between them

const trainedDays = (p) => new Set((p.history || []).map((h) => h?.date).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)))

// Every choice of `size` or fewer out of `n` days, by place: the largest first, earlier days before later ones.
const known = {}
function choices(n, size) {
  const key = `${n} ${size}`
  if (known[key]) return known[key]
  const out = []
  for (let bits = 0; bits < 1 << n; bits++) {
    const pick = Array.from({ length: n }, (_, k) => k).filter((k) => bits & (1 << k))
    if (pick.length <= size) out.push(pick)
  }
  return (known[key] = out.sort((a, b) => b.length - a.length || a.join().localeCompare(b.join())))
}

// The first workout, ever or after a long break: the day after it is for rest.
const isFresh = (date, all) => { for (let k = 1; k < FRESH_DAYS; k++) if (all.has(plusDays(date, -k))) return false; return true }

// The training days still to come in the week of `monday`, from `from` on. `busy` holds the days
// trained or planned around them, `must` a day that has to be used.
function place(goal, monday, from, busy, must = null) {
  const week = Array.from({ length: 7 }, (_, k) => plusDays(monday, k))
  const need = goal - week.filter((d) => busy.has(d)).length
  if (need <= 0) return []
  const open = week.filter((d) => d >= from && !busy.has(d))
  const fits = (pick) => {
    if (must && !pick.includes(must)) return false
    const all = new Set([...busy, ...pick])
    return pick.every((d) => {
      const eve = plusDays(d, -1)
      if (all.has(eve) && isFresh(eve, all)) return false
      let run = 1
      for (let x = plusDays(d, -1); all.has(x); x = plusDays(x, -1)) run++
      for (let x = plusDays(d, 1); all.has(x); x = plusDays(x, 1)) run++
      return run <= IN_A_ROW[goal]
    })
  }
  // As close as possible to the usual days of the plan; the earlier choice when two are as close.
  const usual = TRAIN_DAYS[goal]
  const far = (pick) => pick.reduce((a, d, k) => a + Math.abs(daysBetween(monday, d) - usual[usual.length - pick.length + k]), 0)
  let best = []
  let least = Infinity
  for (const places of choices(open.length, need)) {
    if (places.length < best.length) break
    const pick = places.map((k) => open[k])
    if (fits(pick) && far(pick) < least) { best = pick; least = far(pick) }
  }
  return best
}

// Was a session planned for this day of the past, on the morning of that day?
function wasPlanned(goal, date, trained) {
  const before = new Set([...trained].filter((d) => d < date))
  return place(goal, mondayOf(date), date, before).includes(date)
}

// The strip on Home and everything the coach says about the week come from this one answer.
//   left   sessions left in the journey; idx  the number of the next one
//   days   [{ date, kind, idx?, entries? }] from `back` days ago to `ahead` days from now
//          kind: 'done' trained · 'session' planned · 'rest' · 'end' the journey is over
//   goal   days a week the person chose; done  days trained this week; todo  sessions still planned in it
//   moved  the day of this week whose session is today, because it was not trained then, or null
//   next   the next planned day that is not today, or null
//   away   days since the last workout, null before the first one
export function planWeek(p, today, { idx = 0, left = Infinity, back = 14, ahead = 7 } = {}) {
  const goal = goalOf(p)
  const trained = trainedDays(p)
  const first = trained.size ? [...trained].sort()[0] : null
  const monday = mondayOf(today)

  // This week from today on, then as many weeks as the strip shows, each knowing the days before it.
  const busy = new Set(trained)
  const planned = []
  for (let w = monday; w <= plusDays(today, ahead + 7); w = plusDays(w, 7)) {
    for (const d of place(goal, w, w < today ? today : w, busy, !first && w === monday ? today : null)) { planned.push(d); busy.add(d) }
  }

  // Sessions in their order; after the last one the journey is over.
  const num = new Map()
  let end = null
  planned.forEach((d, k) => { if (k < left) num.set(d, idx + k); else end ??= d })
  if (left <= 0) end = trained.has(today) ? plusDays(today, 1) : today

  const last = [...trained].filter((d) => d <= today).sort().pop() || null
  const oldest = first && first < monday ? first : monday
  const start = oldest > plusDays(today, -back) ? oldest : plusDays(today, -back)
  const days = []
  for (let d = start; d <= plusDays(today, ahead); d = plusDays(d, 1)) {
    if (trained.has(d)) days.push({ date: d, kind: 'done', entries: p.history.filter((h) => h?.date === d) })
    else if (num.has(d)) days.push({ date: d, kind: 'session', idx: num.get(d) })
    else days.push({ date: d, kind: d === end ? 'end' : 'rest' })
  }

  let moved = null
  if (num.has(today) && first) for (let d = last >= monday ? plusDays(last, 1) : monday; d < today && !moved; d = plusDays(d, 1)) {
    if (d > first && wasPlanned(goal, d, trained)) moved = d
  }
  const inWeek = (d) => d >= monday && d <= plusDays(monday, 6)
  const next = [...num.keys()].find((d) => d > today)
  return {
    days, goal, moved,
    done: [...trained].filter(inWeek).length,
    todo: [...num.keys()].filter(inWeek).length,
    next: next ? { date: next, idx: num.get(next) } : null,
    away: last ? daysBetween(last, today) : null,
  }
}
