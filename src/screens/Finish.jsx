import { useEffect, useState } from 'react'
import { Check, Flame, Clock, Share2, Trophy, TrendingUp, TrendingDown, Repeat } from 'lucide-react'
import { useStore, activeProfile } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { EX } from '../data/exercises.js'
import { applyFeedback } from '../lib/plan.js'
import { shareRecap } from '../lib/share.js'
import { recordKind, gainOf, weekRun } from '../lib/result.js'
import { buzz, demoCount } from '../lib/media.js'
import { longDate } from '../lib/dates.js'
import { APP } from '../config.js'
import Confetti from '../components/Confetti.jsx'
import { Demo, clock } from './Session.jsx'

// ---------------------------------------------------------------- After a workout
export const titleOf = (h, t, L) => `${L(h.title)}${h.split ? ` · ${t('split_' + h.split)}` : ''}`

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
      <button className="btn lg" onClick={() => nav.swap('calibrate', { hid }, 'deeper')}>{t('continue')}</button>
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
    nav.swap('recap', { hid }, 'deeper')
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
        : <button className="btn" onClick={() => nav.swap('calibrate', { hid: h.id }, 'deeper')}>{t('rateNow')}</button>}
      <button className="btn ghost" onClick={nav.back}>{t('done')}</button>
    </div>
  )
}
