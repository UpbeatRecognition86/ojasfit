import { useEffect, useRef, useState } from 'react'
import { Pause, Play, SkipForward, SkipBack, X, Check, Timer, Volume2, Volume1, VolumeX, Bell, Minus, Plus, ListOrdered, Hand, CircleHelp, Smartphone, MoveHorizontal } from 'lucide-react'
import { useStore, dayStr } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { EX } from '../data/exercises.js'
import { DRILLS, pbKey } from '../data/journeys.js'
import script from '../data/coach-script.json'
import { tallySets, applyHolds } from '../lib/plan.js'
import { makeCoach } from '../lib/timeline.js'
import { stepAfter, DEAF, GOING, READY, WON, isFirst, isMoving, learnTempo, paceEnd, paceOf, pauseBetween, repsAt, restFrom, tapMeans, tempoOf, timeOfRep } from '../lib/pace.js'
import { LEVELS, say, cue, stopSpeaking, isSpeaking, canSpeak, lengthOf, loadPack, unlock, holdSound } from '../lib/sound.js'
import { keepAwake, buzz, clipSrc, demoCount } from '../lib/media.js'
import { alive, endedAlone, goesBy, nobody, whyAsk } from '../lib/presence.js'
import { ENOUGH, markOf, outcome } from '../lib/result.js'
import { saveLive, clearLive, lastDay } from '../lib/live.js'
import { useBackLayer } from '../lib/back.js'
import { APP } from '../config.js'
import Demo from '../components/Demo.jsx'
import Sheet from '../components/Sheet.jsx'
import { Opening, amountOf, clock } from './Session.jsx'

const AWAY = 10 * 60 // seconds a Peak clock keeps running while the app is closed; longer than this, no time is recorded
const isMain = (s) => s.section !== 'warm' && s.section !== 'cool'
const LINE = Object.fromEntries(script.map((l) => [l.id, l]))
// The words of a line, joined so that a phone's own voice reads them as one sentence.
const wordsOf = (ids, lang) => ids.map((id) => LINE[id][lang]).reduce((a, b, k) => `${a}${/[.!?।,]$/.test(a) || !ids[k - 1].startsWith('ex_') ? ' ' : ', '}${b}`)
// Lines worth reading as well: company and turning points. Names, cues and numbers are on screen already.
const CAPTION = /^(cheer|halfway|mid_reps|last_|safe|sec_warm|test_push|min_left|rest_mid|paused|resume|emom)/

const NEAR = 10 // seconds before the end of a rest when the next move comes on, so that people can take their place

// ---------- the picture of a move ----------
const last = (id) => Math.max(0, Math.min(1, demoCount(id) - 1))
function Picture({ ex, run, tempo, beat, other }) {
  return (
    <div className={`mv ${other ? 'other' : ''}`} aria-hidden="true">
      <Demo ex={ex} size={230} animate={run} tempo={tempo} beat={beat} pair />
    </div>
  )
}

