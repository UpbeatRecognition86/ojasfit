import { useEffect, useState, useRef, useMemo } from 'react'
import { Play, Flame, Clock, ChevronRight, Sparkles, SlidersHorizontal, Trophy, Repeat, Moon, CheckCircle2 } from 'lucide-react'
import { useStore, activeProfile, stats, addDays } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { TIPS } from '../lib/i18n/home.js'
import { JOURNEYS, JMAP, phaseOf } from '../data/journeys.js'
import { EX } from '../data/exercises.js'
import { buildSession, totalSessions, daysPerWeek, mainMoves, TRAIN_DAYS } from '../lib/plan.js'
import { coachMessage } from '../lib/coach.js'
import { weekRun } from '../lib/result.js'
import { readLive, clearLive, reopen } from '../lib/live.js'
import { asDate, weekday, dowOf } from '../lib/dates.js'
import { Demo, coreSize, clock } from './Session.jsx'
import { AdaptSheet, todayAdapt, adaptCount } from './Adapt.jsx'
import { titleOf, NextChanges } from './Finish.jsx'
import { PhaseBar } from './Journeys.jsx'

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
