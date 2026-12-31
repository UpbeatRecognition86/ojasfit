import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronRight, Flame, Repeat, X } from 'lucide-react'
import { useStore, activeProfile } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { TIPS } from '../lib/i18n/home.js'
import { JOURNEYS, JMAP, DRILLS, phaseOf } from '../data/journeys.js'
import { EX } from '../data/exercises.js'
import { buildSession, totalSessions, daysPerWeek, contextFor, resolve } from '../lib/plan.js'
import { planWeek, plusDays } from '../lib/week.js'
import { coachSay, changesAfter } from '../lib/coach.js'
import { stepTimes } from '../lib/pace.js'
import { weekRun } from '../lib/result.js'
import { readLive, clearLive, reopen } from '../lib/live.js'
import { asDate, weekday, shortDate, longDate, dowOf } from '../lib/dates.js'
import { calm, clipSrc, demoCount } from '../lib/media.js'
import { keepPhotos } from '../lib/offline.js'
import { prime } from '../lib/sound.js'
import { Demo, ExerciseSheet, clock, getPlayer, linesFor } from './Session.jsx'
import { AdaptSheet, todayAdapt, adaptCount, shortName } from './Adapt.jsx'
import { titleOf } from './Finish.jsx'
import { PhaseBar } from './Journeys.jsx'

// The move that stands for a workout: the first one of its main block.
const leadMove = (ses) => (ses.steps.find((x) => x.section === 'core' && (x.block || 1) === 1) || ses.steps[0]).ex
const leadOf = (h) => { const list = (h.moves || []).filter((m) => demoCount(m.ex) > 0); return (list.find((m) => h.trees?.includes(m.tree)) || list[0])?.ex || 'squat' }
const photoOf = (id) => `./demo/${id}-${demoCount(id) > 1 ? 1 : 0}.webp`
const idle = (fn) => (window.requestIdleCallback || setTimeout)(fn)

// ---------------------------------------------------------------- Small parts
// What is under a change of the page glides to its new place; what is new fades in (home.css).
function useGlide(what) {
  const box = useRef(null)
  const tops = useRef(null)
  useLayoutEffect(() => {
    const now = new Map([...(box.current?.querySelectorAll('[data-glide]') || [])].map((el) => [el.dataset.glide, el]))
    const was = tops.current
    tops.current = new Map([...now].map(([k, el]) => [k, el.offsetTop]))
    if (!was || calm()) return
    for (const [k, el] of now) {
      const d = was.has(k) ? was.get(k) - el.offsetTop : 0
      if (d && el.animate) el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)' })
    }
  }, [what])
  return box
}

// A number that counts to its new value.
function Count({ n }) {
  const [shown, setShown] = useState(n)
  const from = useRef(n)
  useEffect(() => {
    const a = from.current
    from.current = n
    if (a === n || calm()) { setShown(n); return }
    const t0 = performance.now()
    let id
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 400)
      setShown(Math.round(a + (n - a) * (1 - (1 - k) ** 2)))
      if (k < 1) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [n])
  return shown
}

// "2 of 5 this week", one bar for each session of it. When the rest of the week has no room for all of
// them it says how many do fit.
function WeekLine({ week, run }) {
  const { t } = useT()
  const { done, todo, goal } = week
  const all = done + todo
  const text = done > goal ? t('weekOver', { n: done, g: goal })
    : all >= goal ? t('weekLine', { n: done, g: goal })
      : !todo ? t('weekHas', { n: done })
        : !done ? t(todo === 1 ? 'weekRoom1' : 'weekRoom', { m: todo })
          : t('weekMore', { n: done, m: todo })
  return (
    <>
      <span className="weekbars" aria-hidden="true">{Array.from({ length: all && all < goal ? all : Math.max(goal, done) }, (_, k) => <i key={k} className={k < done ? 'on' : ''} />)}</span>
      <b className="grow">{text}</b>
      {run >= 2 && <span className="weekrun" role="img" aria-label={t('weeksRow', { n: run })}><Flame size={17} aria-hidden="true" /> {run}</span>}
    </>
  )
}

