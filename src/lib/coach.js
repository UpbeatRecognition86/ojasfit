// What the coach says on Home, and how today's workout differs from the usual one. Rule-based, from the
// same week (lib/week.js) and the same built session that the page shows, so words and page agree.
// Pure functions, checked by scripts/check-week.mjs.
import { EX, TREES, TREE_OF } from '../data/exercises.js'
import { recordKind, gainOf, weekRun } from './result.js'
import { stillTrue } from './nextdiff.js'
import { mondayOf, plusDays } from './week.js'

const mainBlock = (session) => session.steps.filter((s) => s.section === 'core' && (s.block || 1) === 1 && !s.off)
const mainIds = (session) => [...new Set(mainBlock(session).map((s) => s.ex))]
const has = (session, id) => session.steps.some((s) => s.ex === id && !s.off)

// ---------- What the last rating changed ----------
// A workout rated before the app wrote down what a rating changed (`diff`, see nextdiff.js) has only `fb`.
function fromFb(fb) {
  const rows = [
    ...(fb?.promoted || []).map((x) => { const { steps } = TREES[x.tree] || TREES[TREE_OF[x.ex]]; return { kind: 'swap', id: steps[steps.indexOf(x.ex) - 1], to_id: x.ex, dir: 'up' } }),
    ...(fb?.swapped || []).map((x) => (x.to ? { kind: 'swap', id: x.ex, to_id: x.to, dir: 'down' } : { kind: 'out', id: x.ex, dir: 'down' })),
    ...(fb?.amounts || []).map((x) => ({ kind: EX[x.ex]?.type === 'time' ? 'hold' : 'reps', id: x.ex, from: x.from, to: x.to, dir: x.to > x.from ? 'up' : 'down' })),
  ]
  return rows.filter((r) => EX[r.id] && (r.kind !== 'swap' || EX[r.to_id]))
}
// Is it so in this session? What is not is left unsaid: the plan may have been rebuilt since.
function holds(r, session) {
  const main = session.steps.filter((s) => s.section === 'core' && !s.off)
  if (r.kind === 'swap') return main.some((s) => s.ex === r.to_id) && !has(session, r.id)
  if (r.kind === 'out') return !has(session, r.id)
  return r.from !== r.to && main.some((s) => s.ex === r.id && (s.type === 'emom' ? s.reps ?? s.hold : s.amount) === r.to)
}
const isFor = (h, { jid, idx }) => h.next?.jid === jid && h.next.idx === idx
const ORDER = { reps: 3, hold: 3, rounds: 4, swap: 5, in: 6, out: 6 }
const rank = (r) => (r.won ? 0 : r.hurt ? 1 : r.split ? 2 : ORDER[r.kind] ?? 7)

// What the rating of workout `h` changed in session `at` ({ jid, idx }), only what `session` really holds.
// What answers the rating comes first, then the most telling.
export function changesIn(h, session, at) {
  if (!h?.rpe) return []
  const rows = h.next ? (isFor(h, at) ? (h.diff || []).filter((r) => stillTrue(r, session, h.diff)) : []) : fromFb(h.fb).filter((r) => holds(r, session))
  const hurt = new Set((h.fb?.swapped || []).filter((x) => x.how === 'pain').map((x) => x.ex))
  const won = new Set((h.fb?.promoted || []).map((x) => x.ex))
  const other = (r) => (h.next && r.dir !== (h.next.say === 'less' ? 'down' : 'up') ? 1 : 0)
  return rows.map((r) => ({ ...r, ...(won.has(r.to_id) && { won: true }), ...(hurt.has(r.id) && { hurt: true }) })).sort((a, b) => other(a) - other(b) || rank(a) - rank(b))
}

// ---------- What this person really did ----------
// A change is planned against the plan, but it is read as "more than last time". So a number only counts as
// up or down when it is so against the last time that move was done.
const wasIn = (h, id) => h.done?.[id] != null || !!h.moves?.some((m) => m.ex === id)
const lastTime = (p, id) => (p.history || []).findLast((h) => wasIn(h, id))
// { from, way: 'up' | 'down' }, or null when the last time says something else, or nothing.
export function really(r, p) {
  const h = lastTime(p, r.id), from = r.kind === 'rounds' ? h?.sets?.[r.id] : h?.done?.[r.id]
  const way = r.to > from ? 'up' : r.to < from ? 'down' : null
  return way && way === (r.to > r.from ? 'up' : 'down') ? { from, way } : null
}
// Never in a workout before. Workouts saved without their moves could have had it.
export const isNew = (p, id) => (p.history || []).every((h) => (h.moves || h.done) && !wasIn(h, id))
// What a workout asks of each move, warm-up and cool-down aside, in the way it is saved once done:
// { id: { n: the largest amount, sets } }
function asked(session) {
  const out = {}
  for (const s of session.steps) if (!s.off && s.section !== 'warm' && s.section !== 'cool') { const m = (out[s.ex] ||= { n: 0, sets: 0 }); m.sets++; m.n = Math.max(m.n, s.type === 'emom' ? s.reps ?? s.hold : s.amount) }
  return out
}