// ---------- the pages ----------
// `p` is all a page needs to be drawn, so the page that leaves can stay as it was while it goes.
function WorkPage({ p, frozen, onButton }) {
  const Icon = { pause: Pause, play: Play, done: Check }[p.button]
  return (
    <>
      <div className="pp-photo"><Picture ex={p.ex} run={p.run && !frozen} tempo={p.tempo} beat={p.beat} other={p.other} /></div>
      <div className="pp-low">
        <div className="pp-count">
          <b className={`pl-num ${p.tone}`}>{p.big}</b>
          <span className="pl-unit">{p.over && <small>{p.over}</small>}{p.unit}</span>
          {Icon && <button className={`pp-btn ${p.button}`} onClick={onButton} aria-label={p.buttonName}><Icon size={p.button === 'done' ? 36 : 28} strokeWidth={p.button === 'done' ? 3.2 : 2} fill={p.button === 'done' ? 'none' : 'currentColor'} /></button>}
        </div>
        <h1 className={`pl-name ${p.name.length > 19 ? 'long' : ''}`}>{p.name}</h1>
      </div>
    </>
  )
}
function RestPage({ p, row, two, onClose, onMore, onStart, t }) {
  return (
    <>
      <div className="pl-top">
        <button className="pl-icon" onClick={onClose} aria-label={t('close')}><X size={28} /></button>
        <button className="rs-more" onClick={onMore}>{t('more15')}</button>
      </div>
      <div className="rs-mid">
        {p.gate && <h1>{p.title}</h1>}
        <b className={`rs-num ${String(p.n).length > 2 ? 'long' : ''}`} role="timer">{p.n}</b>
        {!p.gate && <h1>{p.title}</h1>}
        <p>{p.line}</p>
      </div>
      <div className={`rs-row ${two ? 'two' : ''}`}>{row}</div>
      {p.next && (
        <button className="rs-next" onClick={onStart} aria-label={`${t(p.gate ? 'startNow' : 'skipRest')}: ${p.next.name}`}>
          <img src={`./demo/${p.next.id}-${last(p.next.id)}.webp`} alt="" draggable="false" />
          <span className="grow"><small>{t('next')}</small><b>{p.next.name}</b><em>{p.next.amount}</em></span>
          <i><Play size={24} fill="currentColor" /></i>
        </button>
      )}
    </>
  )
}
// Before the very first workout: three things that make it go well.
function BriefPage({ t, onClose, onTest, onGo }) {
  return (
    <>
      <div className="pl-top"><button className="pl-icon" onClick={onClose} aria-label={t('close')}><X size={28} /></button></div>
      <div className="br">
        <h1>{t('briefTitle')}</h1>
        {[[Smartphone, 'brief1'], [MoveHorizontal, 'brief2'], [Volume2, 'brief3']].map(([Icon, k]) => <p key={k}><i><Icon size={28} /></i><span>{t(k)}</span></p>)}
        <button className="btn ghost" onClick={onTest}>{t('briefTest')}</button>
      </div>
      <button className="btn lg" onClick={onGo}>{t('start')}</button>
    </>
  )
}
// One piece for each step of the part of the workout under way; the one being done fills up. Before it
// starts (`soon`) it fills up too, in another colour, with the time left to take one's place.
function Pieces({ list, at, fill, ms, soon }) {
  return (
    <div className={`pl-pieces ${list.length > 16 ? 'many' : ''}`} aria-hidden="true">
      {list.map((n) => <i key={n} className={n < at ? 'done' : n === at ? (soon ? 'now soon' : 'now') : ''}><u key={soon} style={n === at ? { transform: `scaleX(${fill})`, transitionDuration: `${ms}ms` } : null} /></i>)}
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
    loadPack().then(() => canSpeak(lang)).then((ok) => {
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

// Shows something for a moment.
function useBrief(ms) {
  const [x, setX] = useState(null)
  useEffect(() => { if (!x) return; const id = setTimeout(() => setX(null), x.ms || ms); return () => clearTimeout(id) }, [x, ms])
  return [x, setX]
}

// The guided player. `live` is the workout being done: the session as it was built at the start, the
// day it started, and (when carrying on) `pos`, the place to continue from. Nothing here is rebuilt
// from the profile, so changing a setting cannot change a running workout. Only a move or body part
// that goes on hold meanwhile (it hurt, says another phone) is replaced, from the next step on.
// What is said and heard comes from src/lib/timeline.js; this keeps the time and draws the screen.
export default function Player({ live, onExit, onFinish }) {
  const { state, update } = useStore()
  const { t, L, lang } = useT()
  const { sound, coach: level = 'full' } = state.settings
  const guided = state.settings.pace !== 'own'
  const ses = useRef(live.session)
  let session = ses.current
  let { steps } = session
  const from = live.pos || {}
  const [i, setI] = useState(from.i || 0)
  const [phase, setPhase] = useState('ready') // ready | work | rest
  const [kind, setKind] = useState(null) // of a rest: rest | change (the next move slides in) | gate (before a clock starts)
  const [coreSec, setCoreSec] = useState(Math.floor((live.pos?.core || 0) / 1000))
  const [left, setLeft] = useState(READY)
  const [total, setTotal] = useState(READY)
  const [capLeft, setCapLeft] = useState(from.cap != null ? Math.ceil(from.cap / 1000) : session.cap)
  const [pass, setPass] = useState(from.pass || 0) // times round an AMRAP loop
  const [rounds, setRounds] = useState(from.rounds || 0) // of those, the ones with nothing skipped
  const [emomDone, setEmomDone] = useState(false)
  const [paused, setPaused] = useState(false)
  const [asking, setAsking] = useState(false)
  const [reps, setReps] = useState(0) // of the guided count
  const [moving, setMoving] = useState(false) // a counted rep is under way
  const [more, setMore] = useState(false) // "Still going": back in a set that had ended, which now waits for a tap
  const [undo, setUndo] = useState(null) // the set that just ended, while it can still be gone back to
  const [missed, setMissed] = useState(false) // the set was skipped, and can still be put right
  const [help, setHelp] = useState(false)
  const [brief, setBrief] = useState(() => !live.pos && !state.profiles.find((p) => p.id === live.profileId)?.history?.length)
  const [still, setStill] = useState(from.asked ? 'back' : null) // the question whether anyone is there: why it is asked
  const [note, setNote] = useBrief(4000) // what the coach announces: a new round, half way, the other side
  const [caption, setCaption] = useBrief(3000)
  const [able, tellVoice] = useVoiceCheck(lang, level !== 'off')
  // Clocks in milliseconds, measured by the time of day so a phone that sleeps loses nothing.
  // `at`: time in this part of the workout; the count goes by it, so it stands still while the phone sleeps.
  const T = useRef(null)
  if (!T.current) T.current = { left: READY * 1000, total: READY * 1000, at: 0, on: 0, cap: from.cap ?? session.cap * 1000, all: from.all || 0, core: from.core || 0, last: Date.now() }
  // Every set done, keyed by where it came in the workout so going back never counts one twice.
  const sets = useRef(null)
  if (!sets.current) sets.current = new Map(from.sets || [])
  const marks = useRef(null) // which steps were done (true) or skipped (false)
  if (!marks.current) marks.current = { ...from.marks }
  const [did, setDid] = useState(null) // reps of the set just finished, corrected on the rest screen
  const over = useRef(false)
  const born = useRef(0) // when the page on screen came on, by T.on
  const aim = useRef({ dir: 1, from: 0 }) // how the next page comes in: from the right (1) or the left (-1), and where a finger left it
  const there = useRef(null) // signs of life, and the steps that ended without one
  if (!there.current) there.current = { ...nobody(), unsure: from.asked ? from.unsure || [] : [], sure: from.sure ?? T.current.all }
  const sign = () => { if (!now.current.still) { alive(there.current); there.current.sure = T.current.all } }
  // This person's pace for each move, as it is learned during the workout; saved when it ends.
  const tempo = useRef(null)
  if (!tempo.current) tempo.current = { ...live.session.tempo, ...from.tempo }
  const learned = useRef(null) // the last set it was learned from, in case the number of reps is corrected
  const slow = useRef(!!from.slow) // was still going after the count in this workout
  const [held, setHeld] = useState(live.held?.length ? live.held : null) // what was just replaced, said once
  const who = state.profiles.find((p) => p.id === live.profileId)
  const next = (n) => stepAfter(steps, n)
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
  const upcoming = phase === 'ready' ? step : steps[stepAfter(steps, i, capLeft > 0)] || null
  const now = useRef({}) // the same as the state, but at once; `placed`: the move had time to get into position before it began
  const pace = phase === 'work' && !more ? paceOf(step, { guided, first: isFirst(steps, i, pass), placed: !!now.current.placed, tempo: tempoOf(tempo.current, step.ex), slow: slow.current }) : null
  now.current = { ...now.current, i, phase, kind, pass, rounds, timed, pace, more, emomDone, paused, asking: asking || help, still, brief, run: !brief && !paused && !asking && !help && (!still || phase === 'rest'), loop: !!step.loop && phase === 'work', core: !!step.timed && phase === 'work' }

  // ---------- the coach ----------
  const coach = useRef(null)
  coach.current ||= makeCoach({ script, dur: (ids) => ids.reduce((a, id) => a + lengthOf(id, lang, LINE[id][lang]), 0) })
  const perform = (o) => {
    if (o.stop) stopSpeaking()
    if (o.say) {
      say(o.say.ids, lang, (ids) => wordsOf(ids, lang))
      if (CAPTION.test(o.say.ids[0]) && !o.say.ids.some((id) => id.startsWith('ex_'))) setCaption({ text: wordsOf(o.say.ids, lang) })
    }
    // Without a voice the sound cues carry the workout, even with the beeps turned off.
    if (sound || (level !== 'off' && !able)) o.sounds.forEach(cue)
    if (o.buzz && sound) buzz(12)
    if (o.show && /round|half|sides/.test(o.show.kind)) setNote({ ...o.show, ms: o.show.kind === 'half' ? 2500 : 4000 })
  }
  const listen = () => {
    const c = now.current, k = T.current
    perform(coach.current.tick({
      steps: ses.current.steps, i: c.i, pass: c.pass, phase: c.phase, kind: c.kind, next: c.phase === 'ready' ? c.i : next(c.i),
      t: k.at, left: c.timed ? k.left : null, total: k.total, pace: c.pace, level, cap: c.loop ? k.cap : null,
      paused: c.asking ? 'quiet' : c.still ? 'asked' : c.paused, waiting: c.emomDone, busy: isSpeaking(), now: k.on, tapped: !!c.tapped, skipped: !!c.skipped,
      resumed: !!live.pos || !!c.back, running: k.core > k.at + 1000, again: c.more,
    }))
    c.tapped = false
  }
  const listener = useRef(listen)
  listener.current = listen

  // ---------- place in the workout, kept on the phone ----------
  const save = () => {
    if (over.current) return
    const c = now.current
    const at = c.phase === 'rest' && next(c.i) > 0 ? next(c.i) : c.i
    const peak = steps.some((s, n) => s.timed && n < at) && steps[at]?.timed
    saveLive({ ...live, session, pos: { i: at, pass: c.pass, rounds: c.rounds, cap: T.current.cap, all: T.current.all, core: T.current.core, sets: [...sets.current], marks: marks.current, asked: !!c.still, unsure: there.current.unsure, sure: there.current.sure, tempo: tempo.current, slow: slow.current, inPeak: !!peak || c.core, away: from.away } })
  }
  const saver = useRef(save)
  saver.current = save
  useEffect(() => { saver.current() }, [i, phase, pass, did, still])
  useEffect(() => {
    const id = setInterval(() => saver.current(), 5000)
    const hide = () => saver.current()
    window.addEventListener('pagehide', hide)
    return () => { clearInterval(id); window.removeEventListener('pagehide', hide) }
  }, [])

  // ---------- moving through the workout ----------
  // `now` changes at once, so that a tick before the next drawing never sees half a change.
  const enter = (n, ph, kd, sec, o = {}) => {
    const s = steps[n]
    Object.assign(now.current, { i: n, phase: ph, kind: kd, timed: ph !== 'work' || s.type !== 'reps', pace: null, more: false, stray: false, placed: false, slid: false, grace: 0, emomDone: false, paused: false, ended: null, run: !now.current.asking && (!now.current.still || ph === 'rest'), loop: !!s.loop && ph === 'work', core: !!s.timed && ph === 'work', skipped: false, ...o })
    Object.assign(T.current, { left: sec * 1000, total: sec * 1000, at: 0, last: Date.now() })
    setI(n); setPhase(ph); setKind(kd); setLeft(sec); setTotal(sec)
    setEmomDone(false); setPaused(false); setReps(0); setMoving(false); setMore(!!o.more); setCaption(null); setNote(null); setUndo(null); setMissed(false)
    born.current = T.current.on
  }
  // `slid`: the move was on the screen already, and goes on moving.
  const startWork = (n) => {
    const slid = phase === 'rest' && placed && n === next(i) && T.current.at >= 2000
    enter(n, 'work', null, steps[n].type === 'reps' ? 0 : steps[n].amount, { placed: slid || phase === 'ready', slid })
  }
  // Asks whether anyone is there. A rest runs on meanwhile; the next set does not start.
  const ask = (why) => {
    now.current.still = why
    now.current.run = !now.current.asking && !now.current.paused && now.current.phase === 'rest'
    setStill(why)
    perform(coach.current.ask({ level }))
  }
  const answer = (yes) => {
    const { unsure, sure } = there.current
    if (!yes) {
      for (const { key } of unsure) { delete marks.current[key]; sets.current.delete(key) }
      T.current.all = Math.min(T.current.all, sure)
    }
    now.current.still = null
    setStill(null); stopSpeaking(); sign()
    if (!yes && unsure.length) { setDid(null); now.current.back = true; aim.current.dir = -1; return enter(unsure[0].i, 'ready', null, READY) }
    if (now.current.phase === 'rest' && T.current.left < 5000) longer(5)
  }
  const finish = () => {
    if (over.current) return
    over.current = true
    clearLive(live.profileId)
    const res = outcome(session, marks.current)
    perform(coach.current.finish({ enough: res.share >= ENOUGH, level, test: phase === 'work' && !!step.timed }))
    const { reps: sum, done, sets: count, land } = tallySets(sets.current.values())
    // Nobody touched the phone for long: the finish asks, and this is what is sure without the answer.
    let doubt = null
    if (whyAsk(there.current, 'end')) {
      const { unsure, sure } = there.current, open = new Set(unsure.map((x) => x.key))
      const less = tallySets([...sets.current].filter(([key]) => !open.has(key)).map(([, x]) => x))
      doubt = { seconds: Math.round(Math.min(T.current.all, sure) / 1000), reps: less.reps, done: less.done, skipped: outcome(session, { ...marks.current, ...Object.fromEntries(unsure.map((x) => [x.key, false])) }).skipped }
    }
    onFinish({ live: { ...live, session }, seconds: Math.round(T.current.all / 1000), coreSeconds: Math.round(T.current.core / 1000), rounds, reps: sum, done, sets: count, land, ...res, away: !!from.away, tempo: tempo.current, doubt })
  }
  // A finished set counts as done as prescribed; the rest screen lets the athlete correct the number.
  const setKey = markOf(step, i, pass)
  const logSet = (n) => {
    if (step.type === 'emom' && !step.reps) return
    sets.current.set(setKey, { ex: step.ex, n: n ?? (step.type === 'emom' ? step.reps : step.amount), main: !['warm', 'cool'].includes(step.section), time: step.type === 'time', emom: step.type === 'emom' })
  }
  const longer = (sec) => { T.current.left = sec * 1000; setLeft(sec); if (sec > total) { T.current.total = sec * 1000; setTotal(sec) } }
  const correct = (d) => {
    const n = Math.min(step.amount + 40, Math.max(0, did + d))
    setDid(n); logSet(n)
    const x = learned.current
    if (x) tempo.current[x.step.ex] = learnTempo(x.was, x.step, x.pace, x.ms, { asked: x.asked, reps: n })
    if (left < 6) longer(6) // time to finish correcting
  }
  // A tap says how fast this person really is; the next set is counted at that pace.
  const learn = () => {
    learned.current = null
    const p = paceOf(step, { guided, first: isFirst(steps, i, pass), placed: !!now.current.placed, tempo: tempoOf(tempo.current, step.ex), slow: slow.current })
    if (!p || now.current.stray) return
    const was = tempoOf(tempo.current, step.ex)
    learned.current = { was, step, pace: p, ms: T.current.at, asked: more }
    tempo.current[step.ex] = learnTempo(was, step, p, T.current.at, { asked: more })
  }
  // completed=false when the athlete skipped the move; tapped=false when the time or the count was up
  const advance = (completed = true, tapped = true) => {
    now.current.tapped = tapped
    const at = T.current.at, was = tempo.current[step.ex], { stray, placed: ready } = now.current
    const grace = !tapped && pace && step.type === 'reps' ? pace.grace / 1000 : 0
    if (tapped && completed && phase === 'work' && step.type === 'reps') learn(); else if (phase === 'work') learned.current = null
    if (phase === 'ready') return startWork(i)
    if (phase === 'rest') return next(i) < 0 ? finish() : startWork(next(i))
    const ok = completed || (step.type === 'emom' && emomDone)
    marks.current[setKey] = ok
    if (ok) logSet(); else sets.current.delete(setKey)
    if (!tapped && ok && !step.timed && !step.loop) endedAlone(there.current, i, setKey)
    setDid(ok && step.type === 'reps' ? step.amount : null)
    refit(step.loop ? i : i + 1)
    const then = next(i)
    const again = steps.findIndex((s) => s.loop && !s.off)
    if (step.loop && !steps[then]?.loop && capLeft > 0 && again >= 0) {
      if (steps.every((s, n) => !s.loop || s.off || marks.current[markOf(s, n, pass)])) setRounds((x) => x + 1)
      setPass(pass + 1); now.current.pass = pass + 1
      return startWork(again)
    }
    if (then < 0) return finish()
    const gap = pauseBetween(steps, i, then, grace)
    if (!gap) return startWork(then)
    enter(i, 'rest', gap.kind, gap.seconds, { skipped: !ok, grace: ok ? grace * 1000 : 0, ended: ok && grace ? { was: tempoOf(was), step, pace, ms: at } : null })
    if (step.type === 'reps' && !step.timed && !step.loop) {
      if (!ok) setMissed(true)
      else {
        // The correction of the number needs a few seconds of a short pause as well.
        const open = grace ? grace * 1000 - WON : GOING * 1000
        const until = isMain(step) ? Math.max(4000, Math.min(open, gap.seconds * 1000 - 5000)) : open
        setUndo({ i, key: setKey, at, was, until, placed: ready, stray: stray || (tapped && !!pace && at < timeOfRep(pace, pace.n)) })
      }
    }
    if (!tapped && pace) { const why = whyAsk(there.current, 'set'); if (why) ask(why) }
  }
  // The set was not over: back to it, without a count, until a tap. What a tap in the middle of a set
  // had taught about the pace is forgotten; someone who was slower than the count gets more time from now on.
  const stillGoing = () => {
    const u = undo, waited = T.current.at
    const { ex: id } = steps[u.i]
    sign()
    delete marks.current[u.key]; sets.current.delete(u.key)
    learned.current = null
    if (u.was == null) delete tempo.current[id]; else tempo.current[id] = u.was
    if (!u.stray && guided) slow.current = true
    setDid(null)
    aim.current.dir = -1
    enter(u.i, 'work', null, 0, { more: true, stray: u.stray, placed: u.placed })
    T.current.at = u.at + waited
  }
  // Slower than the count, and done only now: the rest starts here, and is all that was planned. It says how
  // fast this person is, too, unless it comes so soon that they only had to reach the phone (learnTempo).
  const doneNow = () => {
    const sec = restFrom(steps, i, next(i)), e = now.current.ended
    now.current.grace = 0
    now.current.ended = null
    learned.current = e && { ...e, ms: e.ms + T.current.at, asked: false }
    if (e) tempo.current[e.step.ex] = learnTempo(e.was, e.step, e.pace, learned.current.ms)
    setUndo(null)
    born.current = T.current.on
    if (placed) aim.current.dir = -1
    if (sec > left) longer(sec)
    else { T.current.total = T.current.left; setTotal(left) } // enough is left: the bar starts again, so the tap is seen
  }
  const didIt = () => { marks.current[setKey] = true; logSet(); setMissed(false); setDid(step.amount); if (left < 6) longer(6) }
  const emomFinish = () => { learn(); now.current.emomDone = true; setEmomDone(true) }
  const doAdvance = useRef(advance)
  doAdvance.current = advance
  const asker = useRef(ask), signs = useRef(sign)
  asker.current = ask; signs.current = sign
  const prev = () => {
    now.current.tapped = true
    aim.current.dir = -1
    if (phase === 'rest') return startWork(i) // the set just left
    refit(Math.max(0, i - 1))
    const n = steps.findLastIndex((s, k) => k < i && !s.off)
    if (n >= 0) startWork(n)
  }
  const cycleCoach = () => {
    const to = LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length]
    if (to === 'off') stopSpeaking()
    update((s) => { s.settings.coach = to; s.settings.voice = to !== 'off' })
  }
  // The count starts again from here when it is switched on in the middle of a set.
  const switchPace = () => {
    T.current.at = 0
    now.current.placed = now.current.slid = false
    setReps(0); setMoving(false)
    update((s) => { s.settings.pace = guided ? 'own' : 'guided' })
  }


  useBackLayer(() => setAsking(true), true)
  useEffect(() => holdSound(), [])
  useEffect(() => {
    // The phone drops the wake lock whenever the app is hidden, so ask again on return.
    let lock, gone = false
    const hold = async () => { const l = await keepAwake(); if (gone) l?.release?.(); else lock = l }
    const seen = () => { if (document.visibilityState === 'visible') hold(); else saver.current() }
    hold()
    document.addEventListener('visibilitychange', seen)
    return () => { gone = true; lock?.release?.(); document.removeEventListener('visibilitychange', seen); if (!over.current) stopSpeaking() }
  }, [])

  useEffect(() => {
    const tick = () => {
      const c = now.current, k = T.current
      const at = Date.now()
      const dt = Math.max(0, at - k.last)
      k.last = at
      if (over.current || c.brief) return
      k.on += dt
      const counting = c.phase === 'work' && c.run && !c.emomDone && c.pace
      const hidden = k.hidden
      k.hidden = document.hidden
      if (c.run && !c.still) {
        // A set at the athlete's own pace, or one gone back to, waits for a tap; a clock that runs anyway does not.
        goesBy(there.current, dt, { counting: !!counting, hidden, waiting: c.phase === 'work' && !c.timed && !c.pace && !c.core && !c.loop })
        const why = whyAsk(there.current, 'now')
        if (why) return asker.current(why)
        if (hidden && !k.hidden) signs.current() // back in the app
      }
      // The clock of a Peak stops for nothing: not for a pause, not for the help, not for a sleeping phone.
      if (c.core && !c.still) { k.core += dt; k.all += dt; setCoreSec(Math.floor(k.core / 1000)) }
      if (c.run) {
        k.at += Math.min(dt, 1500)
        if (c.phase !== 'ready') {
          // Time asleep counts in full in an AMRAP too; elsewhere a forgotten phone does not turn a rest or
          // a set into an hour of training.
          if (!c.core) k.all += c.loop ? dt : Math.min(dt, c.timed ? Math.max(0, k.left) : AWAY * 1000)
          if (c.loop) { k.cap -= dt; setCapLeft(Math.ceil(k.cap / 1000)) }
        }
        if (c.timed) { k.left -= dt; setLeft(Math.ceil(k.left / 1000)) }
      }
      listener.current()
      if (!now.current.run || c.emomDone || c.phase !== 'work') return
      const p = c.pace, s = ses.current.steps[c.i]
      if (s.type === 'emom' && !s.reps && k.at >= s.hold * 1000) { c.emomDone = true; setEmomDone(true) }
      if (!p) return
      const n = repsAt(p, k.at)
      setReps(n); setMoving(n < p.n && isMoving(p, k.at))
      if (k.at < paceEnd(p)) return
      if (c.timed) { c.emomDone = true; setEmomDone(true) } // what is left of the minute is rest
      else doAdvance.current(true, false)
    }
    const id = setInterval(tick, 100)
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
    if (timed && left <= 0 && !still) advance(true, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, still])

  // AMRAP: when the clock runs out, leave the loop for what comes next, after a moment to breathe.
  useEffect(() => {
    if (capLeft > 0 || !step.loop || phase !== 'work') return
    const last = steps.findLastIndex((s) => s.loop)
    const then = next(last)
    if (then < 0) return finish()
    setDid(null)
    const gap = pauseBetween(steps, last, then)
    enter(last, 'rest', gap.kind, gap.seconds)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capLeft])

  // The clip of the move after this one is fetched while there is time.
  const coming = upcoming?.ex
  useEffect(() => { if (coming) clipSrc(coming) }, [coming])

  // ---------- what is on screen ----------
  const nameOf = (x) => L(EX[x.ex].name)
  const secs = (n) => (n > 99 ? clock(n) : Math.max(0, n))
  const inReps = (s) => s.type === 'reps' || (s.type === 'emom' && !!s.reps)
  const partOf = (s) => `${s.section}${s.section === 'core' ? s.block || 1 : ''}`
  const labelOf = (s) => (s.type === 'emom' ? t('minuteN', { n: s.round, t: s.rounds })
    : s.loop ? t('roundsSoFar', { n: rounds })
    : s.rounds > 1 ? t(s.section === 'skill' || s.block > 1 ? 'setN' : 'roundOf', { n: s.round, t: s.rounds })
    : s.section === 'drill' ? L(DRILLS[session.drill.id].name) : t(s.section))
  const gate = phase === 'rest' && kind === 'gate'
  // In the last seconds of a rest, and in a short pause, the next move is already in its place.
  const placed = phase === 'rest' && !gate && !!upcoming && (kind === 'change' || left <= NEAR || total <= NEAR + 6)
  const waiting = step.type === 'emom' && emomDone && phase === 'work'
  const counting = !!pace && !waiting && (moving || reps > 0)
  const soon = !!pace && !waiting && !counting // the moment before the first rep
  const won = counting && reps >= pace.n // the last number, for a moment
  const twoLegs = phase === 'work' && !!pace?.half
  const turning = twoLegs && reps === pace.half && !moving // time to change legs
  const second = twoLegs ? reps >= pace.half : phase === 'work' && step.type === 'time' && !!ex.sides && left <= Math.floor(total / 2)
  const run = !paused && !asking && !help && (!still || phase === 'rest')
  const canPace = phase === 'work' && inReps(step) && !step.timed && !step.loop && !waiting && !more

  // A step as it looks before it starts; `o` is what is different once it runs.
  const pageOf = (s, o = {}) => ({
    kind: 'work', ex: EX[s.ex], name: nameOf(s), other: false, run: true, tempo: tempoOf(tempo.current, s.ex), beat: null,
    big: inReps(s) ? s.reps || s.amount : secs(s.hold || s.amount), unit: t(inReps(s) ? 'times' : s.amount > 99 && !s.hold ? 'min' : 'sec'), over: '', tone: 'soft', button: 'pause', buttonName: t('pause'), ...o,
  })
  const restOf = (s, isGate, n) => ({
    kind: 'rest', gate: isGate, n, title: t(isGate ? 'gate' : 'rest'), line: '',
    next: s && { id: s.ex, name: nameOf(s), amount: amountOf(s, t) },
  })
  const button = phase === 'work' && (step.type === 'reps' || step.type === 'emom') && !pace && !waiting ? 'done' : paused ? 'play' : 'pause'
  const face = { button, buttonName: t({ done: 'done', play: 'resume', pause: 'pause' }[button]), run }
  let page
  if (brief) page = { kind: 'brief' }
  else if (phase === 'ready') page = { kind: 'ready', step, n: left > 5 ? null : Math.max(1, left) }
  else if (placed) {
    // The picture keeps the pace of the count to come and begins a rep just as that begins.
    const p = paceOf(upcoming, { guided, placed: true, tempo: tempoOf(tempo.current, upcoming.ex) })
    page = pageOf(upcoming, { ...face, over: t('next'), beat: p && { ms: p.spr, rep: null, on: run, due: T.current.left + p.lead } })
  }
  else if (phase === 'rest') {
    const a = step, b = upcoming, more = a.rounds - a.round
    const best = gate && session.forTime && who?.pbs?.[pbKey(session.peakId, session.split)]
    page = { ...restOf(b, gate, secs(left)), line: caption ? caption.text
      : gate ? [L(session.title), session.forTime ? (b.rounds === 1 ? t('round1') : t('roundsN', { n: b.rounds })) : `${Math.round(session.cap / 60)} ${t('min')}`, best > 0 && `${t('yourBest')}: ${clock(best)}`].filter(Boolean).join(' · ')
      : b && partOf(a) === partOf(b) && b.round > a.round ? t(a.section === 'skill' || a.block > 1 ? 'setsLeft' : 'roundsLeft', { n: a.round, m: more })
      : b ? labelOf(b) : '' }
  } else {
    page = pageOf(step, {
      ...face, other: second, tone: waiting ? 'calm' : won ? 'won' : paused || turning || soon ? 'soft' : '',
      run: run && !waiting && !turning, beat: pace && !waiting ? (soon && now.current.slid ? { ms: pace.spr, rep: null, on: run, due: pace.lead - T.current.at } : { ms: pace.spr, rep: Math.min(reps, pace.n), on: moving }) : null,
      over: twoLegs ? t(second ? 'leg2' : 'leg1') : step.type === 'emom' ? t('minuteN', { n: step.round, t: step.rounds }) : '',
      ...(reps > 0 && counting ? { big: reps, unit: `/ ${pace.n} ${t('times')}` } : waiting ? { big: secs(left), unit: t('sec') }
        : step.type === 'time' ? { big: secs(left), unit: t(left > 99 ? 'min' : 'sec') } : step.hold ? { big: Math.max(0, step.hold - (total - left)) } : {}),
    })
  }
  // Another move, or another kind of screen, is another page. The same move never comes in twice.
  const sigOf = (p) => (p.kind === 'work' ? `${p.ex.id}${p.other ? 2 : 1}` : p.gate ? 'gate' : p.kind)
  const pg = useRef({ id: 0 }).current
  const sig = sigOf(page)
  if (pg.sig !== sig) {
    if (pg.sig) { pg.old = { id: pg.id, page: pg.page }; pg.id++; pg.turn = aim.current; born.current = T.current.on }
    pg.sig = sig
  }
  pg.page = page
  const [, draw] = useState(0)
  useEffect(() => { aim.current = { dir: 1, from: 0 } })
  useEffect(() => { if (!pg.old) return; const id = setTimeout(() => { pg.old = null; draw((x) => x + 1) }, 400); return () => clearTimeout(id) }, [pg, pg.id])

  // ---------- fingers ----------
  // What a tap says is in pace.js. To the left goes on without it, to the right goes
  // back, and the page follows the finger with the one it leads to beside it.
  const stage = useRef(null)
  const [peek, setPeek] = useState(0)
  const [spring, setSpring] = useState(false)
  const touch = useRef(null)
  const canBack = phase === 'rest' || (phase === 'work' && steps.some((s, k) => k < i && !s.off))
  const canGo = phase !== 'ready' && !brief
  useEffect(() => { if (!spring) return; const id = setTimeout(() => { setSpring(false); setPeek(0) }, 260); return () => clearTimeout(id) }, [spring])
  const beside = (dir) => {
    if (dir < 0) { const n = phase === 'rest' ? i : steps.findLastIndex((s, k) => k < i && !s.off); return n < 0 ? null : pageOf(steps[n]) }
    const n = stepAfter(steps, i, phase === 'work' && capLeft > 0)
    if (n < 0) return null
    const gap = phase === 'work' && !step.loop && pauseBetween(steps, i, n)
    return gap && gap.kind !== 'change' && gap.seconds > NEAR + 6 ? restOf(steps[n], gap.kind === 'gate', secs(gap.seconds)) : pageOf(steps[n])
  }
  const tapPicture = () => {
    if (brief || still) return
    const means = tapMeans({ phase, type: step.type, on: T.current.on - born.current, placed, going, grace: now.current.grace, at: T.current.at, counts: !!step.reps && !emomDone })
    if (paused) { if (T.current.on - born.current >= DEAF) setPaused(false) }
    else if (means === 'finished') doneNow()
    else if (means === 'minute') emomFinish()
    else if (means) advance()
  }
  const onDown = (e) => {
    if (e.button || !e.isPrimary || e.target.closest('button, .rs-row, .pl-zone.busy')) return
    const x = e.clientX
    touch.current = { id: e.pointerId, x, y: e.clientY, at: e.timeStamp, dir: 0, edge: x < 24 || x > window.innerWidth - 24, w: stage.current.clientWidth, seen: [[x, e.timeStamp]] }
  }
  const onMove = (e) => {
    const f = touch.current
    if (!f || f.id !== e.pointerId) return
    const dx = e.clientX - f.x, dy = e.clientY - f.y
    if (!f.dir) {
      if (Math.abs(dy) > 14 && Math.abs(dy) >= Math.abs(dx)) { touch.current = null; return }
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.3) return
      if (f.edge || !canGo || spring) { touch.current = null; return }
      stage.current.setPointerCapture?.(e.pointerId)
    }
    const dir = dx < 0 ? 1 : -1
    if (dir !== f.dir) { f.dir = dir; setPeek(dir) }
    f.can = dir > 0 || canBack
    f.dx = f.can ? dx : dx / 5
    f.seen = [...f.seen.slice(-4), [e.clientX, e.timeStamp]]
    stage.current.style.setProperty('--dx', `${f.dx}px`)
  }
  const onUp = (e) => {
    const f = touch.current
    touch.current = null
    if (!f || f.id !== e.pointerId) return
    if (!f.dir) { if (e.type === 'pointerup' && e.timeStamp - f.at < 700) tapPicture(); return }
    const [x0, t0] = f.seen[0], speed = (e.clientX - x0) / Math.max(1, e.timeStamp - t0) // px a ms
    const far = Math.abs(f.dx) > f.w / 4 || (speed * -f.dir > 0.5 && Math.abs(f.dx) > 30)
    stage.current.style.removeProperty('--dx')
    if (e.type === 'pointerup' && f.can && far && !still) {
      aim.current = { dir: f.dir, from: f.dx }
      setPeek(0)
      if (f.dir < 0) { prev(); aim.current = { dir: -1, from: f.dx } } else advance(phase === 'rest')
    }
    setSpring(true)
  }

  // ---------- the lines that stay while pages move ----------
  const at = phase === 'rest' && upcoming ? next(i) : i
  const part = steps.map((s, n) => n).filter((n) => !steps[n].off && partOf(steps[n]) === partOf(steps[at] || step))
  const near = kind === 'change' || total <= NEAR + 6 ? total : NEAR // seconds the next move is in its place
  const fill = placed ? Math.min(1, Math.max(0, 1 - (left - 1) / Math.max(1, near))) : phase !== 'work' ? 0 : pace && !waiting ? Math.min(pace.n, reps + (moving && run ? 1 : 0)) / pace.n : timed ? Math.min(1, (total - left + (run ? 1 : 0)) / Math.max(1, total)) : 1
  const fillMs = placed ? 1000 : phase !== 'work' ? 0 : pace && !waiting ? (moving && run ? pace.spr : 200) : timed ? (run ? 1000 : 200) : 200
  const rookie = !!who && !who.history?.length && step.type === 'reps' && !step.timed && steps.filter((s, k) => k < i && s.type === 'reps' && !s.off).length < 2
  const line = paused ? <strong>{t('paused')}</strong>
    : waiting ? t('emomRest')
    : more ? t('takeTime')
    : turning || note?.kind === 'sides' ? <strong>{twoLegs ? t('otherLeg') : t('switchSides')}</strong>
    : note?.kind === 'half' ? <strong>{t('halfway')}</strong>
    : note?.kind === 'round' ? <strong>{note.loop ? t('roundsSoFar', { n: rounds }) : note.last ? t(note.set ? 'setLast' : 'roundLast') : t(note.set ? 'setN' : 'roundOf', { n: note.n, t: note.of })}</strong>
    : rookie && phase === 'work' ? <strong>{t('tapWhenDone')}</strong>
    : caption && phase === 'work' ? caption.text
    : placed && isFirst(steps, next(i), pass) ? L(EX[upcoming.ex].cue)
    : next(at) < 0 && !step.loop ? t(steps[at].section === 'cool' ? 'lastCool' : 'lastOne')
    : placed ? labelOf(upcoming)
    : upcoming ? `${t('next')}: ${inReps(upcoming) ? upcoming.reps || upcoming.amount : amountOf(upcoming, t)} ${nameOf(upcoming)}` : null
  const top = step.timed && session.forTime && phase === 'work' ? clock(coreSec) : step.loop && phase === 'work' ? clock(capLeft) : step.type === 'emom' && phase === 'work' && !waiting ? clock(left) : ''

  // The set that just ended: still going, not done after all, or another number. The page of the next move
  // shows only that move, so there the last two are in the help.
  const going = !!undo && phase === 'rest' && T.current.at < undo.until
  const goOn = going && <button className="pl-going" onClick={stillGoing}>{t('stillGoing')}</button>
  const fix = phase !== 'rest' ? null
    : missed ? <button className="pl-going" onClick={didIt}>{t('didIt', { x: L(ex.name) })}</button>
    : did != null && isMain(step) ? (
      <div className="did" role="group" aria-label={t('didTitle', { x: L(ex.name) })}>
        <span>{L(ex.name)}</span>
        <button onClick={() => correct(-1)} aria-label={t('didLess')}><Minus size={24} /></button>
        <b aria-live="polite" aria-label={t('didN', { n: did })}>{did}</b>
        <button onClick={() => correct(1)} aria-label={t('didMore')}><Plus size={24} /></button>
      </div>
    ) : null

  const pages = [pg.old && { id: pg.old.id, p: pg.old.page, how: 'out' }, { id: pg.id, p: page, how: pg.old ? 'in' : '' }]
  const side = peek && !pg.old ? beside(peek) : null
  if (side && sigOf(side) !== sig) pages.push({ id: pg.id + 1, p: side, how: peek > 0 ? 'after' : 'before' })
  const close = () => setAsking(true)
  const test = () => { unlock(); loadPack().then(() => say(['cheer_8'], lang, (ids) => wordsOf(ids, lang))) }
  const onButton = () => { if (button === 'done') { if (step.type === 'emom') emomFinish(); else advance() } else setPaused(!paused) }
  const VoiceIcon = level === 'off' ? VolumeX : !able ? Bell : level === 'full' ? Volume2 : Volume1
  const shown = placed ? upcoming : step
  const fromHelp = (job) => () => { setHelp(false); now.current.asking = asking; job() }

  return (
    <div className={`player ${gate ? 'gate' : page.kind} ${phase === 'rest' ? kind : ''}`} onPointerDown={() => { unlock(); sign() }} onClickCapture={sign}>
      <div className={`pl ${spring ? 'spring' : ''}`} ref={stage} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {pages.filter(Boolean).map(({ id, p, how }) => (
          <section key={id} className={`pp ${p.kind} ${p.gate ? 'gold' : ''} ${how}`} inert={how !== 'in' && how !== ''} style={how === 'in' || how === 'out' ? { '--dir': pg.turn.dir, '--from': `${pg.turn.from}px` } : null}>
            {p.kind === 'work' ? <WorkPage p={p} frozen={how === 'out'} onButton={onButton} />
              : p.kind === 'rest' ? <RestPage p={p} row={how === 'in' || !how ? <>{fix}{goOn}</> : null} two={!!fix && !missed} t={t} onClose={close} onMore={() => longer(Math.max(0, left) + 15)} onStart={() => advance()} />
              : p.kind === 'brief' ? <BriefPage t={t} onClose={close} onTest={test} onGo={() => { unlock(); setBrief(false); now.current.brief = false; enter(i, 'ready', null, READY) }} />
              : <Opening step={p.step} n={p.n} onClose={close} />}
          </section>
        ))}

        <div className="pl-fix">
          <div className="pl-top">
            <button className="pl-icon" onClick={close} aria-label={t('close')}><X size={28} /></button>
            {top && <span className={`pl-clock ${step.timed ? 'race' : ''}`} role="timer"><Timer size={20} /> {top}</span>}
            <button className="pl-icon round" onClick={() => setHelp(true)} aria-label={t('plHelp')}><CircleHelp size={26} /></button>
          </div>
          <div className={`pl-zone ${goOn ? 'busy' : ''}`}>{placed && goOn ? goOn : <p className={`pl-line ${line?.length > 62 ? 'long' : ''}`} aria-live="polite">{line}</p>}</div>
          <Pieces list={part} at={at} fill={fill} ms={fillMs} soon={phase === 'rest'} />
        </div>

        {held ? <p className="pl-tell" role="status">{held.length > 1 ? t('heldMany', { n: held.length }) : held[0].to ? t('heldSwap', { x: nameOf(held[0]), y: L(EX[held[0].to].name) }) : t('heldOff', { x: nameOf(held[0]) })}</p>
          : tellVoice && phase === 'ready' && !brief && <p className="pl-tell" role="status">{t('noVoice')}</p>}

        {/* The same as the taps and swipes, for a screen reader or a keyboard. */}
        {!brief && (
          <div className="pl-keys">
            {phase !== 'work' ? <button className="k-go" onClick={() => advance()}>{t(phase === 'ready' || gate || placed ? 'startNow' : 'skipRest')}</button>
              : (step.type === 'reps' || (step.type === 'emom' && !emomDone)) && <button className="k-done" onClick={() => (step.type === 'emom' ? emomFinish() : advance())}>{t('done')}</button>}
            {canBack && <button className="k-back" onClick={prev}>{t('back')}</button>}
            {phase === 'work' && <button className="k-skip" onClick={() => advance(false)}>{t('skip')}</button>}
          </div>
        )}
      </div>

      {still && (
        <div className="pl-ask" role="alertdialog" aria-label={t('stillTitle')}>
          <h1>{t('stillTitle')}</h1>
          <p>{!there.current.unsure.length ? t('stillNone') : there.current.unsure.length === 1 ? t('stillSub1') : t('stillSub', { n: there.current.unsure.length })}</p>
          <button className="btn lg" onClick={() => answer(true)}>{t(there.current.unsure.length ? 'stillYes' : 'stillGo')}</button>
          {there.current.unsure.length > 0 && <button className="btn ghost" onClick={() => answer(false)}>{t('stillNo', { x: nameOf(steps[there.current.unsure[0].i]) })}</button>}
        </div>
      )}

      {help && (
        <Sheet onClose={() => setHelp(false)}>
          <div className="pl-how"><Picture ex={EX[shown.ex]} run tempo={tempoOf(tempo.current, shown.ex)} /></div>
          <h2>{nameOf(shown)}</h2>
          <p className="pl-cue">{L(EX[shown.ex].cue)}</p>
          {placed && fix && <div className="pl-fixit"><small>{t('setBefore')}</small>{fix}</div>}
          <div className="pl-rows">
            {canPace && <button onClick={switchPace}>{guided ? <ListOrdered size={24} /> : <Hand size={24} />}<span className="grow"><b>{t(guided ? 'paceGuided' : 'paceOwn')}</b><small>{t(guided ? 'paceGuidedTold' : 'paceOwnTold')}</small></span><em>{t('plChange')}</em></button>}
            <button onClick={cycleCoach}><VoiceIcon size={24} /><span className="grow"><b>{t('voice')}</b><small>{level !== 'off' && !able ? t('voiceBeeps') : t('coach_' + level)}</small></span><em>{t('plChange')}</em></button>
            <button onClick={fromHelp(() => advance(phase === 'rest'))}><SkipForward size={24} /><b className="grow">{t(phase === 'rest' ? 'startNow' : 'skip')}</b></button>
            {canBack && <button onClick={fromHelp(prev)}><SkipBack size={24} /><b className="grow">{t('back')}</b></button>}
          </div>
          <button className="btn" onClick={() => setHelp(false)}>{t('keepGoing')}</button>
        </Sheet>
      )}

      {asking && (
        <Sheet onClose={() => setAsking(false)}>
          <h2>{t('leaveTitle')}</h2>
          <p className="muted">{step.timed && phase === 'work' ? t('leavePeak') : t(lastDay(Date.now()) > dayStr() ? 'leaveSubLate' : 'leaveSub')}</p>
          <button className="btn lg" onClick={() => setAsking(false)}>{t('keepGoing')}</button>
          <button className="btn ghost" onClick={() => { saver.current(); stopSpeaking(); onExit() }}>{t('leaveIt')}</button>
        </Sheet>
      )}
    </div>
  )
}
