import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Play, VolumeX, Repeat, SlidersHorizontal, Maximize2 } from 'lucide-react'
import { useStore, activeProfile, dayStr } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { keepPhotos } from '../lib/offline.js'
import { EX } from '../data/exercises.js'
import { buildSession } from '../lib/plan.js'
import { stepTimes } from '../lib/pace.js'
import { DRILLS, SPLITS, splitRounds, pbKey } from '../data/journeys.js'
import { unlock, prime, loadPack } from '../lib/sound.js'
import { removeTime } from '../lib/result.js'
import Demo from '../components/Demo.jsx'
import Sheet from '../components/Sheet.jsx'

export const clock = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
export const todayAdapt = (p) => (p.adapt && p.adapt.date === dayStr() ? p.adapt : {})
export const adaptCount = (a) => (a.quiet ? 1 : 0) + (a.tight ? 1 : 0) + (a.time ? 1 : 0) + (a.sore?.length ? 1 : 0)

export function Amount({ step }) {
  const { t } = useT()
  if (step.type === 'emom') return <>{step.reps ? `${step.reps} ${t('times')}` : `${step.hold} ${t('sec')}`}</>
  if (step.type === 'reps') return <>{step.amount} {t('times')}</>
  return step.amount >= 120 ? <>{Math.round(step.amount / 60)} {t('min')}</> : <>{step.amount} {t('sec')}</>
}

export { Demo }

export function ExerciseSheet({ ex, onClose }) {
  const { t, L } = useT()
  return (
    <Sheet onClose={onClose}>
        <div className="vid" style={{ height: 210, flex: 'none' }}><Demo ex={ex} size={190} /></div>
        <h2>{L(ex.name)}</h2>
        <span className="chip plain" style={{ alignSelf: 'flex-start' }}>{t('area_' + ex.area)}</span>
        <div><h3 className="eyebrow">{t('howTo')}</h3><p>{L(ex.cue)}</p></div>
        <button className="btn ghost" onClick={onClose}>{t('close')}</button>
    </Sheet>
  )
}

// The player comes apart from the rest of the app, which opens faster without it. It is fetched while
// Home is idle (see App.jsx), so that a connection lost by the time of Start does not matter.
export const getPlayer = () => Promise.all([import('./Player.jsx'), loadPack()]).then(([m]) => m)
const Player = lazy(() => getPlayer().catch(() => new Promise((r) => setTimeout(r, 1500)).then(getPlayer)))
// The coach's lines a session can need: everything but the names, cues and amounts of other sessions.
export function linesFor(session) {
  const need = new Set(session.steps.flatMap((s) => { const n = s.reps || s.hold || s.amount; return ['ex_' + s.ex, 'cue_' + s.ex, 'reps_' + n, 'secs_' + n] }))
  return (id) => !/^(ex|cue|reps|secs)_/.test(id) || need.has(id)
}

const PARTS = ['knees', 'back', 'shoulders', 'wrists']

