import { useEffect, useRef, useState } from 'react'
import { Pause, Play, SkipForward, SkipBack, X, Check, Timer, Volume2, Volume1, VolumeX, Bell, Minus, Plus, Hourglass, ListOrdered, Hand } from 'lucide-react'
import { useStore, dayStr } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { EX } from '../data/exercises.js'
import { DRILLS, pbKey } from '../data/journeys.js'
import script from '../data/coach-script.json'
import { tallySets, applyHolds } from '../lib/plan.js'
import { makeCoach } from '../lib/timeline.js'
import { READY, isFirst, isMoving, learnTempo, paceEnd, paceOf, pauseBetween, repsAt, tempoOf, timeOfRep } from '../lib/pace.js'
import { LEVELS, say, cue, stopSpeaking, isSpeaking, canSpeak, lengthOf, loadPack, unlock, holdSound } from '../lib/sound.js'
import { keepAwake, buzz, clipSrc } from '../lib/media.js'
import { alive, endedAlone, goesBy, nobody, whyAsk } from '../lib/presence.js'
import { ENOUGH, markOf, outcome } from '../lib/result.js'
import { saveLive, clearLive, lastDay } from '../lib/live.js'
import { useBackLayer } from '../lib/back.js'
import { APP } from '../config.js'
import Demo from '../components/Demo.jsx'
import Sheet from '../components/Sheet.jsx'
import { Amount, clock } from './Session.jsx'

const AWAY = 10 * 60 // seconds a Peak clock keeps running while the app is closed; longer than this, no time is recorded
const LINE = Object.fromEntries(script.map((l) => [l.id, l]))
// The words of a line, joined so that a phone's own voice reads them as one sentence.
const wordsOf = (ids, lang) => ids.map((id) => LINE[id][lang]).reduce((a, b, k) => `${a}${/[.!?।,]$/.test(a) || !ids[k - 1].startsWith('ex_') ? ' ' : ', '}${b}`)
// Lines worth reading as well: company and turning points. Names, cues and numbers are on screen already.
const CAPTION = /^(cheer|halfway|mid_reps|last_|safe|sec_warm|test_push|min_left|rest_mid|paused|resume|emom)/

