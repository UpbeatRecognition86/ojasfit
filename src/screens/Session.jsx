import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Pause, Play, SkipForward, SkipBack, X, Check, Timer, Volume2, VolumeX, Bell, Repeat, SlidersHorizontal, Maximize2, Minus, Plus } from 'lucide-react'
import { useStore, activeProfile, dayStr } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { keepPhotos } from '../lib/offline.js'
import { EX } from '../data/exercises.js'
import { buildSession, tallySets, applyHolds } from '../lib/plan.js'
import { DRILLS, SPLITS, splitRounds, pbKey } from '../data/journeys.js'
import { beep, sayClips, stopSpeaking, canSpeak, keepAwake, buzz, hasVideo, demoCount } from '../lib/media.js'
import { ENOUGH, markOf, outcome, removeTime } from '../lib/result.js'
import { saveLive, clearLive, lastDay } from '../lib/live.js'
import { useBackLayer } from '../lib/back.js'
import { APP } from '../config.js'
import Figure from '../components/Figure.jsx'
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

// The demonstration: a looping video when one exists for the move, otherwise photos or the drawn figure.
export function Demo({ ex, size, animate = true, thumb = false }) {
  if (hasVideo(ex.id)) return <video src={`./video/${ex.id}.mp4`} autoPlay loop muted playsInline />
  if (demoCount(ex.id)) return <Photos key={ex.id} ex={ex} frames={demoCount(ex.id)} animate={animate} thumb={thumb} />
  return <Figure pose={ex.pose} animate={animate} size={size} />
}

// How long each photo stays: half a rep, so slow moves are held, and never so short that it flickers.
const holdOf = (ex) => (ex.type === 'reps' ? Math.min(2500, Math.max(900, ex.spr * 500)) : ex.area === 'mobility' ? 2400 : 900)