// "Adapt session": today's real-world constraints. Saved for today only.
export function AdaptSheet({ canShorten = true, onClose }) {
  const { state, update } = useStore()
  const { t } = useT()
  const p = activeProfile(state)
  const [a, setA] = useState(() => ({ quiet: false, tight: false, time: 0, sore: [], ...todayAdapt(p) }))
  const set = (patch) => setA((x) => ({ ...x, ...patch }))
  const apply = () => { update((s) => { activeProfile(s).adapt = { ...a, date: dayStr() } }); onClose() }
  const Toggle = ({ k, icon, title, sub }) => (
    <button className={`opt ${a[k] ? 'on' : ''}`} onClick={() => set({ [k]: !a[k] })} role="switch" aria-checked={a[k]}>
      <span className="opt-icon">{icon}</span>
      <span className="grow"><b>{title}</b><span className="muted small">{sub}</span></span>
      <span className={`switch ${a[k] ? 'on' : ''}`} />
    </button>
  )
  return (
    <Sheet onClose={onClose}>
      <div><h2>{t('adaptTitle')}</h2><p className="muted small">{t('adaptSub')}</p></div>
      <Toggle k="quiet" icon={<VolumeX size={20} />} title={t('optQuiet')} sub={t('optQuietD')} />
      <Toggle k="tight" icon={<Maximize2 size={20} />} title={t('optTight')} sub={t('optTightD')} />
      {canShorten && (
        <div className="stack" style={{ gap: 6 }}>
          <h3 className="eyebrow">{t('optTime')}</h3>
          <div className="seg">{[0, 20, 15].map((m) => <button key={m} className={a.time === m ? 'on' : ''} onClick={() => set({ time: m })}>{t('time_' + m)}</button>)}</div>
        </div>
      )}
      <div className="stack" style={{ gap: 6 }}>
        <h3 className="eyebrow">{t('optSore')}</h3>
        <div className="pills">
          {PARTS.map((part) => (
            <button key={part} className={`pill ${a.sore.includes(part) ? 'on' : ''}`} onClick={() => set({ sore: a.sore.includes(part) ? a.sore.filter((x) => x !== part) : [...a.sore, part] })}>{t('part_' + part)}</button>
          ))}
        </div>
      </div>
      <button className="btn" onClick={apply}>{t('applyAdapt')}</button>
    </Sheet>
  )
}

// One-line description of the core block, e.g. "4 rounds: Burpees, Squats, Plank".
export function coreSummary(session, t, L) {
  const core = session.steps.filter((s) => s.section === 'core' && (s.block || 1) === 1)
  const names = [...new Set(core.map((s) => L(EX[s.ex].name)))].join(', ')
  if (session.format === 'amrap') return t('sum_amrap', { m: Math.round(session.cap / 60), x: names })
  if (session.format === 'emom') return t('sum_emom', { m: Math.round(session.cap / 60), x: names })
  if (session.format === 'fortime') return t('sum_fortime', { n: core[0]?.rounds || session.rounds, x: names })
  return t(session.format === 'strength' ? 'sum_strength' : 'sum_intervals', { n: session.rounds, x: names, r: session.rest })
}
// How big the main block is: "4 rounds", or "12 min" when a clock sets the length.
export const coreSize = (session, t) => {
  if (session.format === 'amrap' || session.format === 'emom') return `${t('fmt_' + session.format)} ${Math.round(session.cap / 60)} ${t('min')}`
  const n = session.steps.find((s) => s.section === 'core')?.rounds || 1
  return n === 1 ? t('round1') : t('roundsN', { n })
}
// A drill repeats its moves; show each move once, with its range of reps when it is a ladder.
function drillRows(steps) {
  const rows = new Map()
  for (const s of steps) {
    const r = rows.get(s.ex)
    if (!r) rows.set(s.ex, { ...s, lo: s.amount, hi: s.amount })
    else { r.lo = Math.min(r.lo, s.amount); r.hi = Math.max(r.hi, s.amount) }
  }
  return [...rows.values()].map((r) => (r.type === 'reps' && r.hi > r.lo ? { ...r, range: `${r.lo}–${r.hi}` } : r))
}
export function sessionSummary(session, t, L) {
  // The same clock as the length of the whole session.
  const times = stepTimes(session.steps, session.tempo)
  const secMin = (steps) => Math.max(1, Math.round(session.steps.reduce((a, s, i) => a + (steps.includes(s) ? times[i] : 0), 0) / 60))
  const by = (sec) => session.steps.filter((s) => s.section === sec)
  const out = []
  if (by('warm').length) out.push(t('sum_warm', { m: secMin(by('warm')) }))
  if (session.skill) out.push(t('sum_skill', { x: L(EX[session.skill.ex].name) }))
  if (session.drill) out.push(t('sum_drill', { x: `${L(DRILLS[session.drill.id].name)} ${session.drill.level}`, m: secMin(by('drill')) }))
  out.push(coreSummary(session, t, L))
  if (session.accessory) out.push(t('sum_acc', { m: secMin(session.steps.filter((s) => s.section === 'core' && s.block > 1)) }))
  if (by('cool').length) out.push(t('sum_cool', { m: secMin(by('cool')) }))
  return out
}