// Two weeks back and one ahead, seven days in view; today rests in the third place.
function DayStrip({ days, today, sel, onSel }) {
  const { t, lang } = useT()
  const box = useRef(null)
  const at = days.findIndex((d) => d.date === sel)
  const base = days.findIndex((d) => d.date === today)
  const once = useRef(false)
  useLayoutEffect(() => {
    const el = box.current
    const cell = el.clientWidth / 7
    // Today in its place; any other day at least one day away from the edge.
    let to = el.scrollLeft
    if (!once.current || at === base) to = (base - 2) * cell
    else if ((at - 1) * cell < to) to = (at - 1) * cell
    else if ((at + 2) * cell > to + el.clientWidth) to = (at + 2) * cell - el.clientWidth
    el.scrollTo({ left: to, behavior: once.current && !calm() ? 'smooth' : 'instant' })
    once.current = true
  }, [at, base])
  return (
    <div className="daystrip" ref={box} role="group" aria-label={t('weekDays')}>
      <div className="days" style={{ '--n': days.length, '--at': at }}>
        <span className="daytile" aria-hidden="true" />
        {days.map((d) => {
          const now = d.date === today
          const mark = d.kind === 'done' ? 'done' : now && d.kind === 'session' ? 'now' : d.kind
          return (
            <button key={d.date} className={`daycell ${d.date === sel ? 'on' : ''} ${now ? 'today' : ''} ${dowOf(d.date) === 0 ? 'mon' : ''}`} aria-pressed={d.date === sel} aria-current={now ? 'date' : undefined}
              aria-label={`${now ? t('todayShort') + ', ' : ''}${longDate(d.date, lang)}, ${t(d.kind === 'rest' && d.date < today ? 'day_free' : 'day_' + d.kind)}`} onClick={() => onSel(d.date)}>
              <span className={`mark ${mark}`} aria-hidden="true">{d.kind === 'done' ? <Check size={17} strokeWidth={3.2} /> : <i />}</span>
              <span className="dayname">{now ? t('todayShort') : d.date === sel ? shortDate(d.date, lang) : weekday(d.date, lang, 'short')}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- The parts of a workout
const amountOf = (s) => (s.type === 'emom' ? s.reps ?? s.hold : s.amount)
const inSeconds = (s) => (s.type === 'emom' ? s.reps == null : s.type === 'time')
// Each move once, with its range of reps when a drill climbs.
function movesOf(steps) {
  const rows = new Map()
  for (const s of steps) {
    const r = rows.get(s.ex)
    if (!r) rows.set(s.ex, { ex: s.ex, swapped: s.swapped, sec: inSeconds(s), lo: amountOf(s), hi: amountOf(s) })
    else { r.lo = Math.min(r.lo, amountOf(s)); r.hi = Math.max(r.hi, amountOf(s)) }
  }
  return [...rows.values()]
}

function blocksOf(ses, t, L) {
  const times = stepTimes(ses.steps, ses.tempo)
  const part = (key, name, test) => {
    const steps = ses.steps.filter((s) => !s.off && test(s))
    if (!steps.length) return null
    const sec = ses.steps.reduce((a, s, i) => a + (steps.includes(s) ? times[i] : 0), 0) 
    return { key, name, moves: movesOf(steps), min: Math.max(1, Math.round((key === 'core' && ses.cap ? ses.cap : sec) / 60)), rounds: steps[0].rounds || 1 }
  }
  const drill = ses.drill && DRILLS[ses.drill.id]
  return [
    part('warm', t('warm'), (s) => s.section === 'warm'),
    part('skill', t('skill'), (s) => s.section === 'skill'),
    part('drill', drill ? `${t('drill')}: ${L(drill.name)}` : t('drill'), (s) => s.section === 'drill'),
    part('core', t('core'), (s) => s.section === 'core' && (s.block || 1) === 1),
    part('extra', t('extra'), (s) => s.section === 'core' && s.block > 1),
    part('cool', t('cool'), (s) => s.section === 'cool'),
  ].filter(Boolean)
}

// How the main block is done, in plain words.
function howWords(ses, rounds, t) {
  const m = Math.round(ses.cap / 60)
  if (ses.format === 'fortime' && rounds === 1) return t('how_fortime1')
  return t('how_' + ses.format, { n: rounds, r: ses.rest, m })
}

function Tiles({ moves, marks = {}, onOpen }) {
  const { t, L } = useT()
  return (
    <div className="tiles">
      {moves.map((m) => {
        const mark = marks[m.ex]
        const amount = m.lo == null ? null : t(m.sec ? 'amtSec' : 'amtReps', { n: m.hi > m.lo ? `${m.lo}–${m.hi}` : m.lo })
        return (
          <button className="tile" key={m.ex} onClick={() => onOpen(EX[m.ex])}>
            <span className="tile-pic"><Demo ex={EX[m.ex]} size={100} animate={false} thumb />
              {m.swapped && <span className="tile-swap" role="img" aria-label={t('tileSwap')}><Repeat size={14} strokeWidth={2.6} /></span>}
            </span>
            {amount && <b>{amount}{mark && <em className={mark.up ? 'up' : ''}>{mark.text}</em>}</b>}
            {!amount && mark && <b><em className="up">{mark.text}</em></b>}
            <span>{L(EX[m.ex].name)}</span>
          </button>
        )
      })}
    </div>
  )
}

// The workout in rows that fold; the main part is open. Only what is below a row moves.
function Blocks({ ses, marks, first = null, onOpen }) {
  const { t, L } = useT()
  const [open, setOpen] = useState({ core: true })
  const all = blocksOf(ses, t, L)
  const blocks = first ? [...all.filter((b) => b.key === first), ...all.filter((b) => b.key !== first)] : all
  const box = useGlide(JSON.stringify([open, blocks.map((b) => [b.key, b.moves.length])]))
  return (
    <div className="blocks" ref={box}>
      {blocks.map((b) => (
        <section className="block" key={b.key} data-glide={b.key}>
          <h2>
            <button className="blockrow" aria-expanded={!!open[b.key]} onClick={() => setOpen((o) => ({ ...o, [b.key]: !o[b.key] }))}>
              <span className="grow">{b.name}</span>
              <span className="blockfacts">{b.key === 'core' && !ses.cap ? `${b.min} ${t('min')} · ${b.rounds === 1 ? t('round1') : t('roundsN', { n: b.rounds })}` : t(b.moves.length === 1 ? 'blockMove1' : 'blockMoves', { m: b.min, n: b.moves.length })}</span>
              <ChevronDown size={20} aria-hidden="true" />
            </button>
          </h2>
          {open[b.key] && (
            <div className="blockin">
              {b.key === 'core' && <p className="muted">{howWords(ses, b.rounds, t)}</p>}
              {b.key === 'drill' && <p className="muted">{L(DRILLS[ses.drill.id].about)}</p>}
              <Tiles moves={b.moves} marks={b.key === 'core' || b.key === 'extra' ? marks : {}} onOpen={onOpen} />
            </div>
          )}
        </section>
      ))}
      <div className="blockend" data-glide="end" />
    </div>
  )
}

// One line: length, the parts of the body it works most, and what it needs. What has no room is left out.
function Facts({ ses }) {
  const { t } = useT()
  const count = {}
  for (const s of ses.steps) if (s.section === 'core' && s.block === 1) { const { area } = EX[s.ex]; if (area !== 'mobility') count[area] = (count[area] || 0) + 1 }
  const areas = Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 2)
  const need = (what) => ses.steps.some((s) => s.section !== 'warm' && EX[s.ex].equip === what)
  return (
    <p className="facts">
      <span><Count n={ses.minutes} /> {t('min')}</span>
      {areas.length > 0 && <span>{areas.map((a) => t('area_' + a)).join(', ')}</span>}
      {need('chair') ? <span>{t('needs_chair')}</span> : need('wall') ? <span>{t('needs_wall')}</span> : !ses.steps.some((s) => EX[s.ex].wide) && <span>{t('matSpace')}</span>}
    </p>
  )
}

// The changes after a workout, as rows: picture, name, old number and new number.
function Changes({ list }) {
  const { t, L } = useT()
  const name = (id) => L(EX[id].name)
  return (
    <ul className="difflist">
      {list.map((c, k) => {
        const pic = c.to_id || c.id
        const num = ['reps', 'hold', 'rounds', 'rest'].includes(c.kind)
        const alone = c.kind === 'rounds' || c.kind === 'rest'
        return (
          <li key={k}>
            {pic && !alone ? <span className="diffpic"><Demo ex={EX[pic]} size={56} animate={false} thumb /></span> : null}
            <span className="grow">
              <b>{alone ? t('row_' + c.kind) : name(pic)}</b>
              {!alone && <span className="muted">{c.kind === 'swap' ? (c.won ? t('row_won') : t('row_swap', { x: name(c.id) })) : t('row_' + c.kind)}</span>}
            </span>
            {num && <span className="diffnum"><s>{c.from}</s> <b className={(c.kind === 'rest' ? c.to < c.from : c.to > c.from) ? 'up' : ''}>{c.to}</b></span>}
          </li>
        )
      })}
    </ul>
  )
}

// Easy stretches for a day of rest, chosen after what was trained last.
const STRETCH = {
  legs: ['forward_fold', 'child_pose', 'downdog', 'cat_cow', 'side_bend', 'breathing'],
  push: ['overhead_stretch', 'cobra', 'child_pose', 'cat_cow', 'side_bend', 'breathing'],
  other: ['cat_cow', 'child_pose', 'cobra', 'side_bend', 'overhead_stretch', 'breathing'],
}
function stretchesFor(p, last) {
  const ctx = contextFor(p)
  const area = last ? EX[leadOf(last)].area : 'other'
  const ids = (STRETCH[area] || STRETCH.other).map((id) => resolve(id, ctx)).filter((id, k, all) => id && all.indexOf(id) === k)
  return ids.map((id) => ({ ex: id, sec: true, lo: EX[id].base, hi: EX[id].base }))
}

// ---------------------------------------------------------------- Home
// One page for the day: what the coach says, the workout itself, and one button that starts it.
export function Home({ nav, today }) {
  const { state } = useStore()
  const p = activeProfile(state)
  return <Page key={p.id + today} nav={nav} today={today} p={p} />
}

function Page({ nav, today, p }) {
  const { state, update } = useStore()
  const { t, L, lang } = useT()
  const [sel, setSel] = useState(today)
  const [adapting, setAdapting] = useState(false)
  const [open, setOpen] = useState(null)
  const j = JMAP[p.journeyId] || JOURNEYS[0]
  const total = totalSessions(j, p)
  const idx = Math.min(p.progress[j.id] || 0, total)
  const adapt = todayAdapt(p)
  const week = useMemo(() => planWeek(p, today, { idx, left: total - idx }), [p, today, idx, total])
  const day = week.days.find((d) => d.date === sel) || week.days.find((d) => d.date === today)
  const isToday = day.date === today
  const last = p.history[p.history.length - 1]

  // Built once each; a new profile (a rating, a setting) builds them again.
  const built = useMemo(() => new Map(), [p, j]) // eslint-disable-line react-hooks/exhaustive-deps
  const sessionOf = (i, date, changes = {}) => {
    const key = `${i} ${date} ${JSON.stringify(changes)}`
    if (!built.has(key)) built.set(key, buildSession(j, i, p, changes, { date }))
    return built.get(key)
  }
  const plannedToday = week.days.find((d) => d.date === today && d.kind === 'session')
  const forToday = plannedToday ? sessionOf(plannedToday.idx, today, adapt) : null
  const [dropped, setDropped] = useState(0)
  const live = useMemo(() => readLive(p, today), [p, today, dropped]) // eslint-disable-line react-hooks/exhaustive-deps
  const carryOn = isToday && live
  const ses = carryOn ? live.session : day.kind === 'session' ? (isToday ? forToday : sessionOf(day.idx, day.date)) : null
  const coming = week.next && sessionOf(week.next.idx, week.next.date)

  const say = coachSay({
    p, today, day, week, session: ses, adapt: isToday ? adapt : null, usual: isToday && plannedToday ? sessionOf(plannedToday.idx, today) : null,
    live: carryOn ? live.session.steps[live.pos.i].ex : null, nextTitle: coming?.title, benchAgain: j.weeks,
  })
  const word = (v) => (v?.ex ? shortName(L(EX[v.ex].name)) : v?.title ? L(v.title) : v?.day ? weekday(v.day, lang) : v)
  const sentences = say.map(({ key, vars }) => t(key, vars && Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, word(v)]))))

  // What today's workout needs goes onto the phone while the page is read: Start then starts at once.
  const next = carryOn ? live.session : forToday
  const speaks = state.settings.coach !== 'off' || state.settings.sound
  useEffect(() => {
    if (!next) return
    const id = setTimeout(() => idle(() => {
      getPlayer().catch(() => {})
      keepPhotos(next.steps.map((s) => s.ex), true)
      const first = next.steps[live?.pos.i || 0]?.ex
      if (first) { new Image().src = `./demo/${first}-0.webp`; clipSrc(first) }
      if (speaks) prime(lang, linesFor(next))
    }), 700)
    return () => clearTimeout(id)
  }, [next, lang, speaks]) // eslint-disable-line react-hooks/exhaustive-deps
  // The large pictures of the days ahead, so that changing the day shows them at once.
  useEffect(() => {
    if (navigator.connection?.saveData) return
    const id = setTimeout(() => idle(() => { for (const d of week.days) if (d.date > today && d.kind === 'session') new Image().src = photoOf(leadMove(sessionOf(d.idx, d.date))) }), 1500)
    return () => clearTimeout(id)
  }, [week]) // eslint-disable-line react-hooks/exhaustive-deps

  // The strip stays at the top; once the page is under way it gets a line below it.
  const top = useRef(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting))
    io.observe(top.current)
    return () => io.disconnect()
  }, [])
  const pick = (date) => {
    if (date === sel) return
    setSel(date)
    // From further down, the new day begins at its top, with the strip where it was.
    const from = top.current.getBoundingClientRect().bottom
    if (from < 0) window.scrollTo(0, window.scrollY + from)
  }
  // A swipe on the page goes one day on or back.
  const touch = useRef(null)
  const swipe = {
    onTouchStart: (e) => { touch.current = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null },
    onTouchEnd: (e) => {
      if (!touch.current) return
      const dx = e.changedTouches[0].clientX - touch.current[0]
      const dy = e.changedTouches[0].clientY - touch.current[1]
      if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return
      const to = week.days[week.days.indexOf(day) + (dx < 0 ? 1 : -1)]
      if (to) pick(to.date)
    },
  }

  const marks = {}
  if (isToday && ses && !carryOn) for (const c of changesAfter(last, ses)) {
    if ((c.kind === 'reps' || c.kind === 'hold') && !marks[c.id]) marks[c.id] = { text: c.to > c.from ? `+${c.to - c.from}` : `−${c.from - c.to}`, up: c.to > c.from }
    if (c.kind === 'swap' && c.won) marks[c.to_id] = { text: t('tileNew'), up: true }
  }
  const nameOf = (s) => `${L(s.title)}${s.peakId && !s.benchmark ? ` · ${t('split_' + s.split)}` : ''}`
  const early = () => nav.go('session', { jid: j.id, idx })
  const n = adaptCount(adapt)
  const entry = day.kind === 'done' ? day.entries[day.entries.length - 1] : null
  const lead = ses ? (carryOn ? live.session.steps[live.pos.i].ex : leadMove(ses)) : entry ? leadOf(entry) : day.kind === 'end' ? 'overhead_stretch' : stretchesFor(p, null)[isToday ? 1 : 0]?.ex || 'breathing'
  const kicker = carryOn && !live.route.jid ? null : ses ? (idx === 0 && !last ? `${L(j.name)} · ${t('dayN', { n: 1 })}` : t('ofTotal', { j: L(j.name), n: (carryOn ? live.route.idx : day.idx) + 1, t: total })) : null
  const [dockKind, dock] = (() => {
    if (carryOn) return ['main', <button key="resume" className="btn" onClick={() => nav.resume(reopen(live))}>{t('resumeBtn')}</button>]
    if (day.kind === 'session' && isToday) return ['main', <Fixed key="start" n={n} adapt={adapt} onChange={() => setAdapting(true)} onUndo={() => update((s) => { activeProfile(s).adapt = null })} onStart={() => nav.train({ jid: j.id, idx })} />]
    if (day.kind === 'session' && day.idx === idx) return ['quiet', <button key="early" className="btn ghost" onClick={early}>{t('doToday')}</button>]
    if (day.kind === 'rest' && isToday && idx < total) return ['quiet', <button key="anyway" className="btn ghost" onClick={early}>{t('trainAnyway')}</button>]
    if (day.kind === 'rest' && day.date < today) return ['quiet', <button key="back" className="btn ghost" onClick={() => pick(today)}>{t('backToday')}</button>]
    if (day.kind === 'end' && isToday) return ['main', <button key="end" className="btn" onClick={() => nav.tab('journeys')}>{t('chooseJourney')}</button>]
    if (entry) return !entry.rpe && isToday ? ['main', <button key="rate" className="btn" onClick={() => nav.go('calibrate', { hid: entry.id })}>{t('rateNow')}</button>] : ['quiet', <button key="recap" className="btn ghost" onClick={() => nav.go('recap', { hid: entry.id })}>{t('seeRecap')}</button>]
    return [null, null]
  })()

  const place = Math.min(j.weeks - 1, Math.floor(idx / daysPerWeek(j, p)))
  const phase = phaseOf(place, j.weeks)
  return (
    <div className={`screen home ${dock ? 'docked' : ''}`}>
      <header className="hometop" ref={top}>
        <WeekLine week={week} run={weekRun(p, today)} />
        <button className="face" onClick={() => nav.tab('profile')} aria-label={t('tab_profile')}><span>{p.name[0]?.toUpperCase()}</span></button>
      </header>
      <div className={`daybar ${stuck ? 'stuck' : ''}`}><DayStrip days={week.days} today={today} sel={day.date} onSel={pick} /></div>

      <main className="dayview" {...swipe}>
        <div className="stage">
          <p className="say" key={'say' + day.date + n}>{sentences.map((s, k) => <span key={k}>{s}{k < sentences.length - 1 ? '\u00a0' : ''}</span>)}</p>
          <div className="stagepic"><div className="fadein" key={day.date + lead}><Demo ex={EX[lead]} size={300} animate={false} /></div></div>
        </div>
        <div className="dayin" key={day.date}>
          {ses && (
            <>
              <div className="dayhead">
                {kicker && <p className="kicker">{kicker}</p>}
                <h1>{nameOf(ses)}</h1>
                <Facts ses={ses} />
              </div>
              <Blocks ses={ses} marks={marks} first={isToday ? null : 'core'} onOpen={setOpen} />
              {carryOn && <button className="textbtn" onClick={() => { clearLive(p.id); setDropped((x) => x + 1) }}>{t('resumeDrop')}</button>}
            </>
          )}
          {!ses && day.kind === 'rest' && (day.date < today
            ? <div className="dayhead"><h1>{t('freeDay')}</h1><p className="facts">{longDate(day.date, lang)}</p></div>
            : <Rest p={p} day={day} today={today} last={last} onOpen={setOpen} />)}
          {!ses && day.kind === 'end' && <div className="dayhead"><h1>{t(isToday ? 'journeyDone' : 'journeyEnds')}</h1><p className="facts">{isToday ? t('journeyDoneSub') : L(j.name)}</p></div>}
          {day.kind === 'done' && <Trained p={p} day={day} today={today} week={week} coming={coming} forToday={forToday} nav={nav} onOpen={setOpen} />}
        </div>
        <button className="card tap homejourney" onClick={() => nav.go('journey', { jid: j.id })}>
          <div className="row between"><b>{L(j.name)}</b><ChevronRight size={18} className="muted" /></div>
          <div className="muted small">{t('weekOf', { w: place + 1, t: j.weeks })} · {t('phase_' + phase.key)}{idx > 0 && ` · ${t('pctDone', { n: Math.round((idx / total) * 100) })}`}</div>
          <PhaseBar j={j} week={idx >= total ? j.weeks : place} />
        </button>
      </main>

      {dock && <div className={`float-dock ${dockKind}`}>{dock}</div>}
      {open && <ExerciseSheet ex={open} onClose={() => setOpen(null)} />}
      {adapting && plannedToday && <AdaptSheet canShorten={forToday.canShorten} build={(a) => sessionOf(plannedToday.idx, today, a)} onClose={() => setAdapting(false)} />}
    </div>
  )
}

