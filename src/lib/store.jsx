import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { APP, PLANS, FREE_PROFILES, PAYMENTS } from '../config.js'
import { JMAP, PMAP, recommend, defaultLength } from '../data/journeys.js'
import { START_TIERS } from '../data/exercises.js'
import { merge, stamp, erase, restore, equal, pack } from './merge.js'

// While the app is free, everyone gets full access and no paywall is shown anywhere.
export const FREE_LAUNCH = PAYMENTS.mode === 'free'

const blank = () => ({ v: 2, lang: null, profiles: [], activeId: null, premium: null, settings: { voice: true, sound: true, bigText: false } })

function load() {
  try {
    const raw = localStorage.getItem(APP.storageKey)
    if (raw) return migrate({ ...blank(), ...JSON.parse(raw) })
  } catch { /* storage unavailable or corrupt: start fresh */ }
  return blank()
}

// Bring data saved by earlier versions up to the current shape.
const OLD_LIMITS = { knee: 'knees', shoulder: 'shoulders', back: 'back', knees: 'knees', shoulders: 'shoulders', wrists: 'wrists' }
export function migrate(s) {
  for (const p of s.profiles || []) {
    if ((p.limits || []).includes('impact')) p.quiet = true
    p.limits = [...new Set((p.limits || []).map((l) => OLD_LIMITS[l]).filter(Boolean))]
    if (!['lose', 'strong', 'active'].includes(p.goal)) p.goal = 'active'
    // Ladders v2 (six ladders, reordered legs and core): keep each person on the same move.
    if ((p.ladders || 1) < 2 && p.tiers) {
      const oldCore = ['crunch', 'leg_raise', 'plank', 'jackknife', 'hollow_hold', 'v_up']
      const newCore = ['crunch', 'plank', 'leg_raise', 'hollow_hold', 'jackknife', 'v_up']
      if (p.tiers.core != null) p.tiers.core = newCore.indexOf(oldCore[p.tiers.core] ?? 'crunch')
      p.mastery = {}
    }
    p.ladders = 2
    p.tiers = { ...START_TIERS[p.level || 'beginner'], ...(p.tiers || {}) }
    p.volume = p.volume || p.difficulty || 1
    p.rest = p.rest || 45
    p.streaks = p.streaks || {}
    p.pbs = Object.fromEntries(Object.entries(p.pbs || {}).map(([k, v]) => [PMAP[k] ? `${k}:summit` : k, v]))
    p.length = p.length || defaultLength(p.level)
    p.completed = p.completed || []
    p.progress = p.progress || {}
    if (!JMAP[p.journeyId]) p.journeyId = recommend(p)
  }
  s.v = 2
  return s
}

const Ctx = createContext(null)

const readRaw = () => { try { return localStorage.getItem(APP.storageKey) } catch { return null } }
function writeRaw(state) {
  const raw = JSON.stringify(state)
  try { localStorage.setItem(APP.storageKey, raw); return raw } catch { /* full: store old workouts short, as the cloud does */ }
  try { const short = pack(state, dayStr()); localStorage.setItem(APP.storageKey, short); return short } catch { return raw /* storage blocked */ }
}

// Another copy of the state (cloud, backup file, other tab), in the current shape.
export const revive = (s) => migrate({ ...blank(), ...structuredClone(s) })

// The language, the open profile and the order of the list stay as they are on this phone.
export function keepView(merged, mine) {
  const at = (p) => { const i = mine.profiles.findIndex((x) => x.id === p.id); return i < 0 ? mine.profiles.length : i }
  return {
    ...merged,
    lang: mine.lang || merged.lang,
    activeId: merged.profiles.some((p) => p.id === mine.activeId) ? mine.activeId : merged.activeId,
    viewAt: mine.viewAt ?? merged.viewAt,
    profiles: [...merged.profiles].sort((p, q) => at(p) - at(q)),
  }
}

// `merged` as the next state. Profiles without news stay the same objects (and `mine` itself does if
// there is no news at all), so nothing on screen, such as a running workout, is rebuilt for nothing.
function settle(merged, mine) {
  const self = merge(mine, mine)
  const next = keepView(merged, mine)
  if (equal(next, keepView(self, mine))) return mine
  return { ...next, profiles: next.profiles.map((p) => (equal(p, self.profiles.find((x) => x.id === p.id)) ? mine.profiles.find((x) => x.id === p.id) : p)) }
}

// Takes in what another tab saved. A different owner means it signed in or out: follow it.
// `lacking`: storage now misses something this tab has.
function fromTab(mine, raw) {
  let theirs
  try { theirs = revive(JSON.parse(raw)) } catch { return { next: mine, lacking: true } }
  if (theirs.owner !== mine.owner) return { next: theirs }
  const m = merge(mine, theirs)
  return { next: settle(m, mine), lacking: !equal(m, merge(theirs, theirs)) }
}

