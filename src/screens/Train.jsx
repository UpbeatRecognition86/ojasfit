import { useState } from 'react'
import { Check, ChevronRight, ChevronDown, Search } from 'lucide-react'
import { useStore, activeProfile } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { JOURNEYS, JMAP, PEAKS, DRILLS, SPLITS, pbKey } from '../data/journeys.js'
import { EXERCISES, EX, TREES, LADDER_CLEAN } from '../data/exercises.js'
import { ladderStatus } from '../lib/plan.js'
import { shortDate } from '../lib/dates.js'
import Glyph from '../components/Glyph.jsx'
import { ExerciseSheet, Demo, clock } from './Session.jsx'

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
