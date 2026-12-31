import { JMAP, PMAP, recommend, defaultLength } from '../data/journeys.js'
import { START_TIERS, TREES, TREE_OF } from '../data/exercises.js'
import { loadHolds } from './holds.js'
import { repair, repairTiers } from './repair.js'

const OLD_LIMITS = { knee: 'knees', shoulder: 'shoulders', back: 'back', knees: 'knees', shoulders: 'shoulders', wrists: 'wrists' }

// How much the coach says (since January 2027) was a switch before: `voice`. Both are kept in step, so a
// phone still on an earlier version understands the setting, and a change made there arrives here.
function coaching(x) {
  if (!['full', 'essential', 'off'].includes(x.coach)) x.coach = x.voice === false ? 'off' : 'full'
  if (x.voice === false) x.coach = 'off'
  else if (x.coach === 'off') x.coach = 'full'
  x.voice = x.coach !== 'off'
  if (!['guided', 'own'].includes(x.pace)) x.pace = 'guided'
}

// Bring data saved by earlier versions up to the current shape. Runs on every load and every
// restore, so running it twice must change nothing.
export function migrate(s) {
  repair(s)
  coaching(s.settings)
  for (const p of s.profiles) {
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
    p.tiers = { ...START_TIERS[p.level || 'beginner'], ...(p.tiers || {}) }
    p.mastery = p.mastery || {}
    p.best = p.best || {}
    p.swaps = p.swaps || {}
    p.avoids = p.avoids || {}
    p.moved = p.moved || {}
    // Ladders v3 (a load per rung, rest of 60 to 90 seconds): rungs, clean workouts and bests stay.
    if ((p.ladders || 1) < 3) {
      // Start each current rung from the best set on record, never above its goal.
      p.loads = {}
      for (const [tr, t] of Object.entries(TREES)) {
        const ex = t.steps[p.tiers[tr]]
        if (p.best[ex]) p.loads[ex] = Math.round(Math.min(1, Math.max(0.65, p.best[ex] / t.goals[p.tiers[tr]])) * 100) / 100
      }
      // Until now a ladder move was only ever swapped because it hurt, so those ladders wait too.
      p.frozen = {}
      for (const [ex, until] of Object.entries(p.swaps)) { const tr = TREE_OF[ex]; if (tr && !(p.frozen[tr] > until)) p.frozen[tr] = until }
      p.rest = { 30: 60, 45: 75, 60: 90 }[p.rest] || 75
    }
    repairTiers(p)
    p.ladders = 3
    p.loads = p.loads || {}
    p.frozen = p.frozen || {}
    p.tempo = p.tempo || {} // this person's pace for each move, as a factor (see pace.js)
    loadHolds(p) // when each hold was set and lifted, so that copies from two phones can be combined
    p.volume = p.volume || p.difficulty || 1
    p.rest = p.rest || 75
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