export function StoreProvider({ children }) {
  const seen = useRef(undefined) // what this tab last read from or wrote to storage
  if (seen.current === undefined) seen.current = readRaw()
  const [state, setState] = useState(load)
  const latest = useRef(state)
  latest.current = state
  useEffect(() => {
    const raw = readRaw()
    if (raw && raw !== seen.current) {
      seen.current = raw
      const { next } = fromTab(state, raw)
      if (next !== state) { setState(next); return } // saved on the next pass
    }
    seen.current = writeRaw(state)
  }, [state])
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== APP.storageKey || !e.newValue || e.newValue === seen.current) return
      seen.current = e.newValue
      const { next, lacking } = fromTab(latest.current, e.newValue)
      if (next !== latest.current) setState((mine) => fromTab(mine, e.newValue).next)
      else if (lacking) seen.current = writeRaw(latest.current)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const update = useCallback((fn) => setState((prev) => { const next = structuredClone(prev); fn(next); return stamp(prev, next, Date.now()) }), [])
  // Swaps the whole state: signing in and out only. Everything else merges.
  const replace = useCallback((s) => setState(revive(s)), [])
  const absorb = useCallback((s) => setState((mine) => {
    if (mine.owner !== s.owner) return mine // signed out in the meantime
    return settle(merge(mine, s), mine)
  }), [])
  const eraseAll = useCallback(() => setState((mine) => revive(erase(mine, Date.now()))), [])
  const restoreBackup = useCallback((file) => setState((mine) => restore(mine, revive(file), Date.now())), [])
  return <Ctx.Provider value={{ state, update, replace, absorb, eraseAll, restoreBackup }}>{children}</Ctx.Provider>
}

export const useStore = () => useContext(Ctx)

// ---------- dates ----------
export function dayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
export function addDays(str, n) {
  const [y, m, d] = str.split('-').map(Number)
  return dayStr(new Date(y, m - 1, d + n))
}
export function weekStart(str = dayStr()) {
  const [y, m, d] = str.split('-').map(Number)
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7 // Monday = 0
  return addDays(str, -dow)
}

// ---------- selectors ----------
export const activeProfile = (s) => s.profiles.find((p) => p.id === s.activeId) || s.profiles[0] || null

export function isPlus(s) {
  return FREE_LAUNCH || !!(s.premium && s.premium.until >= dayStr())
}
export function maxProfiles(s) {
  if (FREE_LAUNCH) return Math.max(...PLANS.map((p) => p.profiles))
  if (!isPlus(s)) return FREE_PROFILES
  return PLANS.find((p) => p.id === s.premium.plan)?.profiles || 3
}

export function stats(p) {
  const days = new Set(p.history.map((h) => h.date))
  const today = dayStr()
  let streak = 0
  let d = days.has(today) ? today : addDays(today, -1)
  while (days.has(d)) { streak++; d = addDays(d, -1) }
  let best = 0, run = 0, prev = null
  for (const day of [...days].sort()) {
    run = prev && addDays(prev, 1) === day ? run + 1 : 1
    best = Math.max(best, run)
    prev = day
  }
  const ws = weekStart()
  const weekDays = new Set(p.history.filter((h) => h.date >= ws).map((h) => h.date))
  return {
    workouts: p.history.length,
    minutes: p.history.reduce((a, h) => a + h.minutes, 0),
    kcal: p.history.reduce((a, h) => a + h.kcal, 0),
    streak, best, weekCount: weekDays.size, days,
  }
}

export const RANKS = [
  { at: 0, en: 'Rookie', hi: 'नया खिलाड़ी' },
  { at: 300, en: 'Contender', hi: 'जोशीला' },
  { at: 1000, en: 'Athlete', hi: 'दमदार' },
  { at: 2500, en: 'Pehlwan', hi: 'पहलवान' },
  { at: 6000, en: 'Ustaad', hi: 'उस्ताद' },
]
export function rank(points) {
  let i = 0
  while (i + 1 < RANKS.length && points >= RANKS[i + 1].at) i++
  return { ...RANKS[i], index: i, next: RANKS[i + 1] || null }
}

export function badges(p) {
  const st = stats(p)
  return [
    { id: 'first', icon: 'target', en: 'First workout', hi: 'पहली कसरत', got: st.workouts >= 1 },
    { id: 's3', icon: 'flame', en: '3-day streak', hi: '3 दिन लगातार', got: st.best >= 3 },
    { id: 's7', icon: 'medal', en: '7-day streak', hi: '7 दिन लगातार', got: st.best >= 7 },
    { id: 'w10', icon: 'dumbbell', en: '10 workouts', hi: '10 कसरतें', got: st.workouts >= 10 },
    { id: 'w25', icon: 'trophy', en: '25 workouts', hi: '25 कसरतें', got: st.workouts >= 25 },
    { id: 'm100', icon: 'timer', en: '100 minutes', hi: '100 मिनट', got: st.minutes >= 100 },
    { id: 'pb', icon: 'mountain', en: 'First peak climbed', hi: 'पहली चोटी फ़तह', got: Object.keys(p.pbs || {}).length >= 1 },
    { id: 'j1', icon: 'crown', en: 'Journey complete', hi: 'यात्रा पूरी', got: (p.completed || []).length >= 1 },
  ]
}

export function newProfile(data) {
  const p = {
    id: Math.random().toString(36).slice(2, 10),
    name: '', goal: 'active', level: 'beginner', limits: [], quiet: false, kg: null, cm: null, days: 3,
    journeyId: null, progress: {}, completed: [], history: [], weights: [], pbs: {}, points: 0,
    volume: 1, rest: 45, streaks: {}, mastery: {}, best: {}, ladders: 2, adapt: null,
    ...data,
  }
  p.tiers = { ...START_TIERS[p.level], ...(data.tiers || {}) }
  p.length = data.length || defaultLength(p.level)
  return p
}
