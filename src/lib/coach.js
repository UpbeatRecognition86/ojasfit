// What the coach says on Home, and how today's workout differs from the usual one. Rule-based, from the
// same week (lib/week.js) and the same built session that the page shows, so words and page agree.
// Pure functions, checked by scripts/check-week.mjs.
import { EX, TREES, TREE_OF } from '../data/exercises.js'
import { recordKind, gainOf, weekRun } from './result.js'
import { mondayOf, plusDays } from './week.js'

const mainBlock = (session) => session.steps.filter((s) => s.section === 'core' && (s.block || 1) === 1 && !s.off)
const mainIds = (session) => [...new Set(mainBlock(session).map((s) => s.ex))]
const has = (session, id) => session.steps.some((s) => s.ex === id && !s.off)

// ---------- What the last rating changed ----------
// A workout saved with its `diff` (see nextdiff.js) or, before that existed, with only `fb`.
function recorded(h) {
  const hurt = new Set((h.fb?.swapped || []).filter((x) => x.how === 'pain').map((x) => x.ex))
  const won = new Set((h.fb?.promoted || []).map((x) => x.ex))
  const list = Array.isArray(h.diff) ? h.diff : [
    ...(h.fb?.promoted || []).map((x) => { const { steps } = TREES[x.tree] || TREES[TREE_OF[x.ex]]; return { kind: 'swap', id: steps[steps.indexOf(x.ex) - 1], to_id: x.ex } }),
    ...(h.fb?.swapped || []).map((x) => (x.to ? { kind: 'swap', id: x.ex, to_id: x.to } : { kind: 'out', id: x.ex })),
    ...(h.fb?.amounts || []).map((x) => ({ kind: EX[x.ex]?.type === 'time' ? 'hold' : 'reps', id: x.ex, from: x.from, to: x.to })),
  ]
  const known = (id) => id == null || !!EX[id]
  return list.filter((c) => c && known(c.id) && known(c.to_id)).map((c) => ({ ...c, ...(won.has(c.to_id) && { won: true }), ...(hurt.has(c.id) && { hurt: true }) }))
}

// Is it so in this session? What is not is left unsaid: the plan may have been rebuilt since.
function holds(c, session) {
  const main = session.steps.filter((s) => s.section === 'core' && !s.off)
  if (c.kind === 'reps' || c.kind === 'hold') return c.from !== c.to && main.some((s) => s.ex === c.id && (s.type === 'emom' ? s.reps ?? s.hold : s.amount) === c.to)
  if (c.kind === 'rounds') return c.from !== c.to && mainBlock(session)[0]?.rounds === c.to
  if (c.kind === 'rest') return c.from !== c.to && session.rest === c.to
  if (c.kind === 'swap') return main.some((s) => s.ex === c.to_id) && !has(session, c.id)
  if (c.kind === 'out') return !has(session, c.id)
  return false
}
const ORDER = { reps: 2, hold: 2, rounds: 3, swap: 4, out: 5, rest: 6 }
const rank = (c) => (c.won ? 0 : c.hurt ? 1 : ORDER[c.kind])

// The changes after workout `h`, the most telling first. With `session` only those it really contains.
export function changesAfter(h, session = null) {
  if (!h?.rpe) return []
  return recorded(h).filter((c) => !session || holds(c, session)).sort((a, b) => rank(a) - rank(b))
}

const nameOf = (id) => ({ ex: id })
export function changeLine(c) {
  if (c.kind === 'reps' || c.kind === 'hold') return { key: `say_${c.kind}_${c.to > c.from ? 'up' : 'down'}`, vars: { x: nameOf(c.id), a: c.from, b: c.to } }
  if (c.kind === 'rounds' || c.kind === 'rest') return { key: c.kind === 'rounds' ? 'say_rounds' : 'say_breaks', vars: { a: c.from, b: c.to } }
  if (c.kind === 'swap') return { key: c.won ? 'say_won' : 'say_swap', vars: { x: nameOf(c.to_id), y: nameOf(c.id) } }
  return { key: 'say_out', vars: { x: nameOf(c.id) } }
}

