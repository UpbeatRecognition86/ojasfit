import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Repeat, X } from 'lucide-react'
import { useStore, activeProfile, dayStr } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { keepPhotos } from '../lib/offline.js'
import { EX } from '../data/exercises.js'
import { buildSession } from '../lib/plan.js'
import { DRILLS, SPLITS, splitRounds, pbKey } from '../data/journeys.js'
import { unlock, prime, loadPack } from '../lib/sound.js'
import { removeTime } from '../lib/result.js'
import { move } from '../lib/move.js'
import { demoCount } from '../lib/media.js'
import Demo from '../components/Demo.jsx'
import Sheet from '../components/Sheet.jsx'
import { AdaptSheet, todayAdapt, adaptCount } from './Adapt.jsx'

export const clock = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }

// "12 times", "40 sec"
export function amountOf(step, t) {
  if (step.type === 'reps' || step.reps) return `${step.reps || step.amount} ${t('times')}`
  const sec = step.hold || step.amount
  return sec >= 120 ? `${Math.round(sec / 60)} ${t('min')}` : `${sec} ${t('sec')}`
}

// The first thing in the player: what comes first, then the last five seconds alone on the screen. It is
// here so that it can be drawn while the player itself is still on its way.
export function Opening({ step, n = null, onClose }) {
  const { t, L } = useT()
  const name = L(EX[step.ex].name)
  return (
    <>
      <div className="pl-top"><button className="pl-icon" onClick={onClose} aria-label={t('close')}><X size={28} /></button></div>
      {n == null ? <div className="op-first"><span>{t('getReady')}</span><h1>{name}</h1><b>{amountOf(step, t)}</b></div> : (
        <>
          <b className="op-num" role="timer">{n}</b>
          <div className="op-low"><h1 className="pl-name">{name}</h1><p>{amountOf(step, t)}</p></div>
        </>
      )}
    </>
  )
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
export const getPlayer = () => Promise.all([import('./Player.jsx'), loadPack()]).then(([m]) => (got = m))
let got = null // once it is here the player comes up drawn, not as an empty field
const LatePlayer = lazy(() => getPlayer().catch(() => new Promise((r) => setTimeout(r, 1500)).then(getPlayer)))
// The coach's lines a session can need: everything but the names, cues and amounts of other sessions.
export function linesFor(session) {
  const need = new Set(session.steps.flatMap((s) => { const n = s.reps || s.hold || s.amount; return ['ex_' + s.ex, 'cue_' + s.ex, 'reps_' + n, 'secs_' + n] }))
  return (id) => !/^(ex|cue|reps|secs)_/.test(id) || need.has(id)
}

// Everything a session needs, onto the phone before it starts. Home calls it for today's session, which
// opens the player at once (nav.train in App.jsx), so that the first line is heard on time.
export function prepare(session, { lang, heard = true }) {
  getPlayer().catch(() => {})
  keepPhotos(session.steps.map((x) => x.ex), true)
  if (heard) prime(lang, linesFor(session))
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
// Preview of a session, then the guided player. With `start` the player opens at once.
export default function Session({ tpl, index, split: split0, route, resume = null, start: now = false, onPlay, onBack, onLeave, onFinish }) {
  const { state, update } = useStore()
  const { t, L, lang } = useT()
  const last = useRef(null) // stays when the profile is removed on another phone during the workout
  const profile = (last.current = activeProfile(state) || last.current)
  const adapt = todayAdapt(profile)
  const [open, setOpen] = useState(null)
  const [adapting, setAdapting] = useState(false)
  const [split, setSplit] = useState(split0 || 'summit')
  const session = useMemo(() => buildSession(tpl, index, profile, adapt, { split }), [tpl, index, profile, adapt, split])
  // The workout belongs to the day it starts on, and stays as it is now until it ends.
  const fresh = () => ({ v: 1, profileId: profile.id, name: profile.name, date: dayStr(), route: { ...route, split }, session })
  const [live, setLive] = useState(() => resume || (now ? fresh() : null))
  const plays = live?.session || session
  const Player = useMemo(() => got?.default || LatePlayer, [!live]) // eslint-disable-line react-hooks/exhaustive-deps
  // This workout's photos, clips and lines go onto the phone now, in case the connection drops during it.
  const heard = state.settings.coach !== 'off' || state.settings.sound
  useEffect(() => prepare(plays, { lang, heard }), [plays, lang, heard])
  const [removing, setRemoving] = useState(false)
  useEffect(() => { if (live) onPlay() }, [live]) // eslint-disable-line react-hooks/exhaustive-deps

  if (live) return <Suspense fallback={<div className="player ready"><div className="pl"><section className="pp ready"><Opening step={plays.steps[live.pos?.i || 0]} onClose={onLeave} /></section></div></div>}><Player live={live} onExit={onLeave} onFinish={onFinish} /></Suspense>
  const start = () => { unlock(); move('rise', () => setLive((x) => x || fresh())) }
  const key = tpl.pool ? null : pbKey(tpl.id, split)
  const best = key && profile.pbs?.[key]

  const once = (list) => list.filter((s) => (s.type === 'emom' ? s.round <= 2 : (s.round || 1) === 1))
  const by = (sec, blk) => session.steps.filter((s) => s.section === sec && (blk == null || (s.block || 1) === blk))
  const more = [...new Set(by('core').map((s) => s.block || 1))].filter((b) => b > 1)
  const main = once(by('core', 1))
  const n = adaptCount(adapt)
  const drill = session.drill && DRILLS[session.drill.id]
  const rounds = (list) => { const k = list[0]?.rounds || 1; return k === 1 ? t('round1') : t('roundsN', { n: k }) }
  const mins = Math.round(session.cap / 60)
  const size = session.format === 'amrap' ? t('mainAmrap', { m: mins }) : session.format === 'emom' ? t('mainEmom', { m: mins }) : rounds(main)
  const parts = [
    ['core', t('core'), size, main],
    ['warm', t('warm'), '', by('warm')],
    ['skill', t('skill'), rounds(by('skill')), by('skill').slice(0, 1)],
    ['drill', drill && `${L(drill.name)} ${session.drill.level}`, drill && L(drill.means), drillRows(by('drill')), drill && L(drill.about)],
    ...more.map((b) => ['acc' + b, t('accessory'), rounds(by('core', b)), once(by('core', b))]),
    ['cool', t('cool'), '', by('cool')],
  ].filter(([, , , list]) => list.length)
  const aim = session.light ? t('light_' + session.light) : session.benchmark ? t('benchNote') : t('aim_' + session.format, { n: main[0]?.rounds || 1, m: mins })
  return (
    <div className="screen plain docked pre">
      <div className="topbar"><button className="iconbtn" onClick={onBack} aria-label={t('back')}><ArrowLeft size={22} /></button></div>
      <header>
        {tpl.pool && <p className="muted">{L(tpl.name)} · {t('weekDay', { w: session.week, d: session.day })}</p>}
        <h1>{L(session.title)}</h1>
        <p>{aim}</p>
      </header>
      <div className="hscroll pre-row">
        {main.map((s, k) => (
          <button key={k} onClick={() => setOpen(EX[s.ex])}>
            <img src={`./demo/${s.ex}-${Math.max(0, Math.min(1, demoCount(s.ex) - 1))}.webp`} alt="" draggable="false" />
            <b>{L(EX[s.ex].name)}</b><span>{amountOf(s, t)}</span>
          </button>
        ))}
      </div>
      <div className="pre-facts">
        <p>{session.minutes} {t('min')}{!['amrap', 'emom'].includes(session.format) && ` · ${size}`}</p>
        <p>{t('noEquip')}</p>
        <button onClick={() => setAdapting(true)}>{n ? `${t('adapted')} (${n})` : t('preAdapt')}</button>
      </div>
      {!tpl.pool && (
        <div className="stack">
          <div className="seg">{SPLITS.map((sp) => <button key={sp} className={split === sp ? 'on' : ''} aria-pressed={split === sp} onClick={() => setSplit(sp)}>{t('split_' + sp)} · {splitRounds(tpl, sp)}</button>)}</div>
          <p className="muted small">{t('splitHelp')}</p>
          {best > 0 && (
            <div className="row between">
              <span>{t('yourBest')}: <b className="num-font">{clock(best)}</b></span>
              <button className="btn sm ghost" onClick={() => setRemoving(true)}>{t('removeTime')}</button>
            </div>
          )}
        </div>
      )}
      {parts.map(([sec, name, note, list, about]) => (
        <section className="pre-part" key={sec}>
          <h2>{name}{note && <span> · {note}</span>}</h2>
          {about && <p className="muted small">{about}</p>}
          {list.map((s, k) => (
            <button key={k} onClick={() => setOpen(EX[s.ex])}>
              <img src={`./demo/${s.ex}-t.webp`} alt="" draggable="false" />
              <span className="grow">
                <b>{s.range ? `${s.range} ${t('times')}` : amountOf(s, t)}</b> {L(EX[s.ex].name)}
                {s.swapped && <small><Repeat size={13} /> {t('swappedFor', { x: L(EX[s.swapped].name) })}</small>}
              </span>
            </button>
          ))}
        </section>
      ))}
      <p className="muted small">{t('preKcal', { n: session.kcal })} {t('stopNote')}</p>
      <div className="float-dock low"><button className="btn" onClick={start}>{t('start')}</button></div>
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
