import { useEffect, useState, useRef, useMemo } from 'react'
import { ArrowLeft, Play, Check, Flame, Clock, ChevronRight, ChevronDown, Search, Share2, Sparkles, SlidersHorizontal, Trophy, TrendingUp, TrendingDown, Lock, Repeat, Moon, CheckCircle2 } from 'lucide-react'
import { useStore, activeProfile, stats, dayStr, addDays } from '../lib/store.jsx'
import { useT, TIPS } from '../lib/i18n.js'
import { JOURNEYS, JMAP, PEAKS, DRILLS, SPLITS, pbKey, phaseOf, recommend } from '../data/journeys.js'
import { EXERCISES, EX, TREES, LADDER_CLEAN } from '../data/exercises.js'
import { buildSession, totalSessions, daysPerWeek, tiersOf, applyFeedback, mainMoves, TRAIN_DAYS, ladderStatus } from '../lib/plan.js'
import { coachMessage } from '../lib/coach.js'
import { shareRecap } from '../lib/share.js'
import { recordKind, gainOf, weekRun } from '../lib/result.js'
import { readLive, clearLive, reopen } from '../lib/live.js'
import { buzz, demoCount } from '../lib/media.js'
import { APP } from '../config.js'
import Glyph from '../components/Glyph.jsx'
import Confetti from '../components/Confetti.jsx'
import { ExerciseSheet, AdaptSheet, Demo, coreSize, todayAdapt, adaptCount, clock } from './Session.jsx'

function PhaseBar({ j, week }) {
  return <div className="phases">{Array.from({ length: j.weeks }, (_, w) => <i key={w} className={w < week ? 'done' : w === week ? 'now' : ''} />)}</div>
}

