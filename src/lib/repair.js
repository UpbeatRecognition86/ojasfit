// Puts right what damaged or foreign data could break: a missing date, an unknown move, text where
// a number belongs. Sound data comes through unchanged. Called by migrate(), so it covers this
// phone's storage, the cloud copy and backup files alike.
import { EX, TREES } from '../data/exercises.js'
import { JMAP, PMAP, SPLITS } from '../data/journeys.js'

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d))
const pad = (n) => String(n).padStart(2, '0')
// Workout ids are the time they were saved.
const dateOf = (id) => { const d = new Date(Number(id)); const y = d.getFullYear(); return y >= 2020 && y < 2100 ? `${y}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : null }
// Keeps the entries of a map that pass the test; anything but a map becomes an empty one.
const only = (map, ok) => (isObj(map) ? Object.fromEntries(Object.entries(map).filter(([k, v]) => ok(v, k))) : {})
const fix = (o, key, ok, value) => { if (o[key] !== undefined && !ok(o[key])) { if (value === undefined) delete o[key]; else o[key] = value } }

const known = (list) => list.filter((x) => isObj(x) && EX[x.ex] && (x.to == null || isNum(x.to) || EX[x.to]) && (!x.tree || TREES[x.tree]))
// What a rating changed (see nextdiff.js): rows with an unknown move or a missing number are left out.
const KINDS = ['reps', 'hold', 'rounds', 'rest', 'swap', 'out', 'in']
const isRow = (r) => isObj(r) && KINDS.includes(r.kind) && isNum(r.from) && isNum(r.to) && ['up', 'down', ''].includes(r.dir)
  && (r.kind === 'rest' || (typeof r.id === 'string' && !!EX[r.id])) && (r.kind !== 'swap' || (typeof r.to_id === 'string' && !!EX[r.to_id]))
  && (r.split === undefined || (Array.isArray(r.split) && r.split.length === 2 && r.split.every((x) => SPLITS.includes(x))))
const isNext = (n) => isObj(n) && ['less', 'more', 'mix', 'same', 'test', 'end'].includes(n.say)
  && (n.say === 'end' || (typeof n.jid === 'string' && !!JMAP[n.jid] && isNum(n.idx))) && (n.title === undefined || (isObj(n.title) && typeof n.title.en === 'string'))
// The one-off change planned for one session (see nudgeFor in plan.js).
const isNudge = (n) => isObj(n) && typeof n.jid === 'string' && !!JMAP[n.jid] && isNum(n.idx) && isDate(n.until)
  && ['step', 'rung', 'camp', 'sets', 'drill', 'land', 'pairs', 'before'].every((k) => n[k] === undefined || isNum(n[k]))
  && (n.peak === undefined || !!PMAP[n.peak])
  && (n.first === undefined || (Array.isArray(n.first) && n.first.every((tr) => TREES[tr])))
  && ['top', 'floor'].every((k) => n[k] === undefined || (isObj(n[k]) && Object.entries(n[k]).every(([ex, v]) => EX[ex] && isNum(v))))

function repairEntry(h, near) {
  h.date = isDate(h.date) ? h.date : dateOf(h.id) || near
  if (!h.date) return null
  if (h.id == null) h.id = Date.parse(h.date)
  for (const k of ['seconds', 'reps', 'loops', 'time', 'idx', 'goal', 'rpe', 'tech', 'prev']) fix(h, k, (v) => v === null || isNum(v))
  if (!(isNum(h.minutes) && h.minutes >= 0)) h.minutes = Math.round((h.seconds || 0) / 60)
  if (!(isNum(h.kcal) && h.kcal >= 0)) h.kcal = 0
  fix(h, 'points', isNum, 0)
  if (typeof h.title === 'string') h.title = { en: h.title }
  fix(h, 'title', (v) => isObj(v) && typeof v.en === 'string')
  fix(h, 'moves', Array.isArray, []); fix(h, 'flags', Array.isArray, []); fix(h, 'trees', Array.isArray, [])
  if (h.moves) h.moves = known(h.moves)
  if (h.flags) h.flags = known(h.flags)
  if (h.trees) h.trees = h.trees.filter((tr) => TREES[tr])
  for (const k of ['done', 'plan']) if (h[k] !== undefined) h[k] = only(h[k], (n, ex) => EX[ex] && isNum(n))
  fix(h, 'fb', (v) => v === null || isObj(v))
  for (const k of ['promoted', 'regressed', 'amounts', 'progress', 'swapped']) if (h.fb?.[k] !== undefined) h.fb[k] = Array.isArray(h.fb[k]) ? known(h.fb[k]) : []
  fix(h, 'ratedAt', isNum)
  fix(h, 'part', (v) => v === true)
  for (const k of ['land', 'work']) fix(h, k, (v) => isNum(v) && v >= 0)
  if (h.sets !== undefined) h.sets = only(h.sets, (n, ex) => EX[ex] && isNum(n))
  fix(h, 'doubt', (v) => isObj(v) && isNum(v.seconds) && isNum(v.reps) && isObj(v.done) && isNum(h.seconds) && isNum(h.reps))
  if (h.doubt) { h.doubt.done = only(h.doubt.done, (n, ex) => EX[ex] && isNum(n)); fix(h.doubt, 'share', (v) => ['all', 'most', 'half', 'start'].includes(v)) }
  if (h.diff !== undefined) { if (Array.isArray(h.diff)) h.diff = h.diff.filter(isRow); else delete h.diff }
  fix(h, 'next', isNext)
  return h
}

function repairProfile(p, n) {
  if (typeof p.id !== 'string' && typeof p.id !== 'number') p.id = `r${n}`
  if (typeof p.name !== 'string' || !p.name.trim()) p.name = 'OjasFit'
  const list = (Array.isArray(p.history) ? p.history : []).filter(isObj)
  let near = list.map((h) => (isDate(h.date) ? h.date : dateOf(h.id))).find(Boolean) || null
  p.history = list.map((h) => { const x = repairEntry(h, near); near = x?.date || near; return x }).filter(Boolean)
  p.weights = (Array.isArray(p.weights) ? p.weights : []).filter((w) => isObj(w) && isDate(w.date) && w.kg > 0 && isNum(Number(w.kg))).map((w) => (isNum(w.kg) ? w : { ...w, kg: Number(w.kg) }))
  if (p.level !== undefined && !['beginner', 'inter', 'advanced'].includes(p.level)) p.level = 'beginner'
  for (const k of ['kg', 'cm']) if (p[k] != null && !(isNum(p[k]) && p[k] > 0)) p[k] = Number(p[k]) > 0 ? Number(p[k]) : null
  p.days = isNum(Number(p.days)) && Number(p.days) > 0 ? Number(p.days) : 3
  if (!isNum(p.points)) p.points = p.history.reduce((a, h) => a + (h.points || 0), 0)
  for (const k of ['length', 'volume', 'rest', 'difficulty', 'ladders']) fix(p, k, (v) => isNum(v) && v > 0)
  for (const k of ['updatedAt', 'coachAt', 'born']) fix(p, k, isNum)
  for (const k of ['limits', 'completed']) if (!Array.isArray(p[k])) p[k] = []
  if (p.adapt != null && !(isObj(p.adapt) && (p.adapt.sore === undefined || Array.isArray(p.adapt.sore)))) p.adapt = null
  fix(p, 'nudge', isNudge)
  const maps = { progress: (v) => isNum(v) && v >= 0, pbs: (v) => isNum(v) && v > 0, best: isNum, loads: isNum, moved: isDate, swaps: isDate, avoids: isDate, frozen: isDate, mastery: isObj, struck: Array.isArray, ups: (v) => Array.isArray(v) && v.every(Array.isArray), holds: isObj, tiers: isNum, tempo: (v) => isNum(v) && v >= 0.7 && v <= 1.8 }
  for (const [k, ok] of Object.entries(maps)) if (p[k] !== undefined) p[k] = only(p[k], ok)
  for (const m of Object.values(p.mastery || {})) { fix(m, 'at', isDate); fix(m, 'clean', isNum, 0); fix(m, 'hard', isNum, 0); fix(m, 'got', Array.isArray) }
  return p
}

// Repairs a state in place. Whatever is not a profile at all is left out.
export function repair(s) {
  s.profiles = (Array.isArray(s.profiles) ? s.profiles : []).filter(isObj).map(repairProfile)
  if (s.lang != null && !['en', 'hi'].includes(s.lang)) s.lang = null
  s.settings = { voice: true, sound: true, bigText: false, ...(isObj(s.settings) ? s.settings : {}) }
  for (const k of ['updatedAt', 'viewAt', 'erasedAt']) fix(s, k, isNum)
  if (s.gone !== undefined) s.gone = only(s.gone, isNum)
  if (s.premium != null && !isObj(s.premium)) s.premium = null
  return s
}
// The rungs a ladder has may change between versions; called once the ladders are up to date.
export function repairTiers(p) {
  for (const [tr, t] of Object.entries(TREES)) p.tiers[tr] = Math.min(t.steps.length - 1, Math.max(0, Math.round(p.tiers[tr]) || 0))
}

// Whether a file someone chose is a backup of this app: at least one person with a name or a workout.
export const isBackup = (file) => isObj(file) && Array.isArray(file.profiles) && file.profiles.some((p) => isObj(p) && Array.isArray(p.history) && p.id != null
  && ((typeof p.name === 'string' && p.name.trim()) || p.history.some((h) => isObj(h) && (isDate(h.date) || dateOf(h.id)))))