// Change and Start, always in the same place. Once something is changed the left one says what, with a
// cross that brings the full workout back.
function Fixed({ n, adapt, onChange, onUndo, onStart }) {
  const { t } = useT()
  const tags = [adapt.time && t('time_' + adapt.time), adapt.quiet && t('tag_quiet'), adapt.tight && t('tag_tight'), adapt.sore?.length && t('tag_sore')].filter(Boolean)
  return (
    <>
      {n ? (
        <div className="changed">
          <button onClick={onChange} aria-label={`${t('adapted')}: ${tags.join(', ')}. ${t('change')}`}>{n > 2 ? t('tag_n', { n }) : tags.join(' · ')}</button>
          <button className="undo" onClick={onUndo} aria-label={t('adaptUndo')}><X size={20} strokeWidth={2.6} /></button>
        </div>
      ) : <button className="btn ghost" onClick={onChange}>{t('change')}</button>}
      <button className="btn go" onClick={onStart}>{t('start')}</button>
    </>
  )
}

function Rest({ p, day, today, last, onOpen }) {
  const { t, L } = useT()
  const now = day.date === today
  const list = stretchesFor(p, last)
  const min = Math.ceil(list.reduce((a, m) => a + m.lo + 5, 0) / 60)
  return (
    <>
      <div className="dayhead">
        <h1>{t('restDay')}</h1>
        <p className="restwhy">{now && last?.date === plusDays(today, -1) ? t('restFor', { w: L(last.title) }) : t('restSub')}</p>
      </div>
      <section className="loosen">
        <h2>{t('loosen')}</h2>
        <p className="muted">{t('loosenSub', { m: min })}</p>
        <Tiles moves={list} onOpen={onOpen} />
      </section>
      <p className="tip">{L(TIPS[asDate(day.date).getDate() % TIPS.length])}</p>
    </>
  )
}