const LOCALE = { en: 'en-IN', hi: 'hi-IN' }
const asDate = (str) => { const [y, m, d] = str.split('-').map(Number); return new Date(y, m - 1, d) }
const weekday = (str, lang, style = 'long') => new Intl.DateTimeFormat(LOCALE[lang] || 'en-IN', { weekday: style }).format(asDate(str))
export const shortDate = (str, lang) => new Intl.DateTimeFormat(LOCALE[lang] || 'en-IN', { day: 'numeric', month: 'short' }).format(asDate(str))
const longDate = (str, lang) => new Intl.DateTimeFormat(LOCALE[lang] || 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(asDate(str))
const dowOf = (str) => (asDate(str).getDay() + 6) % 7

// The next seven days: today (its summary once trained), then each day's planned session or rest.
function planWeek(p, j, idx, total, today) {
  const pattern = TRAIN_DAYS[daysPerWeek(j, p)]
  const doneToday = p.history.filter((h) => h.date === today)
  const days = []
  let next = idx
  for (let k = 0; k < 7; k++) {
    const date = addDays(today, k)
    if (k === 0 && doneToday.length) { days.push({ date, kind: 'done', entries: doneToday }); continue }
    if (next >= total) { days.push({ date, kind: 'end' }); break }
    if (k === 0 || pattern.includes(dowOf(date))) days.push({ date, kind: 'session', idx: next++ })
    else days.push({ date, kind: 'rest' })
  }
  return days
}

// The move that stands for a workout: the first one of its main block.
const leadMove = (ses) => (ses.steps.find((x) => x.section === 'core' && (x.block || 1) === 1) || ses.steps[0]).ex
const titleOf = (h, t, L) => `${L(h.title)}${h.split ? ` · ${t('split_' + h.split)}` : ''}`

function MoveStrip({ moves }) {
  return (
    <div className="move-strip">
      {moves.slice(0, 6).map((m) => <div className="figbox" key={m.ex}><Demo ex={EX[m.ex]} size={56} animate={false} thumb /></div>)}
    </div>
  )
}

function DayPager({ days, head, render }) {
  const { t, lang } = useT()
  const ref = useRef(null)
  const [at, setAt] = useState(0)
  const [high, setHigh] = useState(null)
  // As tall as the day on show, so a short day leaves no hole above what follows.
  useEffect(() => {
    const page = ref.current?.children[at]
    if (!page || !window.ResizeObserver) return
    const ro = new ResizeObserver(() => setHigh(page.scrollHeight))
    // A workout that arrives from another phone, or "Start over", swaps the card itself.
    const watch = () => { ro.disconnect(); for (const el of page.children) ro.observe(el) }
    const mo = new MutationObserver(watch)
    mo.observe(page, { childList: true })
    watch()
    return () => { ro.disconnect(); mo.disconnect() }
  }, [at, days.length])
  const onScroll = () => { const el = ref.current; if (el) setAt(Math.round(el.scrollLeft / el.clientWidth)) }
  const go = (k) => ref.current?.scrollTo({ left: k * ref.current.clientWidth, behavior: 'smooth' })
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="weekstrip">
      {head}
      <div className="daystrip" role="tablist">
        {days.map((d, k) => (
          <button key={d.date} role="tab" aria-selected={k === at} className={`daychip ${k === at ? 'on' : ''} ${d.kind}`} onClick={() => go(k)}>
            <span>{k === 0 ? t('todayShort') : weekday(d.date, lang, 'short')}</span>
            <b>{asDate(d.date).getDate()}</b>
            <i aria-hidden="true" />
          </button>
        ))}
      </div>
      </div>
      <div className="pager" ref={ref} onScroll={onScroll} style={high ? { height: high } : null}>
        {days.map((d, k) => <div className="page" key={d.date} aria-hidden={k !== at}>{render(d, k)}</div>)}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Coach dashboard
// One job: start today's workout (or carry on with the one that was left).
export function Home({ nav, today }) {
  const { state } = useStore()
  const { t, L, lang } = useT()
  const [adapting, setAdapting] = useState(false)
  const p = activeProfile(state)
  const st = stats(p)
  const j = JMAP[p.journeyId] || JOURNEYS[0]
  const total = totalSessions(j, p)
  const idx = Math.min(p.progress[j.id] || 0, total)
  const finished = idx >= total
  const dpw = daysPerWeek(j, p)
  const adapt = todayAdapt(p)
  const session = finished ? null : buildSession(j, idx, p, adapt)
  const week = Math.min(j.weeks - 1, Math.floor(idx / dpw))
  const phase = phaseOf(week, j.weeks)
  const pct = Math.round((idx / total) * 100)
  const lastH = p.history[p.history.length - 1]
  // The same count as the strip and the weekly goal: days trained this week, not the place in the journey.
  const trained = st.weekCount
  const weekDone = !finished && trained >= dpw
  const msg = coachMessage(p, { finished, weekDone, dpw, left: Math.max(0, dpw - trained), comeback: session?.light === 'comeback' })
  const n = adaptCount(adapt)
  const days = planWeek(p, j, idx, total, today)
  const sessionsByIdx = useMemo(() => Object.fromEntries(days.filter((d) => d.kind === 'session').map((d, k) => [d.idx, k === 0 && d.date === today ? session : buildSession(j, d.idx, p, d.date === today ? adapt : {}, { date: d.date })])), [p, j, idx, adapt, session, today]) // eslint-disable-line react-hooks/exhaustive-deps
  const lastFb = !!(lastH?.fb && lastH.jid === j.id)
  const [dropped, setDropped] = useState(0)
  const live = useMemo(() => readLive(p, today), [p, today, dropped]) // eslint-disable-line react-hooks/exhaustive-deps
  const run = weekRun(p, today)
  const done = Math.min(st.weekCount, p.days)

  return (
    <div className="screen home">
      <div className="topbar">
        <h1 className="grow hello">{t('hello', { name: p.name.split(' ')[0] })}</h1>
        <button className="avatar" onClick={() => nav.tab('profile')} aria-label={t('tab_profile')}>{p.name[0]?.toUpperCase()}</button>
      </div>

      <DayPager key={today} days={days} head={
        <div className="weekline">
          <span className="pips" aria-hidden="true">{Array.from({ length: p.days }, (_, k) => <i key={k} className={k < done ? 'on' : ''} />)}</span>
          <b className="grow">{t('weekLine', { n: done, g: p.days })}</b>
          {run >= 2 && <span className="weekrun"><Flame size={16} /> {t('weeksRow', { n: run })}</span>}
        </div>
      } render={(d, k) => {
        const dayLabel = k === 0 ? t('todayLong', { d: weekday(d.date, lang) }) : weekday(d.date, lang)
        const carryOn = k === 0 && live ? <CarryOn live={live} nav={nav} onDrop={() => { clearLive(p.id); setDropped((x) => x + 1) }} /> : null
        if (d.kind === 'done') return (
          <>
          {carryOn}
          <div className="hero-card done-card">
            <span className="chip ok" style={{ alignSelf: 'flex-start' }}><CheckCircle2 size={14} /> {dayLabel} · {t('doneChip')}</span>
            {d.entries.map((h) => (
              <div className="stack" key={h.id} style={{ gap: 12 }}>
                <h2>{titleOf(h, t, L)}</h2>
                <div className="metrics small-metrics">
                  <div className="metric"><b>{clock(h.time || h.seconds || h.minutes * 60)}</b><span>{h.time ? t('time') : t('duration')}</span></div>
                  <div className="metric"><b>{h.loops != null ? h.loops : h.reps || 0}</b><span>{h.loops != null ? t('roundsLbl') : t('totalReps')}</span></div>
                  <div className="metric"><b>~{h.kcal}</b><span>{t('calories')}</span></div>
                </div>
                {h.moves?.length > 0 && <><h3 className="eyebrow">{t('whatYouDid')}</h3><MoveStrip moves={h.moves} /></>}
                {h.fb ? <><h3 className="eyebrow">{t('nextTitle')}</h3><NextChanges fb={h.fb} /></> : null}
                {h.rpe
                  ? <button className="btn ghost plain-case" onClick={() => nav.go('recap', { hid: h.id })}>{t('seeRecap')}</button>
                  : <button className="btn" onClick={() => nav.go('calibrate', { hid: h.id })}>{t('rateNow')}</button>}
              </div>
            ))}
          </div>
          </>
        )
        if (carryOn) return carryOn
        if (d.kind === 'rest') return (
          <div className="hero-card rest-card">
            <span className="chip plain" style={{ alignSelf: 'flex-start' }}><Moon size={14} /> {dayLabel}</span>
            <h2>{t('restDay')}</h2>
            <p className="muted">{t('restSub')}</p>
            <div className="note">{L(TIPS[asDate(d.date).getDate() % TIPS.length])}</div>
          </div>
        )
        if (d.kind === 'end') return (
          <div className="hero-card">
            <span className="chip gold" style={{ alignSelf: 'flex-start' }}><Trophy size={14} /> {L(j.name)}</span>
            <h2>{k === 0 ? t('journeyDone') : t('journeyEnds')}</h2>
            {k === 0 && <button className="btn lg" onClick={() => nav.tab('journeys')}>{t('chooseJourney')}</button>}
          </div>
        )
        const ses = sessionsByIdx[d.idx]
        const isNext = d.idx === idx
        const open = () => nav.go('session', { jid: j.id, idx })
        return (
          <div className="workout-card">
            <CardPhoto ex={leadMove(ses)} chip={k > 0 ? dayLabel : ses.benchmark ? t('badge_bench') : null} gold={!!ses.benchmark && k === 0} />
            <div className="workout-body">
              <h2>{L(ses.title)}{ses.peakId && !ses.benchmark ? ` · ${t('split_' + ses.split)}` : ''}</h2>
              <div className="meta">
                <span><Clock size={16} /> {ses.minutes} {t('min')}</span>
                <span><Repeat size={16} /> {coreSize(ses, t)}</span>
              </div>
              {k === 0 && <button className="btn lg" onClick={open}><Play size={20} fill="currentColor" /> {t('startWorkout')}</button>}
              {k > 0 && isNext && <button className="btn ghost" onClick={open}><Play size={18} fill="currentColor" /> {t('startEarly')}</button>}
              {k === 0 && <button className="btn ghost plain-case" onClick={() => setAdapting(true)}>
                <SlidersHorizontal size={18} /> {n ? `${t('adapted')} (${n})` : `${t('adaptBtn')} (${t('adaptHint')})`}
              </button>}
              {ses.light && <div className="note small">{t('light_' + ses.light)}</div>}
              {isNext && lastFb && <div className="note ok small">{t('adjustedNote')}</div>}
              {k > 0 && <MoveStrip moves={mainMoves(ses)} />}
            </div>
          </div>
        )
      }} />

      <div className="coach">
        <span className="coach-face"><Sparkles size={18} /></span>
        <div className="coach-bubble">{t(msg.key, msg.vars)}</div>
      </div>

      <button className="card tap" onClick={() => nav.go('journey', { jid: j.id })}>
        <div className="row between"><b style={{ fontSize: '1.05rem' }}>{L(j.name)}</b><ChevronRight size={18} className="muted" /></div>
        <div className="muted small" style={{ marginBottom: 10 }}>{t('weekOf', { w: week + 1, t: j.weeks })} · {t('phase_' + phase.key)} · {t('pctDone', { n: pct })}</div>
        <PhaseBar j={j} week={finished ? j.weeks : week} />
      </button>

      {adapting && <AdaptSheet canShorten={!session || session.canShorten} onClose={() => setAdapting(false)} />}
    </div>
  )
}

const CardPhoto = ({ ex, chip, gold }) => (
  <div className="workout-photo">
    <Demo ex={EX[ex]} size={240} animate={false} />
    {chip && <span className={`chip solid ${gold ? 'gold' : ''}`}>{chip}</span>}
  </div>
)

// Today's unfinished workout: carrying on is the one thing to do.
function CarryOn({ live, nav, onDrop }) {
  const { t, L } = useT()
  const { session: ses, pos } = live
  const at = ses.steps[pos.i]
  return (
    <div className="workout-card">
      <CardPhoto ex={at.ex} chip={t('resumeChip')} />
      <div className="workout-body">
        <h2>{L(ses.title)}{ses.peakId ? ` · ${t('split_' + ses.split)}` : ''}</h2>
        <div className="meta"><span>{t('resumeAt', { x: L(EX[at.ex].name) })}</span></div>
        <button className="btn lg" onClick={() => nav.resume(reopen(live))}><Play size={20} fill="currentColor" /> {t('resumeBtn')}</button>
        <button className="btn ghost plain-case" onClick={onDrop}>{t('resumeDrop')}</button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Journeys
export function Journeys({ nav }) {
  const { state } = useStore()
  const { t, L } = useT()
  const p = activeProfile(state)
  const rec = recommend(p)
  return (
    <div className="screen">
      <h1>{t('tab_journeys')}</h1>
      {JOURNEYS.map((j) => {
        const total = totalSessions(j, p)
        const done = Math.min(p.progress[j.id] || 0, total)
        return (
          <button className="card tap" key={j.id} onClick={() => nav.go('journey', { jid: j.id })}>
            <div className="jcard">
              <span className="jbadge" style={{ background: j.color + '22', color: j.color }}><Glyph id={j.icon} size={26} /></span>
              <div className="grow">
                <b style={{ fontSize: '1.05rem' }}>{L(j.name)}</b>
                <div className="muted small">{L(j.tag)}</div>
                <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                  {p.journeyId === j.id && <span className="chip">{t('current')}</span>}
                  {p.journeyId !== j.id && rec === j.id && <span className="chip blue">{t('recommended')}</span>}
                  <span className="chip plain">{t('weeksN', { n: j.weeks })}</span>
                  {j.quiet && <span className="chip plain">{t('optQuiet')}</span>}
                </div>
              </div>
              <ChevronRight size={20} className="muted" />
            </div>
            {done > 0 && <div className="bar" style={{ marginTop: 12 }}><i style={{ width: `${(done / total) * 100}%`, background: j.color }} /></div>}
          </button>
        )
      })}
    </div>
  )
}

export function JourneyDetail({ jid, nav }) {
  const { state, update } = useStore()
  const { t, L } = useT()
  const p = activeProfile(state)
  const j = JMAP[jid]
  const dpw = daysPerWeek(j, p)
  const total = totalSessions(j, p)
  const done = Math.min(p.progress[j.id] || 0, total)
  const isCurrent = p.journeyId === j.id
  const curWeek = Math.min(j.weeks - 1, Math.floor(done / dpw))
  const [hint, setHint] = useState(false)
  const open = (n) => (n > done ? setHint(true) : nav.go('session', { jid: j.id, idx: n }))
  return (
    <div className="screen plain">
      <div className="topbar"><button className="iconbtn" onClick={nav.back} aria-label={t('back')}><ArrowLeft size={20} /></button></div>
      <div className="hero-card" style={{ borderColor: j.color + '55' }}>
        <span className="glyph-bg" style={{ color: j.color }}><Glyph id={j.icon} size={190} /></span>
        <h2>{L(j.name)}</h2>
        <div className="meta"><span>{t('weeksN', { n: j.weeks })}</span><span>{t('perWeekN', { n: dpw })}</span><span>{t('sessionsDone', { n: done, t: total })}</span></div>
        <p className="muted">{L(j.about)}</p>
        <p className="small">{t('trains', { x: j.ladders.map((tr) => L(TREES[tr].name)).join(', ') })}</p>
        <p className="note small">{t('noPull')}</p>
        <PhaseBar j={j} week={done >= total ? j.weeks : curWeek} />
        {isCurrent
          ? <div className="small accent"><Check size={15} style={{ verticalAlign: '-2px' }} /> {t('currentJourney')}</div>
          : <button className="btn" onClick={() => update((s) => { activeProfile(s).journeyId = j.id })}>{t('switchJourney')}</button>}
      </div>
      {hint && <p className="note warn">{t('finishPrev')}</p>}
      {Array.from({ length: j.weeks }, (_, w) => {
        const ph = phaseOf(w, j.weeks)
        return (
          <div className="card" key={w} style={w > curWeek ? { opacity: 0.6 } : null}>
            <div className="row between">
              <h3>{t('weekOf', { w: w + 1, t: j.weeks })}</h3>
              <span className={`chip ${ph.key === 'peak' ? 'gold' : ph.key === 'deload' ? 'blue' : 'plain'}`}>{t('phase_' + ph.key)}</span>
            </div>
            <div className="muted small">{t('phaseD_' + ph.key)}</div>
            {w <= curWeek + 1 && (
              <div className="list" style={{ marginTop: 4 }}>
                {Array.from({ length: dpw }, (_, d) => {
                  const n = w * dpw + d
                  const s = buildSession(j, n, p)
                  return (
                    <button className={`li ${n > done ? 'off' : ''}`} key={d} onClick={() => open(n)}>
                      <span className={`num ${n < done ? 'done' : n === done ? 'next' : ''}`}>{n < done ? <Check size={16} /> : n === done ? <Play size={14} fill="currentColor" /> : d + 1}</span>
                      <span className="grow"><b>{L(s.title)}{s.peakId ? ` · ${t('split_' + s.split)}` : ''}</b><span className="muted small" style={{ display: 'block' }}>{t('fmt_' + s.format)} · {s.minutes} {t('min')}{s.drill ? ` · ${L(DRILLS[s.drill.id].name)}` : ''}{s.skill ? ` · ${t('skill')}` : ''}</span></span>
                      {n > done ? <Lock size={15} className="muted" /> : <ChevronRight size={18} className="muted" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------- Train (peaks, skills, library)
const AREAS = ['cardio', 'legs', 'push', 'core', 'back', 'mobility']

const PARTS = [['skills', 'segSkills'], ['peaks', 'segPeaks'], ['library', 'segLibrary']]

export function Explore({ nav, part = 'skills' }) {
  const { t } = useT()
  return (
    <div className="screen">
      <h1>{t('tab_explore')}</h1>
      <div className="seg big" role="tablist">
        {PARTS.map(([id, key]) => <button key={id} role="tab" aria-selected={part === id} className={part === id ? 'on' : ''} onClick={() => nav.swap('explore', { part: id })}>{t(key)}</button>)}
      </div>
      {part === 'peaks' ? <Peaks nav={nav} /> : part === 'library' ? <Library /> : <Skills />}
    </div>
  )
}

function Skills() {
  const { state } = useStore()
  const { t, L, lang } = useT()
  const p = activeProfile(state)
  const j = JMAP[p.journeyId] || JOURNEYS[0]
  const ladders = ladderStatus(p, j)
  const [open, setOpen] = useState(null)
  const [tree, setTree] = useState(null)
  const unit = (ex, n) => (EX[ex].type === 'time' ? t('goalSec', { n }) : t('goalReps', { n }))
  return (
    <>
      <p className="muted">{t('skillsShort')}</p>
      {Object.entries(TREES).map(([id, tr]) => {
        const st = ladders[id]
        const on = tree === id
        return (
          <div className="rungcard" key={id}>
            <button className="rungcard-head" onClick={() => setTree(on ? null : id)} aria-expanded={on}>
              <span className="rungcard-photo"><Demo ex={EX[st.ex]} size={96} animate={false} thumb /></span>
              <span className="grow">
                <span className="rungcard-tree">{L(tr.name)} · {t('ladderNow', { a: st.tier + 1, b: tr.steps.length })}</span>
                <b className="rungcard-move">{L(EX[st.ex].name)}</b>
                <span className="meter"><i style={{ width: `${st.blocked ? 0 : Math.min(100, Math.round((st.best / st.goal) * 100))}%` }} /></span>
                <span className="muted small">{st.next && !st.blocked ? t('ladderNext', { x: L(EX[st.next].name) }) : st.best ? t('ladderBest', { x: unit(st.ex, st.best) }) : t('ladderNoBest')}</span>
              </span>
              <ChevronDown size={22} className={`muted turn ${on ? 'on' : ''}`} />
            </button>
            {on && (
              <div className="rungcard-more">
                {st.blocked ? <p className="note small">{t('ladderBlocked')}</p>
                  : st.frozen ? <p className="note warn small">{t('ladderFrozen', { d: shortDate(st.frozen, lang) })}</p>
                  : !st.trained && <p className="note small">{t('ladderUntrained', { j: L(j.name) })}</p>}
                {st.blocked ? null : st.next ? (
                  <div className="ladder-goal">
                    <div className="row between small wrap"><span>{t('ladderGoal', { x: unit(st.ex, st.goal) })}</span><b>{st.best ? t('ladderBest', { x: unit(st.ex, st.best) }) : t('ladderNoBest')}</b></div>
                    <span className="row small" style={{ gap: 6 }}>{Array.from({ length: LADDER_CLEAN }, (_, k) => <span key={k} className={`pip ${k < st.clean ? 'on' : ''}`} />)} {t('ladderClean', { c: st.clean, n: LADDER_CLEAN })}</span>
                  </div>
                ) : <p className="note ok small">{t(st.top ? 'ladderTop' : 'ladderTopNow')}</p>}
                {tr.steps.map((s, k) => (
                  <button key={s} className={`rung ${k < st.tier ? 'done' : k === st.tier ? 'now' : ''}`} onClick={() => setOpen(EX[s])}>
                    <div className="figbox" style={{ width: 52, height: 52 }}><Demo ex={EX[s]} size={52} animate={false} thumb /></div>
                    <span className="grow">{L(EX[s].name)}<span className="muted small" style={{ display: 'block' }}>{t('ladderGoal', { x: unit(s, tr.goals[k]) })}</span></span>
                    {k === st.tier && <span className="chip blue">{t('youAreHere')}</span>}
                    {k < st.tier && <Check size={18} color="var(--ok)" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      })}
      {open && <ExerciseSheet ex={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function Peaks({ nav }) {
  const { state } = useStore()
  const { t, L } = useT()
  const p = activeProfile(state)
  return (
    <>
      <p className="muted">{t('peaksSub')}</p>
      {['full', 'upper', 'legs'].map((type) => (
        <div className="stack" key={type} style={{ gap: 4 }}>
          <h2>{t('ptype_' + type)}</h2>
          <div className="list">
            {PEAKS.filter((pk) => pk.type === type).map((pk) => {
              const bests = SPLITS.map((sp) => [sp, (p.pbs || {})[pbKey(pk.id, sp)]]).filter(([, v]) => v)
              return (
                <button className="li" key={pk.id} onClick={() => nav.go('session', { pid: pk.id })}>
                  <div className="figbox" style={{ width: 64, height: 64 }}><Demo ex={EX[pk.items[0][0]]} size={64} animate={false} thumb /></div>
                  <span className="grow">
                    <b style={{ fontSize: '1.05rem' }}>{L(pk.name)}</b>
                    <span className="muted small" style={{ display: 'block' }}>
                      {t('lvl_' + pk.lvl)} · {t('roundsN', { n: pk.rounds })}{!bests.length && ` · ${t('noBest')}`}
                    </span>
                    {bests.length > 0 && <span className="small row wrap" style={{ gap: '0 12px' }}>{bests.map(([sp, v]) => <span key={sp}>{t('split_' + sp)} <b className="num-font">{clock(v)}</b></span>)}</span>}
                  </span>
                  <ChevronRight size={18} className="muted" />
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <div><h2>{t('drills')}</h2><p className="muted small">{t('drillsSub')}</p></div>
      <div className="list">
        {Object.entries(DRILLS).map(([id, d]) => (
          <div className="li" key={id}>
            <span className="jbadge sm" style={{ color: 'var(--blue)' }}><Glyph id={d.icon} size={20} /></span>
            <span className="grow"><b>{L(d.name)}</b> <span className="chip blue">{L(d.means)}</span><span className="muted small" style={{ display: 'block' }}>{L(d.about)}</span></span>
          </div>
        ))}
      </div>
    </>
  )
}

function Library() {
  const { t, L } = useT()
  const [q, setQ] = useState('')
  const [area, setArea] = useState('all')
  const [open, setOpen] = useState(null)
  const needle = q.trim().toLowerCase()
  const list = EXERCISES.filter((e) => (area === 'all' || e.area === area) && (!needle || e.name.en.toLowerCase().includes(needle) || e.name.hi.includes(needle)))
  return (
    <>
      <div className="row input" style={{ padding: '0 14px' }}>
        <Search size={20} className="muted" />
        <input style={{ border: 0, background: 'none', outline: 'none', flex: 1, minHeight: 48, minWidth: 0 }} placeholder={t('search')} aria-label={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="hscroll">
        {['all', ...AREAS].map((a) => <button key={a} className={`pill ${area === a ? 'on' : ''}`} onClick={() => setArea(a)}>{a === 'all' ? t('all') : t('area_' + a)}</button>)}
      </div>
      <div className="movegrid">
        {list.map((e) => (
          <button key={e.id} onClick={() => setOpen(e)}>
            <span className="movegrid-photo"><Demo ex={e} size={150} animate={false} thumb /></span>
            <b>{L(e.name)}</b>
          </button>
        ))}
      </div>
      {list.length === 0 && <p className="muted center" style={{ padding: 16 }}>–</p>}
      {open && <ExerciseSheet ex={open} onClose={() => setOpen(null)} />}
    </>
  )
}

// ---------------------------------------------------------------- After a workout
// The one number that sums it up: the Peak time, the rounds, the reps or the minutes.
function headline(h, p, t, L) {
  const w = titleOf(h, t, L)
  const kind = recordKind(p, h)
  if (h.time) return { big: clock(h.time), unit: '', label: kind === 'start' ? t('startTime', { w }) : kind === 'best' ? t('newBest', { w }) : w, sub: kind === 'start' ? t('startTimeSub') : kind === 'best' ? t('fasterBy', { n: gainOf(p, h) }) : '', kind }
  const sub = h.noTime ? t(h.noTime === 'break' ? 'noTimeBreak' : 'noTimeSkip') : ''
  if (h.loops > 0) return { big: String(h.loops), unit: t('bigRounds'), label: w, sub, kind }
  if (h.reps > 0) return { big: String(h.reps), unit: t('bigReps'), label: w, sub, kind }
  return { big: String(h.minutes), unit: t('bigMin'), label: w, sub, kind }
}
const leadOf = (h) => { const list = (h.moves || []).filter((m) => demoCount(m.ex) > 0); return (list.find((m) => h.trees?.includes(m.tree)) || list[0])?.ex || 'squat' }

export function Finish({ hid, nav }) {
  const { state } = useStore()
  const { t, L } = useT()
  const p = activeProfile(state)
  const h = p.history.find((x) => x.id === hid)
  const { sound } = state.settings
  useEffect(() => { if (sound) buzz([80, 60, 160]) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!h) return null
  const { big, unit, label, sub, kind } = headline(h, p, t, L)
  return (
    <div className="cheer">
      <Confetti />
      <div className="cheer-photo"><Demo ex={EX[leadOf(h)]} size={300} animate={false} /></div>
      <div className="cheer-text">
        <h1>{t('shabashName', { name: p.name.split(' ')[0] })}</h1>
        <p className="cheer-big"><b>{big}</b>{unit && <span>{unit}</span>}</p>
        <p className="cheer-label">{kind === 'best' && <Trophy size={22} color="var(--gold)" />}{label}</p>
        {sub && <p className="cheer-sub">{sub}</p>}
      </div>
      <button className="btn lg" onClick={() => nav.swap('calibrate', { hid })}>{t('continue')}</button>
    </div>
  )
}

// Most of the main work was skipped: nothing is recorded, and nothing is lost.
export function Short({ route, nav }) {
  const { state } = useStore()
  const { t } = useT()
  const p = activeProfile(state)
  return (
    <div className="cheer">
      <div className="cheer-photo"><Demo ex={EX.breathing} size={300} animate={false} /></div>
      <div className="cheer-text">
        <h1>{t('shortTitle', { name: p.name.split(' ')[0] })}</h1>
        <p className="cheer-sub">{t('shortSub')}</p>
        {route.jid && <p className="cheer-sub">{t('shortTip')}</p>}
      </div>
      <button className="btn lg" onClick={nav.home}>{t('shortHome')}</button>
      <button className="btn ghost plain-case" onClick={() => nav.swap('session', route.jid ? { jid: route.jid, idx: route.idx } : { pid: route.pid, split: route.split })}>{t('shortAgain')}</button>
    </div>
  )
}

// The profile was removed on another phone while its workout was going on.
export function Gone({ name, nav }) {
  const { t } = useT()
  return (
    <div className="cheer">
      <div className="cheer-photo"><Demo ex={EX.breathing} size={300} animate={false} /></div>
      <div className="cheer-text">
        <h1>{t('goneTitle')}</h1>
        <p className="cheer-sub">{t('goneSub', { name: name || '' })}</p>
      </div>
      <button className="btn lg" onClick={nav.home}>{t('shortHome')}</button>
    </div>
  )
}

export function Calibrate({ hid, nav }) {
  const { state, update } = useStore()
  const { t, L } = useT()
  const p = activeProfile(state)
  const h = p.history.find((x) => x.id === hid)
  const [rpe, setRpe] = useState(0)
  const [tech, setTech] = useState(0)
  const [flags, setFlags] = useState({})
  const [parts, setParts] = useState({}) // where each painful move hurt
  if (!h) return null
  const moves = (h.moves || []).slice(0, 10)
  const hurt = moves.filter((m) => flags[m.ex] === 'pain')
  const missing = hurt.some((m) => !parts[m.ex])
  const ready = rpe > 0 && tech > 0 && !missing
  const save = () => {
    update((s) => {
      const pp = activeProfile(s)
      const hh = pp.history.find((x) => x.id === hid)
      if (!hh || hh.rpe) return
      hh.rpe = rpe; hh.tech = tech
      const flagged = moves.filter((m) => flags[m.ex]).map((m) => ({ ...m, how: flags[m.ex], ...(flags[m.ex] === 'pain' ? { part: parts[m.ex] } : {}) }))
      hh.flags = flagged.map(({ ex, how, part }) => ({ ex, how, ...(part ? { part } : {}) }))
      hh.fb = applyFeedback(pp, { trees: hh.trees || [], plan: hh.plan, light: hh.light, quiet: hh.quiet }, rpe, tech, flagged, hh.done || {}, hh.date)
    })
    nav.swap('recap', { hid })
  }
  const flag = (ex, how) => setFlags({ ...flags, [ex]: flags[ex] === how ? '' : how })
  return (
    <div className="screen plain rate">
      <div><h1>{t('howFelt')}</h1><p className="muted">{t('howFeltSub')}</p></div>
      <div className="stack" role="radiogroup" aria-label={t('effortQ')}>
        <h2>{t('effortQ')}</h2>
        <div className="five">
          {[1, 2, 3, 4, 5].map((n) => <button key={n} role="radio" aria-checked={rpe === n} aria-label={`${n}, ${t('rpe_' + n)}`} className={rpe === n ? 'on' : ''} onClick={() => setRpe(n)}>{n}</button>)}
        </div>
        <p className="five-say" aria-live="polite">{rpe ? <><b>{t('rpe_' + rpe)}</b> · {t(`rpe_${rpe}d`)}</> : <span className="muted">{t('effortPick')}</span>}</p>
      </div>
      <div className="stack" role="radiogroup" aria-label={t('techQ')}>
        <h2>{t('techQ')}</h2>
        <div className="three">{[1, 2, 3].map((n) => <button key={n} role="radio" aria-checked={tech === n} className={tech === n ? 'on' : ''} onClick={() => setTech(n)}>{t('tech_' + n)}</button>)}</div>
      </div>
      {moves.length > 0 && (
        <div className="stack">
          <div><h2>{t('movesQ')}</h2><p className="muted small">{t('movesTap')}</p></div>
          <div className="list">
            {moves.map((m) => (
              <div key={m.ex} className="rate-move">
                <div className="row" style={{ gap: 12 }}>
                  <div className="figbox" style={{ width: 52, height: 52, flex: 'none' }}><Demo ex={EX[m.ex]} size={52} animate={false} thumb /></div>
                  <b className="grow">{L(EX[m.ex].name)}</b>
                  {[['hard', 'move_hard'], ['pain', 'move_pain']].map(([how, key]) => (
                    <button key={how} className={`pill ${flags[m.ex] === how ? 'on' : ''}`} aria-pressed={flags[m.ex] === how} onClick={() => flag(m.ex, how)}>{t(key)}</button>
                  ))}
                </div>
                {flags[m.ex] === 'pain' && (
                  <div className="stack" style={{ gap: 8 }} role="group" aria-label={t('painWhere')}>
                    <b>{t('painWhere')}</b>
                    <div className="pills">{['knees', 'back', 'shoulders', 'wrists', 'other'].map((part) => <button key={part} className={`pill ${parts[m.ex] === part ? 'on' : ''}`} aria-pressed={parts[m.ex] === part} onClick={() => setParts({ ...parts, [m.ex]: part })}>{t('part_' + part)}</button>)}</div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {hurt.length > 0 && <p className="note warn" role="status">{t('painNote')}</p>}
      <div className="spacer" />
      <div className="savebar">
        {!ready && <p className="small center">{missing ? t('painPick') : t('rateNeed')}</p>}
        <button className="btn lg" disabled={!ready} onClick={save}>{t('saveIt')}</button>
      </div>
    </div>
  )
}

// What the coach changed for the next workout, in plain words.
export function NextChanges({ fb }) {
  const { t, L } = useT()
  if (!fb) return null
  const lines = []
  if (fb.change > 0) lines.push([TrendingUp, t('next_more', { n: fb.change })])
  else if (fb.change < 0) lines.push([TrendingDown, t('next_less', { n: -fb.change })])
  else lines.push([Check, t('next_same')])
  if (fb.rest != null && fb.rest !== fb.restBefore) lines.push([Clock, t('next_rest', { n: fb.rest })])
  for (const x of fb.promoted || []) lines.push([TrendingUp, t('promotedTo', { x: L(EX[x.ex].name) })])
  for (const x of fb.amounts || []) lines.push([x.to > x.from ? TrendingUp : TrendingDown, t(EX[x.ex].type === 'time' ? 'next_setSec' : 'next_set', { x: L(EX[x.ex].name), a: x.from, b: x.to })])
  for (const x of fb.regressed || []) lines.push([TrendingDown, t('movedTo', { x: L(EX[x.ex].name) })])
  for (const x of fb.progress || []) lines.push([Trophy, t('ladderStep', { x: L(EX[x.ex].name), c: x.clean, n: x.need })])
  for (const x of fb.swapped || []) lines.push([Repeat, x.to ? t('next_swap', { x: L(EX[x.ex].name), y: L(EX[x.to].name), w: x.weeks }) : t('next_drop', { x: L(EX[x.ex].name), w: x.weeks })])
  for (const part of new Set((fb.swapped || []).map((x) => x.part).filter(Boolean))) lines.push([Repeat, t('next_avoid', { p: t('part_' + part) })])
  return (
    <ul className="changes">
      {lines.map(([Icon, text]) => <li key={text}><Icon size={20} aria-hidden="true" /> <span>{text}</span></li>)}
    </ul>
  )
}

// ---------------------------------------------------------------- Recap & share
export function Recap({ hid, nav }) {
  const { state } = useStore()
  const { t, L, lang } = useT()
  const [busy, setBusy] = useState(false)
  const p = activeProfile(state)
  const h = p.history.find((x) => x.id === hid) || p.history[p.history.length - 1]
  if (!h) return null
  const title = titleOf(h, t, L)
  const { fb } = h
  const { big, unit, label, sub, kind } = headline(h, p, t, L)
  const run = weekRun(p, h.date)
  const small = [
    [clock(h.seconds ?? h.minutes * 60), t('duration')],
    ...(unit === t('bigReps') ? [] : [[h.reps || 0, t('totalReps')]]),
    [`~${h.kcal}`, t('calories')],
  ]
  const share = async () => {
    setBusy(true)
    const ex = leadOf(h)
    try {
      await shareRecap({
        photo: `./demo/${ex}-${demoCount(ex) > 1 ? 1 : 0}.webp`,
        kicker: t(kind === 'start' ? 'shareStart' : kind === 'best' ? 'shareBest' : 'shareDone'),
        big, unit, title, line: [longDate(h.date, lang), !h.time ? `${h.minutes} ${t('min')}` : ''].filter(Boolean).join(' · '),
      }, t('shareCaption', { w: title, app: APP.name, url: APP.url }))
    } finally { setBusy(false) }
  }
  return (
    <div className="screen plain recap">
      {fb && (
        <div className="stack">
          <h1>{t('nextTime')}</h1>
          <p className="recap-msg">{t(fb.msg)}</p>
          <NextChanges fb={fb} />
          {fb.pain && <p className="note warn">{t('painNote')} {t('painClear')}</p>}
        </div>
      )}
      <div className="recap-card">
        <div className="recap-photo"><Demo ex={EX[leadOf(h)]} size={140} animate={false} thumb /></div>
        <div className="grow">
          <span className="muted small">{longDate(h.date, lang)}</span>
          <p className="recap-big"><b>{big}</b> {unit}</p>
          <p>{label}</p>
          {sub && <p className="muted small">{sub}</p>}
        </div>
        <div className="recap-small">{small.map(([v, l]) => <div key={l}><b>{v}</b><span>{l}</span></div>)}</div>
        {run >= 2 && <p className="recap-run"><Flame size={18} /> {t('weeksRow', { n: run })}</p>}
      </div>
      <div className="spacer" />
      {h.rpe
        ? <button className="btn wa" disabled={busy} onClick={share}><Share2 size={20} /> {t('shareStatus')}</button>
        : <button className="btn" onClick={() => nav.swap('calibrate', { hid: h.id })}>{t('rateNow')}</button>}
      <button className="btn ghost" onClick={nav.back}>{t('done')}</button>
    </div>
  )
}