// Preview of a session, then the guided player.
export default function Session({ tpl, index, split: split0, route, resume = null, onPlay, onBack, onLeave, onFinish }) {
  const { state, update } = useStore()
  const { t, L, lang } = useT()
  const last = useRef(null) // stays when the profile is removed on another phone during the workout
  const profile = (last.current = activeProfile(state) || last.current)
  const adapt = todayAdapt(profile)
  const [open, setOpen] = useState(null)
  const [adapting, setAdapting] = useState(false)
  const [split, setSplit] = useState(split0 || 'summit')
  const session = useMemo(() => buildSession(tpl, index, profile, adapt, { split }), [tpl, index, profile, adapt, split])
  const [live, setLive] = useState(resume)
  const plays = live?.session || session
  // This workout's photos, clips and lines go onto the phone now, in case the connection drops during it.
  useEffect(() => { getPlayer().catch(() => {}); keepPhotos(plays.steps.map((x) => x.ex), true) }, [plays])
  useEffect(() => { if (state.settings.coach !== 'off' || state.settings.sound) prime(lang, linesFor(plays)) }, [plays, lang, state.settings.coach, state.settings.sound])
  const [removing, setRemoving] = useState(false)
  useEffect(() => { if (live) onPlay() }, [live]) // eslint-disable-line react-hooks/exhaustive-deps

  if (live) return <Suspense fallback={<div className="player ready" />}><Player live={live} onExit={onLeave} onFinish={onFinish} /></Suspense>
  // The workout belongs to the day it starts on, and stays as it is now until it ends.
  const start = () => { unlock(); setLive({ v: 1, profileId: profile.id, name: profile.name, date: dayStr(), route: { ...route, split }, session }) }
  const key = tpl.pool ? null : pbKey(tpl.id, split)
  const best = key && profile.pbs?.[key]

  const first = (list) => list.filter((s) => (s.type === 'emom' ? s.round <= 2 : (s.round || 1) === 1))
  const by = (sec, blk) => session.steps.filter((s) => s.section === sec && (blk == null || s.block === blk))
  const blocks = [...new Set(by('core').map((s) => s.block))].filter((b) => b > 1)
  const sections = [['warm', first(by('warm'))], ['skill', by('skill').slice(0, 1)], ['drill', by('drill')], ['core', first(by('core', 1))], ...blocks.map((b) => ['acc' + b, first(by('core', b))]), ['cool', first(by('cool'))]].filter(([, l]) => l.length)
  const roundsOf = (list) => list[0]?.rounds || 1
  const n = adaptCount(adapt)
  const coreLabel = ['strength', 'intervals', 'fortime'].includes(session.format) ? (roundsOf(by('core', 1)) === 1 ? t('round1') : t('roundsN', { n: roundsOf(by('core', 1)) })) : `${Math.round(session.cap / 60)} ${t('min')}`
  const drillDef = session.drill ? DRILLS[session.drill.id] : null
  return (
    <div className="screen plain">
      <div className="topbar">
        <button className="iconbtn" onClick={onBack} aria-label={t('back')}><ArrowLeft size={20} /></button>
        <div className="grow">
          {tpl.pool && <div className="muted small">{L(tpl.name)} · {t('weekDay', { w: session.week, d: session.day })}</div>}
          <h2>{L(session.title)}{session.peakId ? ` · ${t('split_' + session.split)}` : ''}</h2>
        </div>
        <span className={`chip ${session.benchmark ? 'gold' : ''}`}>{t('fmt_' + session.format)}</span>
      </div>
      <div className="statline">
        <div><b>{session.minutes}</b><span>{t('min')}</span></div>
        <div><b>~{session.kcal}</b><span>{t('kcal')}</span></div>
        <div><b>{new Set(session.steps.map((s) => s.ex)).size}</b><span>{t('movesWord')}</span></div>
      </div>
      {session.benchmark && <p className="note warn">{t('benchNote')}</p>}
      {session.light && <p className="note">{t('light_' + session.light)}</p>}
      {!tpl.pool && (
        <div className="stack" style={{ gap: 6 }}>
          <div className="seg">{SPLITS.map((sp) => <button key={sp} className={split === sp ? 'on' : ''} onClick={() => setSplit(sp)}>{t('split_' + sp)} · {splitRounds(tpl, sp)}</button>)}</div>
          <p className="muted small">{t('splitHelp')}</p>
          {best > 0 && (
            <div className="row between">
              <span>{t('yourBest')}: <b className="num-font">{clock(best)}</b></span>
              <button className="btn sm ghost plain-case" onClick={() => setRemoving(true)}>{t('removeTime')}</button>
            </div>
          )}
        </div>
      )}
      <ul className="summary">{sessionSummary(session, t, L).map((line) => <li key={line}>{line}</li>)}</ul>
      <button className="btn ghost plain-case" onClick={() => setAdapting(true)}>
        <SlidersHorizontal size={17} /> {n ? `${t('adapted')} (${n})` : `${t('adaptBtn')} (${t('adaptHint')})`}
      </button>
      {sections.map(([sec, steps]) => (
        <div className="card" key={sec}>
          <div className="row between">
            <h3 className="eyebrow">{sec === 'drill' ? `${t('drill')} · ${L(drillDef.name)} ${session.drill.level}` : sec.startsWith('acc') ? t('accessory') : t(sec)}</h3>
            {sec === 'core' && <span className="chip plain">{t('fmt_' + session.format)} · {coreLabel}</span>}
            {sec === 'skill' && <span className="chip blue">{roundsOf(by('skill'))} ×</span>}
            {sec.startsWith('acc') && <span className="chip plain">{t('roundsN', { n: roundsOf(steps) })}</span>}
            {sec === 'drill' && <span className="chip blue">{L(drillDef.means)}</span>}
          </div>
          {sec === 'drill' && <p className="muted small" style={{ marginTop: 4 }}>{L(drillDef.about)}</p>}
          <div className="list">
            {(sec === 'drill' ? drillRows(steps) : steps).map((s, k) => (
              <button className="li" key={k} onClick={() => setOpen(EX[s.ex])}>
                <div className="figbox" style={{ width: 54, height: 54, position: 'relative' }}><Demo ex={EX[s.ex]} size={54} animate={false} thumb /></div>
                <div className="grow">
                  <b>{L(EX[s.ex].name)}</b>
                  <div className="muted small">{s.range ? `${s.range} ${t('times')}` : <Amount step={s} />}{s.type === 'emom' ? ` / ${t('min')}` : ''}</div>
                  {s.swapped && <span className="chip plain" style={{ marginTop: 4, textTransform: 'none', letterSpacing: 0 }}><Repeat size={11} /> {t('swappedFor', { x: L(EX[s.swapped].name) })}</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      ))}
      <p className="muted small center">{t('stopNote')}</p>
      <div className="sticky-cta">
        <button className="btn lg" onClick={start}><Play size={20} fill="currentColor" /> {t('startWorkout')}</button>
      </div>
      {open && <ExerciseSheet ex={open} onClose={() => setOpen(null)} />}
      {adapting && <AdaptSheet canShorten={session.canShorten} onClose={() => setAdapting(false)} />}
      {removing && (
        <Sheet onClose={() => setRemoving(false)}>
          <h2>{t('removeTimeQ', { t: clock(best), w: `${L(tpl.name)} · ${t('split_' + split)}` })}</h2>
          <p className="muted">{t('removeTimeSub')}</p>
          <button className="btn" onClick={() => { update((s) => removeTime(activeProfile(s), key)); setRemoving(false) }}>{t('removeYes')}</button>
          <button className="btn ghost" onClick={() => setRemoving(false)}>{t('cancel')}</button>
        </Sheet>
      )}
    </div>
  )
}