function causeOf(h, change) {
  if (change?.hurt || h.fb?.pain) {
    const part = h.fb?.swapped?.find((x) => x.part)?.part
    return { key: part ? 'say_hurt_' + part : 'say_hurt' }
  }
  if (h.tech >= 2 && h.rpe <= 3) return { key: 'say_form' }
  return { key: h.rpe <= 2 ? 'say_easy' : h.rpe >= 4 ? 'say_hard' : 'say_right' }
}

// ---------- What "Change" did to today's session ----------
// { min: [usual, now], cut: ['skill', 'drill', 'extra'], swaps: [{ id, to }], gone: [ids], added: [ids], same }
export function adaptChange(usual, now) {
  const a = mainIds(usual)
  const b = mainIds(now)
  const swaps = []
  for (const s of now.steps) if (s.section === 'core' && s.swapped && a.includes(s.swapped) && !b.includes(s.swapped) && !swaps.some((x) => x.id === s.swapped)) swaps.push({ id: s.swapped, to: s.ex })
  const gone = a.filter((id) => !b.includes(id) && !swaps.some((x) => x.id === id))
  const added = b.filter((id) => !a.includes(id) && !swaps.some((x) => x.to === id))
  const cut = []
  if (usual.skill && !now.skill) cut.push('skill')
  if (usual.drill && !now.drill) cut.push('drill')
  if (usual.accessory && !now.accessory) cut.push('extra')
  const sig = (x) => x.steps.map((s) => `${s.section}${s.ex}${s.amount}${s.rest}`).join()
  return { min: [usual.minutes, now.minutes], cut, swaps, gone, added, same: sig(usual) === sig(now) && usual.cap === now.cap }
}

const askedFor = (adapt) => (adapt.time ? 'time' : adapt.sore?.length ? 'sore' : adapt.quiet ? 'quiet' : adapt.tight ? 'tight' : null)
function adaptedLines(adapt, usual, now) {
  const c = adaptChange(usual, now)
  if (c.same) return [{ key: 'say_fits' }]
  const lead = adapt.time ? { key: 'say_cut', vars: { n: now.minutes } } : { key: 'say_' + askedFor(adapt) }
  const swap = c.swaps[0] ? { key: 'say_swap', vars: { x: nameOf(c.swaps[0].to), y: nameOf(c.swaps[0].id) } } : null
  const main = !c.swaps.length && !c.gone.length && !c.added.length ? { key: 'say_mainStays' } : null
  return [lead, swap || main].filter(Boolean)
}

// ---------- The sentence at the top ----------
const first = (p) => p.name.split(' ')[0]
const nextLine = (c) => (c.week.next && c.nextTitle ? [{ key: c.week.next.date === plusDays(c.today, 1) ? 'say_nextTomorrow' : 'say_next', vars: { w: { title: c.nextTitle }, d: { day: c.week.next.date } } }] : [])