const nameOf = (id) => ({ ex: id })
export function changeLine(r, p) {
  if (r.split) return { key: 'say_camp', vars: { a: { camp: r.split[0] }, b: { camp: r.split[1] } } }
  const to = r.to_id || r.id, x = nameOf(to)
  if (r.kind === 'swap' && !r.won) return { key: 'say_swap', vars: { x, y: nameOf(r.id) } }
  if (r.kind === 'swap' || r.kind === 'in') return { key: isNew(p, to) ? 'say_new' : r.won ? 'say_rung' : 'say_in', vars: { x } }
  if (r.kind === 'out') return { key: 'say_out', vars: { x } }
  const is = really(r, p)
  return { key: `say_${r.kind}_${is ? is.way : 'now'}`, vars: { x, ...(is && { a: is.from }), b: r.to } }
}

function causeOf(h, change) {
  if (change?.hurt || h.fb?.pain) {
    const part = h.fb?.swapped?.find((x) => x.part)?.part
    return { key: part ? 'say_hurt_' + part : 'say_hurt' }
  }
  if (h.rpe <= 3 && h.flags?.some((f) => f.how === 'hard')) return { key: 'say_tooHard' }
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
// { title } a workout, { camp } a camp, { day } a date to be named; the page puts them in the reader's language.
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
  if (session.light === 'comeback' && !(session.back > 1)) return [{ key: 'say_back', vars: { name } }, { key: 'say_lighter' }]
  if (week.moved) return [{ key: 'say_moved', vars: { d: { day: week.moved } } }, { key: 'say_nothingLost' }]
  const at = { jid: p.journeyId, idx: day.idx }
  // First what can be said with a number that is so, among what answers the rating.
  const news = changesIn(last, session, at)
  // A move that also comes elsewhere today, with another amount, has no one number to name.
  const sum = asked(session)
  const plain = (r) => r.split || !['reps', 'hold', 'rounds'].includes(r.kind) || sum[r.id]?.[r.kind === 'rounds' ? 'sets' : 'n'] === r.to
  const same = news.filter((r) => r.dir && r.dir === news[0].dir && plain(r))
  const told = same.find((r) => !/_now$/.test(changeLine(r, p).key)) || same[0]
  if (told) return [causeOf(last, told), changeLine(told, p)]
  if (last.fb?.pain) return [causeOf(last), { key: 'say_care' }]
  if (session.benchmark) return [{ key: 'say_benchBack', vars: { w: { title: session.title } } }, { key: 'say_compare' }]
  if (session.light === 'comeback') return [{ key: 'say_backDay', vars: { n: session.back } }, { key: 'say_lighter' }]
  if (session.light === 'deload') return [{ key: 'say_deload' }, { key: 'say_lighter' }]
  const today1 = { key: lead.length > 1 ? 'say_today' : 'say_today1', vars: pair }
  // The same climb only for someone whose last time on this Peak was at the same camp.
  const climb = session.peakId && p.history.findLast((h) => h.pid === session.peakId)
  const climbed = climb && (climb.split || 'summit') === (session.split || 'summit') && !last.light && !last.diff?.length
  if (last.rpe && isFor(last, at) && last.next.say === 'same') return [causeOf(last), climbed ? { key: 'say_peakSame' } : today1]
  if (week.away >= (week.goal >= 5 ? 3 : week.goal >= 3 ? 4 : 5)) return [{ key: 'say_goodToSee', vars: { name } }, about]
  const run = weekRun(p, today)
  if (run >= 2 && week.done + week.todo >= week.goal) return [{ key: week.todo === 1 ? 'say_keep1' : 'say_keep', vars: { n: run, m: week.todo } }]
  if (week.todo === 1 && week.done + 1 >= week.goal) return [{ key: 'say_lastOne' }, about]
  return [today1]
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
