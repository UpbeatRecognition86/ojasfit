import { useState } from 'react'
import { ArrowLeft, Play, Check, ChevronRight, Lock } from 'lucide-react'
import { useStore, activeProfile } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { JOURNEYS, JMAP, DRILLS, phaseOf, recommend } from '../data/journeys.js'
import { TREES } from '../data/exercises.js'
import { buildSession, totalSessions, daysPerWeek } from '../lib/plan.js'
import Glyph from '../components/Glyph.jsx'

export function PhaseBar({ j, week }) {
  return <div className="phases">{Array.from({ length: j.weeks }, (_, w) => <i key={w} className={w < week ? 'done' : w === week ? 'now' : ''} />)}</div>
}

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