// One or two short sentences for the day that is on show: [{ key, vars }]. In vars, { ex } is a move,
// { title } a workout, { day } a date to be named; the page puts them in the reader's language.
//   c: { p, today, day, week, session, usual, adapt, live, nextTitle, benchAgain }
//   day and week come from planWeek; session is the one built for that day, usual the same without
//   today's changes; live an unfinished workout; benchAgain the week in which the first test returns.
export function coachSay(c) {
  const { p, today, day, week, session } = c
  const name = first(p)
  if (day.date === today && c.live) return [{ key: 'say_resume', vars: { x: nameOf(c.live) } }]

  if (day.kind === 'done') {
    const h = day.entries[day.entries.length - 1]
    if (day.date !== today) return [{ key: 'say_was', vars: { w: { title: h.title }, n: h.minutes } }]
    const kind = recordKind(p, h)
    if (kind === 'best') return [{ key: 'say_best', vars: { name, n: gainOf(p, h) } }]
    if (kind === 'start') return [{ key: 'say_startTime', vars: { name } }, ...nextLine(c)]
    const run = weekRun(p, today)
    const lead = week.done < week.goal ? { key: 'say_good', vars: { name } } : run >= 2 ? { key: 'say_weeks', vars: { n: run } } : { key: 'say_goalMet', vars: { n: week.done } }
    return [lead, ...nextLine(c)]
  }
  if (day.kind === 'end') return [day.date === today ? { key: 'say_finished', vars: { name } } : { key: 'say_ends', vars: { d: { day: day.date } } }]
  if (day.kind === 'rest') {
    if (day.date < today) return [{ key: 'say_nothing', vars: { d: { day: day.date } } }]
    if (day.date > today) return [{ key: 'say_restOn', vars: { d: { day: day.date } } }]
    return [week.done >= week.goal ? { key: 'say_goalMet', vars: { n: week.done } } : { key: 'say_rest' }, ...nextLine(c)]
  }

  const lead = mainIds(session)
  const pair = { x: nameOf(lead[0]), y: nameOf(lead[1] || lead[0]) }
  const about = { key: 'say_first1', vars: { x: pair.x } }
  if (day.date > today) return [{ key: lead.length > 1 ? 'say_on' : 'say_on1', vars: { ...pair, d: { day: day.date } } }]

  // Today's session.
  const last = p.history[p.history.length - 1]
  if (c.adapt && askedFor(c.adapt)) return adaptedLines(c.adapt, c.usual, session)
  if (!last) return session.benchmark ? [{ key: 'say_first', vars: { w: { title: session.title } } }, { key: 'say_again', vars: { n: c.benchAgain } }] : [{ key: 'say_welcome', vars: { name } }, about]
  if (session.light === 'comeback') return [{ key: 'say_back', vars: { name } }, { key: 'say_lighter' }]
  if (week.moved) return [{ key: 'say_moved', vars: { d: { day: week.moved } } }, { key: 'say_nothingLost' }]
  const [change] = changesAfter(last, session)
  if (change) return [causeOf(last, change), changeLine(change)]
  if (last.fb?.pain) return [causeOf(last), { key: 'say_care' }]
  if (session.benchmark) return [{ key: 'say_benchBack', vars: { w: { title: session.title } } }, { key: 'say_compare' }]
  if (session.light === 'deload') return [{ key: 'say_deload' }, { key: 'say_lighter' }]
  if (last.rpe && Array.isArray(last.diff) && !last.diff.length) return [causeOf(last), { key: session.peakId ? 'say_peakSame' : 'say_same' }]
  if (week.away >= (week.goal >= 5 ? 3 : week.goal >= 3 ? 4 : 5)) return [{ key: 'say_goodToSee', vars: { name } }, about]
  const run = weekRun(p, today)
  if (run >= 2 && week.done + week.todo >= week.goal) return [{ key: week.todo === 1 ? 'say_keep1' : 'say_keep', vars: { n: run, m: week.todo } }]
  if (week.todo === 1 && week.done + 1 >= week.goal) return [{ key: 'say_lastOne' }, about]
  return [{ key: lead.length > 1 ? 'say_today' : 'say_today1', vars: pair }]
}

// Minutes trained in each of the last `n` calendar weeks (oldest first).
const pad = (n) => String(n).padStart(2, '0')
const dayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export function weeklyMinutes(p, n = 8) {
  const ws = mondayOf(dayStr())
  return Array.from({ length: n }, (_, i) => {
    const start = plusDays(ws, -7 * (n - 1 - i))
    const end = plusDays(start, 7)
    const items = p.history.filter((h) => h.date >= start && h.date < end)
    return { start, minutes: items.reduce((a, h) => a + h.minutes, 0), sessions: items.length }
  })
}