// A countdown ring that empties as the time runs out.
function Ring({ left, total }) {
  const R = 54, C = 2 * Math.PI * R
  return (
    <div className="ring" role="timer">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={R} className="ring-bg" />
        <circle cx="60" cy="60" r={R} className="ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(1, Math.max(0, left / Math.max(1, total))))} />
      </svg>
      <b key={left <= 3 ? left : 0} className={left <= 3 ? 'pop' : ''}>{Math.max(0, left)}</b>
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
  const [closing, setClosing] = useState(null) // seconds until the set ends by itself, once all reps are counted
  const [more, setMore] = useState(false) // "I need more time": the set waits for Done
  const [still, setStill] = useState(from.asked ? 'back' : null) // the question whether anyone is there: why it is asked
  const [banner, setBanner] = useBrief(2200)
  const [caption, setCaption] = useBrief(3000)
  const [told, setTold] = useBrief(2500)
  const [cueing, setCueing] = useState(true) // the cue shows for the first seconds of a move, then what is next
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
  const there = useRef(null) // signs of life, and the steps that ended without one
  if (!there.current) there.current = { ...nobody(), unsure: from.asked ? from.unsure || [] : [], sure: from.sure ?? T.current.all }
  const sign = () => { if (!now.current.still) { alive(there.current); there.current.sure = T.current.all } }
  // This person's pace for each move, as it is learned during the workout; saved when it ends.
  const tempo = useRef(null)
  if (!tempo.current) tempo.current = { ...live.session.tempo, ...from.tempo }
  const learned = useRef(null) // the last set it was learned from, in case the number of reps is corrected
  const slow = useRef(!!from.slow) // asked for more time in this workout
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
  const pace = phase === 'work' ? paceOf(step, { guided, first: isFirst(steps, i, pass), tempo: tempoOf(tempo.current, step.ex), slow: slow.current }) : null
  const now = useRef({})
  now.current = { ...now.current, i, phase, kind, pass, rounds, timed, pace, more, emomDone, paused, asking, still, run: !paused && !asking && (!still || phase === 'rest'), loop: !!step.loop && phase === 'work', core: !!step.timed && phase === 'work' }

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
    if (o.show) setBanner(o.show)
  }
  const listen = () => {
    const c = now.current, k = T.current
    perform(coach.current.tick({
      steps: ses.current.steps, i: c.i, pass: c.pass, phase: c.phase, kind: c.kind, next: c.phase === 'ready' ? c.i : next(c.i),
      t: k.at, left: c.timed ? k.left : null, total: k.total, pace: c.pace, level, cap: c.loop ? k.cap : null,
      paused: c.asking ? 'quiet' : c.still ? 'asked' : c.paused, waiting: c.emomDone, busy: isSpeaking(), now: k.on, tapped: !!c.tapped, skipped: !!c.skipped,
      resumed: !!live.pos || !!c.back, running: k.core > k.at + 1000,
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
    Object.assign(now.current, { i: n, phase: ph, kind: kd, timed: ph !== 'work' || s.type !== 'reps', pace: null, more: false, emomDone: false, paused: false, run: !now.current.asking && (!now.current.still || ph === 'rest'), loop: !!s.loop && ph === 'work', core: !!s.timed && ph === 'work', skipped: false, ...o })
    Object.assign(T.current, { left: sec * 1000, total: sec * 1000, at: 0, last: Date.now() })
    setI(n); setPhase(ph); setKind(kd); setLeft(sec); setTotal(sec)
    setEmomDone(false); setPaused(false); setReps(0); setMoving(false); setClosing(null); setMore(false); setCaption(null)
  }
  const startWork = (n) => enter(n, 'work', null, steps[n].type === 'reps' ? 0 : steps[n].amount)
  // Asks whether anyone is there. A rest runs on meanwhile; the next set does not start.
  const ask = (why) => {
    now.current.still = why
    now.current.run = !now.current.asking && !now.current.paused && now.current.phase === 'rest'
    setStill(why)
    perform(coach.current.ask({ level }))
  }
  const answer = (yes) => {
    const why = still, { unsure, sure } = there.current
    if (!yes) {
      for (const { key } of unsure) { delete marks.current[key]; sets.current.delete(key) }
      T.current.all = Math.min(T.current.all, sure)
    }
    now.current.still = null
    setStill(null); stopSpeaking(); sign()
    if (why === 'end') { if (!yes) for (const { key } of unsure) marks.current[key] = false; return finish(true) }
    if (!yes && unsure.length) { setDid(null); now.current.back = true; return enter(unsure[0].i, 'ready', null, READY) }
    if (now.current.phase === 'rest' && T.current.left < 5000) longer(5)
  }
  const finish = (sure = false) => {
    if (over.current) return
    if (sure !== true && whyAsk(there.current, 'end')) return ask('end')
    over.current = true
    clearLive(live.profileId)
    const res = outcome(session, marks.current)
    perform(coach.current.finish({ enough: res.share >= ENOUGH, level, test: phase === 'work' && !!step.timed }))
    const { reps: sum, done } = tallySets(sets.current.values())
    onFinish({ live: { ...live, session }, seconds: Math.round(T.current.all / 1000), coreSeconds: Math.round(T.current.core / 1000), rounds, reps: sum, done, ...res, away: !!from.away, tempo: tempo.current })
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
  // A tap on Done says how fast this person really is; the next set is counted at that pace.
  const learn = () => {
    learned.current = null
    if (!pace) return
    const was = tempoOf(tempo.current, step.ex)
    learned.current = { was, step, pace, ms: T.current.at, asked: more }
    tempo.current[step.ex] = learnTempo(was, step, pace, T.current.at, { asked: more })
  }
  // completed=false when the athlete skipped the move; tapped=false when the time or the count was up
  const advance = (completed = true, tapped = true) => {
    now.current.tapped = tapped
    const waited = !tapped && pace && step.type === 'reps' ? pace.grace / 1000 : 0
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
    const gap = pauseBetween(steps, i, then, waited)
    if (gap) enter(i, 'rest', gap.kind, gap.seconds, { skipped: !ok }); else startWork(then)
    if (!tapped && pace) { const why = whyAsk(there.current, 'set'); if (why) ask(why) }
  }
  const doAdvance = useRef(advance)
  doAdvance.current = advance
  const asker = useRef(ask), signs = useRef(sign)
  asker.current = ask; signs.current = sign
  const prev = () => {
    now.current.tapped = true
    if (phase === 'rest') return startWork(i) // the set just left
    refit(Math.max(0, i - 1))
    const n = steps.findLastIndex((s, k) => k < i && !s.off)
    if (n >= 0) startWork(n)
  }
  const cycleCoach = () => {
    const to = LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length]
    if (to === 'off') stopSpeaking()
    update((s) => { s.settings.coach = to; s.settings.voice = to !== 'off' })
    setTold({ text: to !== 'off' && !able ? t('voiceBeeps') : `${t('voice')}: ${t('coach_' + to)}` })
  }
  // The count starts again from here when it is switched on in the middle of a set.
  const switchPace = () => {
    T.current.at = 0
    setReps(0); setMoving(false); setClosing(null); setMore(false)
    update((s) => { s.settings.pace = guided ? 'own' : 'guided' })
    setTold({ text: t(guided ? 'paceOwnTold' : 'paceGuidedTold') })
  }
  const needMore = () => { slow.current = true; setMore(true); now.current.more = true; setClosing(null) }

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
      if (over.current) return
      k.on += dt
      const counting = c.phase === 'work' && c.run && !c.emomDone && c.pace
      const hidden = k.hidden
      k.hidden = document.hidden
      if (c.run && !c.still) {
        goesBy(there.current, dt, { counting: !!counting, hidden })
        const why = whyAsk(there.current, 'now')
        if (why) return asker.current(why)
        if (hidden && !k.hidden) signs.current() // back in the app
      }
      if (c.run) {
        k.at += Math.min(dt, 1500)
        if (c.phase !== 'ready') {
          // Time asleep counts in full against a Peak or an AMRAP; elsewhere a forgotten phone does not
          // turn a rest or a set into an hour of training.
          k.all += c.core || c.loop ? dt : Math.min(dt, c.timed ? Math.max(0, k.left) : AWAY * 1000)
          if (c.core) { k.core += dt; setCoreSec(Math.floor(k.core / 1000)) } // the clock on screen has to run too
          if (c.loop) { k.cap -= dt; setCapLeft(Math.ceil(k.cap / 1000)) }
        }
        if (c.timed) { k.left -= dt; setLeft(Math.ceil(k.left / 1000)) }
      }
      listener.current()
      const p = now.current.run && !c.emomDone && c.phase === 'work' && c.pace
      if (!p) return
      const n = repsAt(p, k.at)
      setReps(n); setMoving(isMoving(p, k.at))
      if (n < p.n || c.more) return
      const rest = paceEnd(p) - k.at
      if (rest > 0) setClosing(Math.ceil(rest / 1000))
      else if (c.timed) { c.emomDone = true; setEmomDone(true); setClosing(null) } // the rest of the minute is rest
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

  useEffect(() => {
    if (phase !== 'work') return
    setCueing(true)
    const id = setTimeout(() => setCueing(false), 7000)
    return () => clearTimeout(id)
  }, [i, pass, phase])
  // The clip of the move after this one is fetched while there is time.
  const soon = phase === 'work' ? upcoming?.ex : null
  useEffect(() => { if (soon) clipSrc(soon) }, [soon])

  // ---------- what is on screen ----------
  const change = phase === 'rest' && kind === 'change' && !!upcoming // the next move is already in place
  const gate = phase === 'rest' && kind === 'gate'
  const shown = phase === 'rest' && upcoming ? upcoming : step
  const label = shown.type === 'emom' ? t('minuteN', { n: shown.round, t: shown.rounds })
    : shown.section === 'skill' ? `${t('skill')} · ${t('setN', { n: shown.round, t: shown.rounds })}`
    : shown.section === 'drill' ? `${L(DRILLS[session.drill.id].name)} · ${shown.rounds > 1 ? t('roundOf', { n: shown.round, t: shown.rounds }) : t('drill')}`
    : shown.section === 'core' && shown.block > 1 ? `${t('accessory')} · ${t('setN', { n: shown.round, t: shown.rounds })}`
    : shown.loop ? t('roundsSoFar', { n: rounds })
    : shown.section === 'core' && shown.rounds > 1 ? t('roundOf', { n: shown.round, t: shown.rounds })
    : t(shown.section)
  const progress = step.loop && phase === 'work' ? 1 - capLeft / session.cap : (i + (phase === 'ready' ? 0 : 1)) / steps.length
  const isLast = next(i) < 0
  const clockNow = session.forTime && step.timed && phase === 'work' ? clock(coreSec) : step.loop && phase === 'work' ? clock(capLeft) : ''
  const secs = (n) => (n > 99 ? clock(n) : Math.max(0, n))
  const waiting = step.type === 'emom' && emomDone && phase === 'work'
  const counting = !!pace && !waiting && (moving || reps > 0)
  const goal = shown.type === 'reps' ? shown.amount : shown.type === 'emom' ? shown.reps || shown.hold : shown.amount
  const inReps = shown.type === 'reps' || (shown.type === 'emom' && !!shown.reps && !waiting)
  const big = counting ? reps : inReps || change ? (inReps ? goal : secs(goal)) : waiting || step.type === 'time' ? secs(left) : goal
  const unit = inReps ? (counting ? `/ ${pace.n} ${t('times')}` : t('times')) : t('sec')
  const nameOf = (x) => L(EX[x.ex].name)
  const flash = banner?.kind === 'sides' ? t('switchSides') : banner?.kind === 'half' ? t('halfway') : ''
  const small = change ? L(EX[shown.ex].cue)
    : flash ? <strong className="pl-flash" role="status">{flash}</strong>
    : paused ? <strong>{t('paused')}</strong>
    : waiting ? t('emomRest')
    : more ? t('takeTime')
    : closing != null ? <><strong className="pl-flash" role="status">{t('setDone', { n: pace.n })}</strong><br />{t('setWait')}</>
    : caption ? <strong>{caption.text}</strong>
    : cueing ? L(ex.cue)
    : step.type === 'emom' ? (step.reps ? t('emomDo', { n: step.reps }) : t('emomHold', { n: step.hold }))
    : isLast ? <strong>{t(step.section === 'cool' ? 'lastCool' : 'lastOne')}</strong>
    : upcoming ? <>{t('next')}: <strong>{nameOf(upcoming)}</strong></> : null
  // How full the bar is: reps done (it glides through the one under way) or time left.
  const bar = pace && !waiting ? { width: `${(Math.min(pace.n, reps + (moving && !paused && !asking ? 1 : 0)) / pace.n) * 100}%`, transitionDuration: moving && !paused && !asking ? `${pace.spr}ms` : '0.2s' }
    : { width: `${(Math.max(0, left) / Math.max(1, total)) * 100}%` }

  const VoiceIcon = level === 'off' ? VolumeX : !able ? Bell : level === 'full' ? Volume2 : Volume1
  const hud = (
    <>
      <div className="pl-total" aria-hidden="true"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      <div className="pl-hud">
        <button className="pl-icon" onClick={() => setAsking(true)} aria-label={t('close')}><X size={24} /></button>
        <b className="grow">{phase === 'ready' ? t('getReady') : gate ? t('gate') : phase === 'rest' && !change ? t('rest') : label}</b>
        {clockNow && <span className={`pl-clock ${banner?.kind === 'clock' ? 'pop' : ''}`}><Timer size={18} /> {clockNow}</span>}
        <button className={`pl-icon ${level === 'off' ? 'off' : ''}`} onClick={cycleCoach} aria-label={`${t('voice')}: ${t('coach_' + level)}`}><VoiceIcon size={24} /></button>
        {told ? <p className="pl-tell" role="status">{told.text}</p>
          : held ? <p className="pl-tell" role="status">{held.length > 1 ? t('heldMany', { n: held.length }) : held[0].to ? t('heldSwap', { x: nameOf(held[0]), y: L(EX[held[0].to].name) }) : t('heldOff', { x: nameOf(held[0]) })}</p>
          : tellVoice && phase === 'ready' && <p className="pl-tell" role="status">{t('noVoice')}</p>}
      </div>
    </>
  )
  const didRow = phase === 'rest' && !gate && did != null && (
    <div className={`did ${change ? 'slim' : ''}`} role="group" aria-label={t('didTitle', { x: L(ex.name) })}>
      <span>{t('didTitle', { x: L(ex.name) })}</span>
      <div className="row">
        <button className="rs-round" onClick={() => correct(-1)} aria-label={t('didLess')}><Minus size={24} /></button>
        <b aria-live="polite">{t('didN', { n: did })}</b>
        <button className="rs-round" onClick={() => correct(1)} aria-label={t('didMore')}><Plus size={24} /></button>
      </div>
    </div>
  )
  const more15 = () => longer(Math.max(0, left) + 15)
  const canPace = phase === 'work' && (step.type === 'reps' || (step.type === 'emom' && !!step.reps)) && !step.timed && !step.loop && !waiting
  const at = phase === 'rest' ? next(i) : i
  const best = gate && session.forTime && who?.pbs?.[pbKey(session.peakId, session.split)]

  return (
    <div className={`player ${change ? 'work change' : phase} ${gate ? 'gate' : ''}`} onPointerDown={() => { unlock(); sign() }}>
      {phase === 'work' || change ? (
        <div className="pl" key="work">
          {hud}
          <div className="pl-photo">
            <div className="pl-slide" key={`${at}-${pass}`}>
              <Demo ex={EX[shown.ex]} size={230} animate={!paused && !asking && !waiting && (!still || change)} tempo={tempoOf(tempo.current, shown.ex)} beat={pace && !waiting ? { ms: pace.spr, rep: Math.min(reps, pace.n), on: moving } : null} />
            </div>
            {change && <span className="pl-soon" role="timer" key={left}>{Math.max(0, left)}</span>}
            {canPace && <button className="pl-pill" onClick={switchPace} aria-pressed={guided}>{guided ? <ListOrdered size={18} /> : <Hand size={18} />} {t(guided ? 'paceGuided' : 'paceOwn')}</button>}
            {canPace && step.type === 'reps' && pace && !more && closing == null && <button className="pl-pill right" onClick={needMore}><Hourglass size={18} /> {t('needTime')}</button>}
            {banner?.kind === 'clock' && <div className="pl-banner clock" role="status"><Timer size={44} strokeWidth={2.6} /><b>{t('clockNow')}</b></div>}
            {banner?.kind === 'round' && <div className={`pl-banner ${banner.last ? 'last' : ''}`} role="status"><b>{banner.loop ? t('roundNew') : banner.last ? t(banner.set ? 'setLast' : 'roundLast') : t(banner.set ? 'setN' : 'roundOf', { n: banner.n, t: banner.of })}</b></div>}
          </div>
          <div className={`pl-bar ${step.type === 'reps' && !pace && !change ? 'none' : ''} ${change ? 'soon' : ''}`} aria-hidden="true"><i style={bar} /></div>
          <div className={`pl-stage ${waiting ? 'waiting' : ''} ${paused ? 'paused' : ''}`}>
            <b className="pl-num repnum"><span key={counting ? reps : 'n'} className={counting && reps ? 'pop' : ''}>{big}</span></b>
            <span className="pl-unit">{unit}{step.type === 'emom' && phase === 'work' && !waiting && <em> · {clock(left)}</em>}</span>
            <h1 className="pl-name">{nameOf(shown)}</h1>
            {change && didRow && !['warm', 'cool'].includes(step.section) ? didRow : <p className="pl-cue">{small}</p>}
          </div>
          {change ? (
            <div className="dock">
              <button className="btn-circle" onClick={prev} aria-label={t('back')}><SkipBack size={24} /></button>
              <button className="btn-circle go soon" onClick={() => advance()}><Play size={24} fill="currentColor" /> {t('startNow')}</button>
              <button className="btn-circle" onClick={more15} aria-label={t('more15')}><b>+15</b></button>
            </div>
          ) : closing != null && step.type === 'reps' ? (
            <div className="dock two">
              <button className="btn-circle go wait" onClick={needMore}><Hourglass size={24} /> {t('needTime')}</button>
              <button className="btn-circle go" onClick={() => advance(true)}><Check size={28} strokeWidth={3} /> {t('done')} <small>{closing}</small></button>
            </div>
          ) : (
            <div className={`dock ${pace && step.type === 'reps' ? 'four' : ''}`}>
              <button className="btn-circle" onClick={prev} disabled={i === 0} aria-label={t('back')}><SkipBack size={24} /></button>
              {pace && step.type === 'reps' && <button className="btn-circle" onClick={() => setPaused(!paused)} aria-label={paused ? t('resume') : t('pause')}>{paused ? <Play size={24} fill="currentColor" /> : <Pause size={24} fill="currentColor" />}</button>}
              {step.type === 'reps' ? (
                <button className="btn-circle go" onClick={() => advance(true)}><Check size={30} strokeWidth={3} /> {t('done')}</button>
              ) : step.type === 'emom' ? (
                <button className="btn-circle go" onClick={() => { learn(); now.current.emomDone = true; setEmomDone(true); setClosing(null) }} disabled={emomDone}><Check size={30} strokeWidth={3} /> {t('done')}</button>
              ) : (
                <button className="btn-circle go" onClick={() => setPaused(!paused)}>{paused ? <Play size={26} fill="currentColor" /> : <Pause size={26} fill="currentColor" />} {paused ? t('resume') : t('pause')}</button>
              )}
              <button className="btn-circle" onClick={() => advance(false)} aria-label={t('skip')}><SkipForward size={24} /></button>
            </div>
          )}
        </div>
      ) : (
        <div className="pl" key="rest">
          <div className="rs-field">
            {hud}
            <div className="rs-top">
              <Ring left={left} total={total} />
              {gate ? (
                <div className="rs-gate">
                  <b>{L(session.title)}</b>
                  <span>{session.forTime ? (shown.rounds === 1 ? t('round1') : t('roundsN', { n: shown.rounds })) : `${Math.round(session.cap / 60)} ${t('min')}`}</span>
                  {best > 0 && <span>{t('yourBest')}: <b>{clock(best)}</b></span>}
                </div>
              ) : didRow}
            </div>
          </div>
          {upcoming && (
            <div className="rs-next">
              <div className="pl-photo"><Demo ex={EX[upcoming.ex]} size={200} animate={!paused && !asking} tempo={tempoOf(tempo.current, upcoming.ex)} /></div>
              <div className="rs-info">
                <span>{caption ? caption.text : phase === 'rest' ? `${t('next')} · ${label}` : label}</span>
                <h2 className="pl-name">{nameOf(upcoming)}</h2>
                <b className="rs-amount"><Amount step={upcoming} /></b>
              </div>
            </div>
          )}
          <div className="rs-dock">
            {phase === 'rest' ? (
              <>
                <button onClick={more15}>{t('more15')}</button>
                <button onClick={() => setPaused(!paused)}>{paused ? t('resume') : t('pause')}</button>
                <button className="main" onClick={() => advance()}>{gate ? t('startNow') : t('skipRest')}</button>
              </>
            ) : <button className="main" onClick={() => advance()}><Play size={22} fill="currentColor" /> {t('startNow')}</button>}
          </div>
        </div>
      )}

      {still && (
        <div className="pl-ask" role="alertdialog" aria-label={t('stillTitle')}>
          <h1>{t('stillTitle')}</h1>
          <p>{!there.current.unsure.length ? t('stillNone') : there.current.unsure.length === 1 ? t('stillSub1') : t('stillSub', { n: there.current.unsure.length })}</p>
          <button className="btn lg" onClick={() => answer(true)}>{t(there.current.unsure.length ? 'stillYes' : 'stillGo')}</button>
          {there.current.unsure.length > 0 && <button className="btn ghost" onClick={() => answer(false)}>{still === 'end' ? t('stillNoEnd') : t('stillNo', { x: nameOf(steps[there.current.unsure[0].i]) })}</button>}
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