function Trained({ p, day, today, week, coming, forToday, nav, onOpen }) {
  const { t, L, lang } = useT()
  const last = p.history[p.history.length - 1]
  return [...day.entries].reverse().map((h, k) => {
    // The workout after this one: only what it really contains is shown. Older ones show what was noted.
    const latest = h.id === last.id
    const after = forToday || coming
    const list = changesAfter(h, latest ? after : null).slice(0, 4)
    const on = latest ? (forToday ? today : week.next?.date) : null
    const same = latest && h.rpe && Array.isArray(h.diff) && !h.diff.length
    const moves = (h.moves || []).filter((m) => EX[m.ex]).map((m) => ({ ex: m.ex, sec: EX[m.ex].type === 'time', lo: h.done?.[m.ex] ?? null, hi: h.done?.[m.ex] ?? null }))
    return (
      <section className="trained" key={h.id}>
        <div className="dayhead">
          <p className="kicker">{longDate(h.date, lang)}</p>
          {k === 0 ? <h1>{titleOf(h, t, L)}</h1> : <h2 className="again">{titleOf(h, t, L)}</h2>}
        </div>
        <dl className="numbers">
          <div><dd>{clock(h.time || h.seconds || h.minutes * 60)}</dd><dt>{h.time ? t('time') : t('duration')}</dt></div>
          <div><dd>{h.loops != null ? h.loops : h.reps || 0}</dd><dt>{h.loops != null ? t('roundsLbl') : t('totalReps')}</dt></div>
          <div><dd>~{h.kcal}</dd><dt>{t('calories')}</dt></div>
        </dl>
        {(list.length > 0 || same) && (
          <div className="after">
            <h2>{!latest ? t('changesWere') : on && on !== today ? t('changesOn', { d: weekday(on, lang) }) : t('changesNext')}</h2>
            {list.length > 0 ? <Changes list={list} /> : <p className="muted">{t('sameNext')}</p>}
          </div>
        )}
        {moves.length > 0 && <div className="after"><h2>{t('whatYouDid')}</h2><Tiles moves={moves} onOpen={onOpen} /></div>}
        {k > 0 && <button className="btn ghost" onClick={() => nav.go(h.rpe || day.date !== today ? 'recap' : 'calibrate', { hid: h.id })}>{t(h.rpe || day.date !== today ? 'seeRecap' : 'rateNow')}</button>}
      </section>
    )
  })
}