// Steps through the photos (start, end, and the other side for alternating moves) with quick cuts,
// because a slow fade makes the body see-through. A still picture shows the end position, which says
// the most about the move.
function Photos({ ex, frames, animate, thumb }) {
  const { id } = ex
  const [i, setI] = useState(animate || frames < 2 ? 0 : 1)
  useEffect(() => {
    if (!animate || frames < 2) return
    const t = setInterval(() => setI((x) => (x + 1) % frames), holdOf(ex))
    return () => clearInterval(t)
  }, [animate, frames, ex])
  // Thumbnails are a square crop of the end position, framed on the person.
  if (thumb) return <div className="photos thumb"><img src={`./demo/${id}-t.webp`} alt="" draggable="false" /></div>
  return (
    <div className="photos">
      {Array.from({ length: frames }, (_, n) => (
        <img key={n} src={`./demo/${id}-${n}.webp`} alt="" draggable="false" className={n === i ? 'on' : ''} />
      ))}
    </div>
  )
}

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
const secMin = (steps) => Math.max(1, Math.round(steps.reduce((a, s) => a + (s.type === 'reps' ? s.amount * EX[s.ex].spr : s.amount) + s.rest, 0) / 60))
export function sessionSummary(session, t, L) {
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
  const { t, L } = useT()
  const last = useRef(null) // stays when the profile is removed on another phone during the workout
  const profile = (last.current = activeProfile(state) || last.current)
  const adapt = todayAdapt(profile)
  const [open, setOpen] = useState(null)
  const [adapting, setAdapting] = useState(false)
  const [split, setSplit] = useState(split0 || 'summit')
  const session = useMemo(() => buildSession(tpl, index, profile, adapt, { split }), [tpl, index, profile, adapt, split])
  // This workout's photos go onto the phone now, in case the connection drops during it.
  useEffect(() => { keepPhotos(session.steps.map((x) => x.ex)) }, [session])
  const [live, setLive] = useState(resume)
  const [removing, setRemoving] = useState(false)
  useEffect(() => { if (live) onPlay() }, [live]) // eslint-disable-line react-hooks/exhaustive-deps

  if (live) return <Player live={live} onExit={onLeave} onFinish={onFinish} />
  // The workout belongs to the day it starts on, and stays as it is now until it ends.
  const start = () => { beep(660, 80); setLive({ v: 1, profileId: profile.id, name: profile.name, date: dayStr(), route: { ...route, split }, session }) }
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

const AWAY = 10 * 60 // seconds a Peak clock keeps running while the app is closed; longer than this, no time is recorded

// A countdown ring that empties as the time runs out.
function Ring({ left, total, children }) {
  const R = 54, C = 2 * Math.PI * R
  return (
    <div className="ring" role="timer">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={R} className="ring-bg" />
        <circle cx="60" cy="60" r={R} className="ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(1, Math.max(0, left / Math.max(1, total))))} />
      </svg>
      <b>{Math.max(0, left)}</b>
      {children}
    </div>
  )
}

// Said once per phone and language: there is no voice, so beeps are used.
const toldKey = (lang) => `${APP.storageKey}_novoice_${lang}`
function useVoiceCheck(lang, on) {
  const [able, setAble] = useState(true)
  const [tell, setTell] = useState(false)
  useEffect(() => {
    let alive = true
    Promise.resolve(canSpeak(lang)).then((ok) => {
      if (!alive) return
      setAble(ok)
      if (ok || !on) return
      try { if (localStorage.getItem(toldKey(lang))) return; localStorage.setItem(toldKey(lang), '1') } catch { /* storage blocked: say it anyway */ }
      setTell(true)
    })
    return () => { alive = false }
  }, [lang, on])
  useEffect(() => { if (!tell) return; const id = setTimeout(() => setTell(false), 9000); return () => clearTimeout(id) }, [tell])
  return [able, tell]
}

// The guided player. `live` is the workout being done: the session as it was built at the start, the
// day it started, and (when carrying on) `pos`, the place to continue from. Nothing here is rebuilt
// from the profile, so changing a setting cannot change a running workout. Only a move or body part
// that goes on hold meanwhile (it hurt, says another phone) is replaced, from the next step on.
function Player({ live, onExit, onFinish }) {
  const { state, update } = useStore()
  const { t, L, lang } = useT()
  const { voice, sound } = state.settings
  const ses = useRef(live.session)
  let session = ses.current
  let { steps } = session
  const from = live.pos || {}
  const amrap = session.format === 'amrap'
  const [i, setI] = useState(from.i || 0)
  const [phase, setPhase] = useState('ready') // ready | work | rest
  const [left, setLeft] = useState(5)
  const [total, setTotal] = useState(5)
  const [capLeft, setCapLeft] = useState(from.cap != null ? Math.ceil(from.cap / 1000) : session.cap)
  const [pass, setPass] = useState(from.pass || 0) // times round an AMRAP loop
  const [rounds, setRounds] = useState(from.rounds || 0) // of those, the ones with nothing skipped
  const [emomDone, setEmomDone] = useState(false)
  const [paused, setPaused] = useState(false)
  const [asking, setAsking] = useState(false)
  const [flash, setFlash] = useState('')
  const [cueing, setCueing] = useState(true) // the cue shows for the first seconds of a move, then what is next
  const [able, tellVoice] = useVoiceCheck(lang, voice)
  // Clocks in milliseconds, measured by the time of day so a phone that sleeps loses nothing.
  const T = useRef(null)
  if (!T.current) T.current = { left: 5000, cap: from.cap ?? session.cap * 1000, all: from.all || 0, core: from.core || 0, last: Date.now() }
  // Every set done, keyed by where it came in the workout so going back never counts one twice.
  const sets = useRef(null)
  if (!sets.current) sets.current = new Map(from.sets || [])
  const marks = useRef(null) // which steps were done (true) or skipped (false)
  if (!marks.current) marks.current = { ...from.marks }
  const [did, setDid] = useState(null) // reps of the set just finished, corrected on the rest screen
  const over = useRef(false)
  const [held, setHeld] = useState(live.held?.length ? live.held : null) // what was just replaced, said once
  const who = state.profiles.find((p) => p.id === live.profileId)
  const next = (n) => steps.findIndex((s, k) => k > n && !s.off)
  // Brings the steps from `first` on in line with what is on hold now.
  const refit = (first, busy) => {
    if (!who) return
    const r = applyHolds(ses.current, first, who, undefined, busy)
    if (r.session === ses.current) return
    ses.current = session = r.session
    steps = session.steps
    setHeld(r.changes)
  }
  const step = steps[i]
  const ex = EX[step.ex]
  const timed = phase !== 'work' || step.type !== 'reps'
  const upcoming = phase === 'ready' ? step : steps[next(i)] || (step.loop ? steps.find((s) => s.loop) : null)
  const now = useRef(null)
  now.current = { i, phase, pass, rounds, timed, run: !paused && !asking, loop: !!step.loop && phase === 'work', core: !!step.timed && phase === 'work' }

  // ---------- place in the workout, kept on the phone ----------
  const save = () => {
    if (over.current) return
    const c = now.current
    const at = c.phase === 'rest' && next(c.i) > 0 ? next(c.i) : c.i
    const peak = steps.some((s, n) => s.timed && n < at) && steps[at]?.timed
    saveLive({ ...live, session, pos: { i: at, pass: c.pass, rounds: c.rounds, cap: T.current.cap, all: T.current.all, core: T.current.core, sets: [...sets.current], marks: marks.current, inPeak: !!peak || c.core, away: from.away } })
  }
  const saver = useRef(save)
  saver.current = save
  useEffect(() => { saver.current() }, [i, phase, pass, did])
  useEffect(() => {
    const id = setInterval(() => saver.current(), 5000)
    const hide = () => saver.current()
    window.addEventListener('pagehide', hide)
    return () => { clearInterval(id); window.removeEventListener('pagehide', hide) }
  }, [])

  const say = (ids, text, tone) => { if (voice) sayClips(ids, lang, text, tone) }
  const GO = [880, 260], REST = [520, 260]
  const announce = (n) => {
    const s = steps[n]
    const amt = s.type === 'emom' ? (s.reps ? `${s.reps} ${t('times')}` : `${s.hold} ${t('sec')}`) : s.type === 'reps' ? `${s.amount} ${t('times')}` : `${s.amount} ${t('sec')}`
    const newRound = s.section === 'core' && s.type !== 'emom' && s.round > 1 && steps[n - 1]?.round !== s.round
    const lead = newRound ? [s.round === s.rounds ? 'round_final' : s.round % 2 ? 'round_b' : 'round_a'] : []
    const tail = next(n) < 0 && steps.length > 1 ? ['last_one'] : []
    say([...lead, 'ex_' + s.ex, ...tail], `${L(EX[s.ex].name)}. ${amt}.`, GO)
  }
  const count = (n) => { T.current.left = n * 1000; T.current.last = Date.now(); setLeft(n); setTotal(n) }
  const startWork = (n) => {
    setI(n); setPhase('work'); setEmomDone(false); setFlash(''); setPaused(false)
    count(steps[n].type === 'reps' ? 0 : steps[n].amount)
    if (sound) buzz(60)
    announce(n)
  }
  const finish = () => {
    if (over.current) return
    over.current = true
    clearLive(live.profileId)
    const res = outcome(session, marks.current)
    stopSpeaking()
    if (res.share >= ENOUGH) say(['done'], t('sayDone'), [660, 420])
    const { reps, done } = tallySets(sets.current.values())
    onFinish({ live: { ...live, session }, seconds: Math.round(T.current.all / 1000), coreSeconds: Math.round(T.current.core / 1000), rounds, reps, done, ...res, away: !!from.away })
  }
  // A finished set counts as done as prescribed; the rest screen lets the athlete correct the number.
  const setKey = markOf(step, i, pass)
  const logSet = (n) => {
    if (step.type === 'emom' && !step.reps) return
    sets.current.set(setKey, { ex: step.ex, n: n ?? (step.type === 'emom' ? step.reps : step.amount), main: !['warm', 'cool'].includes(step.section), time: step.type === 'time', emom: step.type === 'emom' })
  }
  const correct = (d) => {
    const n = Math.min(step.amount + 40, Math.max(0, did + d))
    setDid(n); logSet(n)
    if (left < 6) count(6) // time to finish correcting
  }
  // completed=false when the athlete skipped the move
  const advance = (completed = true) => {
    if (phase === 'ready') return startWork(i)
    if (phase === 'rest') return next(i) < 0 ? finish() : startWork(next(i))
    const ok = completed || (step.type === 'emom' && emomDone)
    marks.current[setKey] = ok
    if (ok) logSet(); else sets.current.delete(setKey)
    setDid(ok && step.type === 'reps' ? step.amount : null)
    setPaused(false)
    refit(step.loop ? i : i + 1)
    const then = next(i)
    const again = steps.findIndex((s) => s.loop && !s.off)
    if (step.loop && !steps[then]?.loop && capLeft > 0 && again >= 0) {
      if (steps.every((s, n) => !s.loop || s.off || marks.current[markOf(s, n, pass)])) setRounds((x) => x + 1)
      setPass((x) => x + 1)
      return startWork(again)
    }
    if (then < 0) return finish()
    if (step.rest > 0) {
      setPhase('rest'); count(step.rest); setFlash('')
      if (sound) buzz(30)
      say(['rest_next', 'ex_' + steps[then].ex], `${t('rest')}. ${t('next')}: ${L(EX[steps[then].ex].name)}`, REST)
      return
    }
    startWork(then)
  }
  const prev = () => {
    refit(Math.max(0, i - 1))
    const n = steps.findLastIndex((s, k) => k < i && !s.off)
    if (n >= 0) startWork(n)
  }
  const emomTap = () => { if (!emomDone) { setEmomDone(true); if (sound) buzz(40) } }

  useBackLayer(() => setAsking(true), true)
  useEffect(() => {
    // The phone drops the wake lock whenever the app is hidden, so ask again on return.
    let lock, gone = false
    const hold = async () => { const l = await keepAwake(); if (gone) l?.release?.(); else lock = l }
    const seen = () => { if (document.visibilityState === 'visible') hold(); else saver.current() }
    hold()
    document.addEventListener('visibilitychange', seen)
    say(['get_ready', 'ex_' + step.ex], `${t('getReady')}. ${L(ex.name)}`, REST)
    return () => { gone = true; lock?.release?.(); document.removeEventListener('visibilitychange', seen); if (!over.current) stopSpeaking() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const tick = () => {
      const c = now.current, k = T.current
      const at = Date.now()
      const dt = Math.max(0, at - k.last)
      k.last = at
      if (!c.run || over.current) return
      if (c.phase !== 'ready') {
        // Time asleep counts in full against a Peak or an AMRAP; elsewhere a forgotten phone does not
        // turn a rest or a set into an hour of training.
        k.all += c.core || c.loop ? dt : Math.min(dt, c.timed ? Math.max(0, k.left) : AWAY * 1000)
        if (c.core) k.core += dt
        if (c.loop) { k.cap -= dt; setCapLeft(Math.ceil(k.cap / 1000)) }
      }
      if (c.timed) { k.left -= dt; setLeft(Math.ceil(k.left / 1000)) }
    }
    const id = setInterval(tick, 200)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  }, [])

  useEffect(() => {
    if (phase === 'ready') refit(i); else refit(i + 1, phase === 'work' ? i : -1)
    if (phase === 'ready' && steps[i].off && next(i) > 0) setI(next(i))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who])
  useEffect(() => { if (!held) return; const id = setTimeout(() => setHeld(null), 10000); return () => clearTimeout(id) }, [held])

  useEffect(() => {
    if (!timed) return
    if (left <= 0) return advance(true)
    if (left <= 3) { if (sound) beep(left === 1 ? 1100 : 800, 110) }
    else if (phase === 'work' && step.type === 'time' && total >= 20 && left === Math.floor(total / 2)) {
      const msg = ex.sides ? t('switchSides') : total >= 40 ? t('halfway') : ''
      if (msg) { setFlash(msg); if (sound) { beep(600, 90); buzz(40) } say([ex.sides ? 'switch_sides' : 'halfway'], msg); setTimeout(() => setFlash(''), 3500) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left])

  // AMRAP: when the clock runs out, leave the loop for what comes next.
  useEffect(() => {
    if (!amrap || capLeft > 0 || !step.loop || phase === 'ready') return
    if (sound) { beep(1100, 300); buzz([120, 60, 120]) }
    const nxt = steps.findIndex((s, n) => n > i && !s.loop && !s.off)
    if (nxt < 0) finish()
    else startWork(nxt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capLeft])

  useEffect(() => {
    if (phase !== 'work') return
    setCueing(true)
    const id = setTimeout(() => setCueing(false), 7000)
    return () => clearTimeout(id)
  }, [i, pass, phase])

  // ---------- what is on screen ----------
  const shown = phase === 'rest' && upcoming ? upcoming : step
  const label = shown.type === 'emom' ? t('minuteN', { n: shown.round, t: shown.rounds })
    : shown.section === 'skill' ? `${t('skill')} · ${t('setN', { n: shown.round, t: shown.rounds })}`
    : shown.section === 'drill' ? `${L(DRILLS[session.drill.id].name)} · ${shown.rounds > 1 ? t('roundOf', { n: shown.round, t: shown.rounds }) : t('drill')}`
    : shown.section === 'core' && shown.block > 1 ? `${t('accessory')} · ${t('setN', { n: shown.round, t: shown.rounds })}`
    : shown.loop ? t('roundsSoFar', { n: rounds })
    : shown.section === 'core' && shown.rounds > 1 ? t('roundOf', { n: shown.round, t: shown.rounds })
    : t(shown.section)
  const progress = step.loop ? 1 - capLeft / session.cap : (i + (phase === 'ready' ? 0 : 1)) / steps.length
  const isLast = next(i) < 0
  const clockNow = session.forTime && step.timed && phase === 'work' ? clock(T.current.core / 1000) : step.loop && phase !== 'ready' ? clock(capLeft) : ''
  const secs = (n) => (n > 99 ? clock(n) : Math.max(0, n))
  const waiting = step.type === 'emom' && emomDone
  const big = step.type === 'reps' ? step.amount : waiting ? secs(left) : step.type === 'emom' ? step.reps || step.hold : secs(left)
  const unit = step.type === 'reps' || (step.type === 'emom' && step.reps && !waiting) ? t('times') : t('sec')
  const nameOf = (x) => L(EX[x.ex].name)
  const small = flash ? <strong className="pl-flash" role="status">{flash}</strong>
    : paused ? <strong>{t('paused')}</strong>
    : waiting ? t('emomRest')
    : cueing ? L(ex.cue)
    : step.type === 'emom' ? (step.reps ? t('emomDo', { n: step.reps }) : t('emomHold', { n: step.hold }))
    : isLast ? <strong>{t('lastOne')}</strong>
    : upcoming ? <>{t('next')}: <strong>{nameOf(upcoming)}</strong></> : null

  const voiceLabel = !voice ? t('voiceOff') : able ? t('voiceOn') : t('voiceBeeps')
  const hud = (
    <>
      <div className="pl-total" aria-hidden="true"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      <div className="pl-hud">
        <button className="pl-icon" onClick={() => setAsking(true)} aria-label={t('close')}><X size={24} /></button>
        <b className="grow">{phase === 'ready' ? t('getReady') : phase === 'rest' ? t('rest') : label}</b>
        {clockNow && <span className="pl-clock"><Timer size={18} /> {clockNow}</span>}
        <button className={`pl-icon ${voice ? '' : 'off'}`} onClick={() => { if (voice) stopSpeaking(); update((s) => { s.settings.voice = !voice }) }} aria-label={voiceLabel} aria-pressed={voice}>
          {!voice ? <VolumeX size={24} /> : able ? <Volume2 size={24} /> : <Bell size={24} />}
        </button>
        {held ? <p className="pl-tell" role="status">{held.length > 1 ? t('heldMany', { n: held.length }) : held[0].to ? t('heldSwap', { x: nameOf(held[0]), y: L(EX[held[0].to].name) }) : t('heldOff', { x: nameOf(held[0]) })}</p>
          : tellVoice && phase === 'ready' && <p className="pl-tell" role="status">{t('noVoice')}</p>}
      </div>
    </>
  )

  return (
    <div className={`player ${phase} ${session.steps.length > 1 ? '' : 'solo'}`}>
      {phase === 'work' ? (
        <div className="pl" key="work">
          {hud}
          <div className="pl-photo"><Demo ex={ex} size={230} animate={!paused && !asking && !waiting} /></div>
          <div className={`pl-bar ${step.type === 'reps' ? 'none' : ''}`} aria-hidden="true"><i style={{ width: `${(Math.max(0, left) / Math.max(1, total)) * 100}%` }} /></div>
          <div className={`pl-stage ${waiting ? 'waiting' : ''} ${paused ? 'paused' : ''}`}>
            <b className="pl-num repnum">{big}</b>
            <span className="pl-unit">{unit}{step.type === 'emom' && !waiting && <em> · {clock(left)}</em>}</span>
            <h1 className="pl-name">{L(ex.name)}</h1>
            <p className="pl-cue">{small}</p>
          </div>
          <div className="dock">
            <button className="btn-circle" onClick={prev} disabled={i === 0} aria-label={t('back')}><SkipBack size={24} /></button>
            {step.type === 'reps' ? (
              <button className="btn-circle go" onClick={() => advance(true)}><Check size={30} strokeWidth={3} /> {t('done')}</button>
            ) : step.type === 'emom' ? (
              <button className="btn-circle go" onClick={emomTap} disabled={emomDone}><Check size={30} strokeWidth={3} /> {t('done')}</button>
            ) : (
              <button className="btn-circle go" onClick={() => setPaused(!paused)}>{paused ? <Play size={26} fill="currentColor" /> : <Pause size={26} fill="currentColor" />} {paused ? t('resume') : t('pause')}</button>
            )}
            <button className="btn-circle" onClick={() => advance(false)} aria-label={t('skip')}><SkipForward size={24} /></button>
          </div>
        </div>
      ) : (
        <div className="pl" key="rest">
          <div className="rs-field">
            {hud}
            <div className="rs-top">
              <Ring left={left} total={total} />
              {phase === 'rest' && did != null && (
                <div className="did" role="group" aria-label={t('didTitle', { x: L(ex.name) })}>
                  <span>{t('didTitle', { x: L(ex.name) })}</span>
                  <div className="row">
                    <button className="rs-round" onClick={() => correct(-1)} aria-label={t('didLess')}><Minus size={24} /></button>
                    <b aria-live="polite">{t('didN', { n: did })}</b>
                    <button className="rs-round" onClick={() => correct(1)} aria-label={t('didMore')}><Plus size={24} /></button>
                  </div>
                </div>
              )}
            </div>
          </div>
          {upcoming && (
            <div className="rs-next">
              <div className="pl-photo"><Demo ex={EX[upcoming.ex]} size={200} /></div>
              <div className="rs-info">
                <span>{phase === 'rest' ? `${t('next')} · ${label}` : label}</span>
                <h2 className="pl-name">{nameOf(upcoming)}</h2>
                <b className="rs-amount"><Amount step={upcoming} /></b>
              </div>
            </div>
          )}
          <div className="rs-dock">
            {phase === 'rest' ? (
              <>
                <button onClick={() => { T.current.left += 15000; setLeft((l) => l + 15); setTotal((x) => x + 15) }}>{t('more15')}</button>
                <button onClick={() => setPaused(!paused)}>{paused ? t('resume') : t('pause')}</button>
                <button className="main" onClick={() => advance()}>{t('skipRest')}</button>
              </>
            ) : <button className="main" onClick={() => advance()}><Play size={22} fill="currentColor" /> {t('startNow')}</button>}
          </div>
        </div>
      )}

      {asking && (
        <Sheet onClose={() => setAsking(false)}>
          <h2>{t('leaveTitle')}</h2>
          <p className="muted">{t(lastDay(Date.now()) > dayStr() ? 'leaveSubLate' : 'leaveSub')}{step.timed ? ` ${t('leavePeak')}` : ''}</p>
          <button className="btn lg" onClick={() => setAsking(false)}>{t('keepGoing')}</button>
          <button className="btn ghost" onClick={() => { saver.current(); stopSpeaking(); onExit() }}>{t('leaveIt')}</button>
        </Sheet>
      )}
    </div>
  )
}
