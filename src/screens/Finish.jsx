import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronRight, Flame, Medal, Mountain, Repeat, Share2, TrendingDown, TrendingUp, Trophy, X } from 'lucide-react'
import { useStore, activeProfile, badges, rank, dayStr } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { EX, TREES } from '../data/exercises.js'
import { JMAP, PMAP } from '../data/journeys.js'
import { mainMoves, totalSessions } from '../lib/plan.js'
import { rateWorkout, changesNow, campAdvice } from '../lib/nextdiff.js'
import { shareRecap } from '../lib/share.js'
import { recordKind, gainOf, weekRun, weekOf, compareLast, leadMove, beforeLast, SHARES, settle, vague } from '../lib/result.js'
import { buzz, calm, demoCount } from '../lib/media.js'
import { longDate } from '../lib/dates.js'
import { move } from '../lib/move.js'
import { useBackLayer } from '../lib/back.js'
import { APP } from '../config.js'
import Confetti from '../components/Confetti.jsx'
import Sheet from '../components/Sheet.jsx'
import { Demo, clock } from './Session.jsx'

// ---------------------------------------------------------------- After a workout
export const titleOf = (h, t, L) => `${L(h.title)}${h.split ? ` · ${t('split_' + h.split)}` : ''}`

// The one number that sums it up: the Peak time, the rounds, the reps or the minutes.
function headline(h, p, t, L) {
  const w = titleOf(h, t, L)
  const kind = recordKind(p, h)
  if (h.time) return { n: h.time, show: clock, unit: '', label: kind === 'start' ? t('startTime', { w }) : kind === 'best' ? t('newBest', { w }) : w, sub: kind === 'start' ? t('startTimeSub') : kind === 'best' ? t('fasterBy', { n: gainOf(p, h) }) : '', kind }
  const sub = h.noTime ? t(h.noTime === 'break' ? 'noTimeBreak' : 'noTimeSkip') : ''
  if (h.loops > 0) return { n: h.loops, show: String, unit: t('bigRounds'), label: w, sub, kind }
  if (h.reps > 0) return { n: h.reps, show: String, unit: t('bigReps'), label: w, sub, kind }
  return { n: h.minutes, show: String, unit: t('bigMin'), label: w, sub, kind }
}
export const leadOf = (h) => leadMove(h, (ex) => demoCount(ex) > 0) || 'squat'

// What the workout added to: one true line about the last time, the week, the journey, a badge.
function gains(p, h, t, L) {
  const w = L(h.title)
  const c = h.time ? null : compareLast(p, h)
  const compare = c && (c.kind === 'first' ? t('fin_first', { w: titleOf(h, t, L) }) : c.kind === 'more' ? t('fin_more', { n: c.n }) : c.kind === 'same' ? t('fin_same') : t('fin_count', { w, n: c.n }))
  const was = beforeLast(p, h)
  const had = badges(was).filter((b) => b.got).map((b) => b.id)
  const badge = badges(p).find((b) => b.got && !had.includes(b.id))
  const r = rank(p.points)
  const prize = r.index > rank(was.points).index ? t('fin_rank', { x: L(r) }) : badge ? t('fin_badge', { x: L(badge) }) : null
  const j = JMAP[h.jid]
  const total = j ? totalSessions(j, p) : 0
  return { compare, prize, week: weekOf(p, h), journey: j && h.idx < total ? { name: L(j.name), n: h.idx + 1, g: total } : null }
}

function CountUp({ to, show, now }) {
  const [n, setN] = useState(0)
  const done = now || calm()
  useEffect(() => {
    if (done) return
    let raf
    const t0 = performance.now() + 400
    const tick = (at) => {
      const k = Math.min(1, Math.max(0, (at - t0) / 900))
      setN(Math.round(to * (1 - (1 - k) ** 3)))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [to, done])
  // The full number holds the width, and is what a screen reader reads.
  return <b className="count" aria-label={show(to)}><i aria-hidden="true">{show(to)}</i><span aria-hidden="true">{show(done ? to : n)}</span></b>
}

// ---------------------------------------------------------------- Rating: one question on a page
const PARTS = ['knees', 'back', 'shoulders', 'wrists', 'other']

function Effort({ value, onPick }) {
  const { t } = useT()
  const [n, setN] = useState(0)
  const on = n || value
  // The answer stays long enough to be read, then the next question comes.
  useEffect(() => { if (!n) return; const id = setTimeout(() => onPick(n), 600); return () => clearTimeout(id) }, [n]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="effort" role="radiogroup" aria-label={t('effortQ')}>
      <h2>{t('effortQ')}</h2>
      <p className="five-say" aria-live="polite">{on ? <span><b>{t('rpe_' + on)}</b> · {t(`rpe_${on}d`)}</span> : <><span>{t('fin_easyEnd')}</span><span>{t('fin_hardEnd')}</span></>}</p>
      <div className="five">
        {[1, 2, 3, 4, 5].map((k) => <button key={k} role="radio" aria-checked={on === k} aria-label={`${k}, ${t('rpe_' + k)}`} className={on === k ? 'on' : ''} onClick={() => setN(k)}>{k}</button>)}
      </div>
    </div>
  )
}

const OnBack = ({ back }) => { useBackLayer(back); return null }

// The steps after "how hard was it": form, with pain or a move that was too hard one tap away; then, when
// a move was earned, its own page; then what changes.
function useRating(hid, nav) {
  const { state, update } = useStore()
  const [part, setShare] = useState(null) // how much of it was done, when that is asked (Sure)
  const said = useRef(null)
  // Kept on the workout at once, in case the app is closed here; taken into its numbers when it is rated
  // or the page is left, whichever way that happens.
  const setPart = (share) => {
    said.current = share
    setShare(share)
    update((s) => { const x = activeProfile(s).history.find((y) => y.id === hid); if (x?.doubt) x.doubt.share = share })
  }
  useLayoutEffect(() => () => { const share = said.current; if (share) update((s) => { const pp = activeProfile(s), x = pp?.history.find((y) => y.id === hid); if (x) settle(pp, x, SHARES[share]) }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const settled = (pp) => { const x = pp.history.find((y) => y.id === hid); if (x && part) settle(pp, x, SHARES[part]); return pp }
  const real = activeProfile(state)
  const p = useMemo(() => (part ? settled(structuredClone(real)) : real), [real, part]) // eslint-disable-line react-hooks/exhaustive-deps
  const h = p.history.find((x) => x.id === hid)
  const [step, setStep] = useState('effort')
  const [rpe, setRpe] = useState(0)
  const [tech, setTech] = useState(0)
  const [marks, setMarks] = useState({}) // { move: { how, part } }
  const [saved, setSaved] = useState(false)
  const recap = () => nav.swap('recap', { hid }, 'deeper')
  useEffect(() => {
    if (!saved || !h?.rpe) return
    if (h.fb?.promoted?.length) move('deeper', () => setStep('level')); else recap()
  }, [saved, h?.rpe]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (saved) return
    update((s) => {
      const pp = settled(activeProfile(s))
      const hh = pp.history.find((x) => x.id === hid)
      if (hh) rateWorkout(pp, hh, { rpe, tech, flagged: (hh.moves || []).filter((m) => marks[m.ex]).map((m) => ({ ex: m.ex, tree: m.tree, ...marks[m.ex] })) }, { today: dayStr() })
    })
    setSaved(true)
  }
  const back = () => move('back', () => setStep('effort'))
  const page = !h ? null
    : step === 'form' ? <Form {...{ h, rpe, tech, setTech, marks, setMarks, save, back }} />
    : step === 'level' ? <LevelUp h={h} onNext={recap} />
    : null
  const doubt = !!real.history.find((x) => x.id === hid)?.doubt && !h?.rpe
  return { h, p, rpe, page, sure: doubt && part !== 'all' && <Sure part={part} setPart={setPart} />, pick: (n) => move('deeper', () => { setRpe(n); setStep('form') }) }
}

// Nobody had touched the phone for long. One quiet question, on the finish and when it is rated later; rating
// the workout without it leaves everything as it is. "Not all" takes off a little, and shows what else to say.
function Sure({ part, setPart }) {
  const { t } = useT()
  if (!part) return <p className="cheer-sure in i1">{t('fin_all_q')}<button onClick={() => setPart('all')}>{t('fin_all_yes')}</button><button onClick={() => setPart('most')}>{t('fin_all_no')}</button></p>
  return (
    <div className="cheer-sure" role="radiogroup" aria-label={t('fin_how')}>
      {Object.keys(SHARES).map((k) => <button key={k} role="radio" aria-checked={part === k} className={part === k ? 'on' : ''} onClick={() => setPart(k)}>{t('fin_some_' + k)}</button>)}
    </div>
  )
}

function Form({ h, rpe, tech, setTech, marks, setMarks, save, back }) {
  const { t, L } = useT()
  const [open, setOpen] = useState(false)
  const moves = [...(h.moves || [])].sort((a, b) => !!b.main - !!a.main) // the main workout before the drill
  const marked = moves.filter((m) => marks[m.ex])
  const missing = marked.some((m) => marks[m.ex].how === 'pain' && !marks[m.ex].part)
  return (
    <div className="screen plain lit ask docked">
      <OnBack back={back} />
      <div className="ask-top">
        <button className="iconbtn" aria-label={t('back')} onClick={back}><ArrowLeft size={20} /></button>
        <span className="muted">{t('effortQ')} <b>{t('rpe_' + rpe)}</b></span>
      </div>
      <h1 id="form-q">{t('techQ')}</h1>
      <div className="answers" role="radiogroup" aria-labelledby="form-q">
        {[1, 2, 3].map((n) => (
          <button key={n} role="radio" aria-checked={tech === n} className={tech === n ? 'on' : ''} onClick={() => setTech(n)}>
            <span><b>{t('tech_' + n)}</b><small>{t(`tech_${n}d`)}</small></span>{tech === n && <Check aria-hidden="true" />}
          </button>
        ))}
      </div>
      {moves.length > 0 && (
        <button className="wrong" onClick={() => setOpen(true)}>
          <span>{marked.length ? marked.map((m) => <b key={m.ex}>{t(marks[m.ex].how === 'pain' ? 'fin_markPain' : 'fin_markHard', { x: L(EX[m.ex].name) })}{marks[m.ex].part && ` (${t('part_' + marks[m.ex].part)})`}</b>) : t('fin_wrong')}{missing && <em>{t('painPick')}</em>}</span>
          <ChevronRight aria-hidden="true" />
        </button>
      )}
      {open && <Wrong {...{ moves, marks, setMarks }} onClose={() => setOpen(false)} />}
      <div className="float-dock low"><button className="btn" disabled={!tech || missing} onClick={save}>{t('saveIt')}</button></div>
    </div>
  )
}

function Wrong({ moves, marks, setMarks, onClose }) {
  const { t, L } = useT()
  const mark = (ex, how) => setMarks(({ [ex]: was, ...rest }) => (was?.how === how ? rest : { ...rest, [ex]: { how } }))
  const pain = moves.some((m) => marks[m.ex]?.how === 'pain')
  const missing = moves.some((m) => marks[m.ex]?.how === 'pain' && !marks[m.ex].part)
  return (
    <Sheet onClose={onClose}>
      <h2>{t('fin_wrong')}</h2>
      <p className="muted small">{t('fin_wrongSub')}</p>
      <div className="list">
        {moves.map(({ ex }) => (
          <div key={ex} className="wrong-move">
            <div className="wrong-row">
              <span className="figbox"><Demo ex={EX[ex]} size={52} animate={false} thumb /></span>
              <b>{L(EX[ex].name)}</b>
              <span className="pills">{[['hard', 'move_hard'], ['pain', 'move_pain']].map(([how, key]) => <button key={how} className={`pill ${marks[ex]?.how === how ? 'on' : ''}`} aria-pressed={marks[ex]?.how === how} onClick={() => mark(ex, how)}>{t(key)}</button>)}</span>
            </div>
            {marks[ex]?.how === 'pain' && (
              <div className="stack" role="group" aria-label={t('painWhere')}>
                <b>{t('painWhere')}</b>
                <div className="pills">{PARTS.map((part) => <button key={part} className={`pill ${marks[ex].part === part ? 'on' : ''}`} aria-pressed={marks[ex].part === part} onClick={() => setMarks((m) => ({ ...m, [ex]: { how: 'pain', part } }))}>{t('part_' + part)}</button>)}</div>
              </div>
            )}
          </div>
        ))}
      </div>
      {pain && <p className="note warn" role="status">{t('painNote')}</p>}
      <div className="wrong-done"><button className="btn" disabled={missing} onClick={onClose}>{missing ? t('painWhere') : t('done')}</button></div>
    </Sheet>
  )
}

// ---------------------------------------------------------------- A move earned
function LevelUp({ h, onNext }) {
  const { t, L } = useT()
  const [k, setK] = useState(0)
  const [busy, share] = useShare()
  const list = h.fb.promoted
  const { tree, ex } = list[k]
  const steps = TREES[tree]?.steps || []
  const old = steps[steps.indexOf(ex) - 1]
  const x = L(EX[ex].name)
  return (
    <div className="cheer level" key={ex}>
      <Confetti />
      <div className="cheer-photo"><Demo ex={EX[ex]} size={300} /></div>
      <div className="cheer-text">
        <p className="level-k"><TrendingUp size={22} aria-hidden="true" /> {t('fin_levelUp')}</p>
        <h1>{t('fin_earned', { x })}</h1>
        {old && <div className="level-old"><span className="figbox"><Demo ex={EX[old]} size={72} animate={false} /></span><p className="cheer-sub">{t('fin_earnedSub', { x, y: L(EX[old].name) })}</p></div>}
      </div>
      <button className="btn lg" onClick={() => (k + 1 < list.length ? move('deeper', () => setK(k + 1)) : onNext())}>{t('continue')}</button>
      <button className="sharelink" disabled={busy} onClick={() => share({ photo: photoOf(ex), kicker: t('shareLevel'), big: x, unit: '', title: L(TREES[tree].name), line: L(h.title) }, t('shareLevelCap', { w: x, app: APP.name, url: APP.url }))}><Share2 size={20} aria-hidden="true" /> {t('fin_share')}</button>
    </div>
  )
}

const photoOf = (ex) => `./demo/${ex}-${demoCount(ex) > 1 ? 1 : 0}.webp`
function useShare() {
  const [busy, setBusy] = useState(false)
  return [busy, async (card, caption) => { setBusy(true); try { await shareRecap(card, caption) } finally { setBusy(false) } }]
}

// ---------------------------------------------------------------- The finish
export function Finish({ hid, nav }) {
  const { state, update } = useStore()
  const { t, L } = useT()
  const { h, p, page, rpe, pick, sure } = useRating(hid, nav)
  const { sound } = state.settings
  const [now, setNow] = useState(calm) // everything is there: it came in, or was tapped
  useEffect(() => { if (sound) buzz([80, 60, 160]) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (now) return; const id = setTimeout(() => setNow(true), 3400); return () => clearTimeout(id) }, [now])
  if (!h) return null
  if (page) return page
  const { n, show, unit, label, sub, kind } = headline(h, p, t, L)
  const { compare, prize, week, journey } = gains(p, h, t, L)
  return (
    <div className={`cheer ${now ? 'now' : ''}`} onClickCapture={(e) => { if (!now) { e.stopPropagation(); e.preventDefault(); setNow(true) } }}>
      {!rpe && <Confetti />}
      <div className="cheer-photo"><Demo ex={EX[leadOf(h)]} size={300} /></div>
      <button className="cheer-x" aria-label={t('fin_later')} onClick={nav.home}><X size={22} aria-hidden="true" /></button>
      <div className="cheer-text">
        <h1>{t('shabashName', { name: p.name.split(' ')[0] })}</h1>
        {!vague(h) && <p className="cheer-big"><CountUp to={n} show={show} now={now} />{unit && <span>{unit}</span>}</p>}
        <p className="cheer-label in i1">{kind === 'best' && <Trophy size={22} color="var(--gold)" aria-hidden="true" />}{label}</p>
        {sure || (h.part ? <p className="cheer-sub in i1">{t('fin_part')}</p>
          : compare && <p className="cheer-compare in i1">{compare}</p>)}
        {sub && <p className="cheer-sub in i1">{sub}</p>}
        <div className="cheer-week in i2"><span className="dots" aria-hidden="true">{Array.from({ length: Math.max(week.goal, week.n) }, (_, k) => <i key={k} className={k < week.n - 1 ? 'on' : k === week.n - 1 ? 'on last' : ''}>{k < week.n && <Check size={13} strokeWidth={3.5} />}</i>)}</span>{t('fin_week', { n: week.n, g: week.goal })}</div>
        {journey && <div className="cheer-journey in i3"><span className="bar" aria-hidden="true"><i style={{ '--from': (journey.n - 1) / journey.g, '--to': journey.n / journey.g }} /></span><span>{t('fin_journey', { j: journey.name, n: journey.n, g: journey.g })}</span></div>}
        {prize && !sure && <p className="cheer-prize in i3"><Medal size={20} aria-hidden="true" /> {prize}</p>}
      </div>
      <div className="cheer-ask in i4">
        {h.rpe ? <button className="btn lg" onClick={() => nav.swap('recap', { hid }, 'deeper')}>{t('continue')}</button> : <Effort value={rpe} onPick={pick} />}
      </div>
    </div>
  )
}

// The same questions later, from Home or from a finished workout.
export function Calibrate({ hid, nav }) {
  const { t, L, lang } = useT()
  const { h, page, rpe, pick, sure } = useRating(hid, nav)
  if (!h) return null
  if (page) return page
  return (
    <div className="cheer now">
      <div className="cheer-photo"><Demo ex={EX[leadOf(h)]} size={300} /></div>
      <button className="cheer-x" aria-label={t('close')} onClick={nav.back}><X size={22} aria-hidden="true" /></button>
      <div className="cheer-text"><p className="muted">{longDate(h.date, lang)}</p><h1>{titleOf(h, t, L)}</h1>{sure}</div>
      <div className="cheer-ask">
        {h.rpe ? <button className="btn lg" onClick={() => nav.swap('recap', { hid }, 'deeper')}>{t('continue')}</button> : <Effort value={rpe} onPick={pick} />}
      </div>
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

// ---------------------------------------------------------------- What changes next time
const UNIT = { reps: 'fin_reps', hold: 'fin_secs', rounds: 'fin_sets' }

// One change: the move, the number it had and the one it has now. Every number is from the built session.
function Change({ r, k }) {
  const { t, L } = useT()
  const name = (id) => L(EX[id].name)
  const pic = (id) => <span className="figbox"><Demo ex={EX[id]} size={76} animate={false} thumb /></span>
  const unit = (id) => t(EX[id].type === 'time' ? 'fin_secs' : 'fin_reps')
  const [pics, title, sub, was, is] = r.split ? [<span className="figbox camp" key="c"><Mountain size={34} aria-hidden="true" /></span>, t('fin_camp'), t(r.dir === 'up' ? 'fin_campMore' : 'fin_campLess'), t('split_' + r.split[0]), t('split_' + r.split[1])]
    : r.kind === 'swap' ? [<>{pic(r.id)}{pic(r.to_id)}</>, name(r.to_id), <>{t('fin_instead', { x: name(r.id) })}<br />{unit(r.to_id)}</>, null, r.to]
    : r.kind === 'out' ? [pic(r.id), name(r.id), t('fin_out'), null, null]
    : r.kind === 'in' ? [pic(r.id), name(r.id), `${t('fin_in')}, ${unit(r.id)}`, null, r.to]
    : [pic(r.id), name(r.id), r.kind === 'keep' ? unit(r.id) : t(UNIT[r.kind]), r.from, r.to]
  return (
    <li className={`change ${r.dir || 'even'} ${r.kind} ${r.split ? 'split' : ''}`} style={{ '--k': k }}>
      <span className="change-pics">{pics}</span>
      <span className="change-name"><b>{title}</b><small>{sub}</small></span>
      {is != null && <span className="change-num">{was != null && <><s>{was}</s><ArrowRight size={18} aria-hidden="true" /></>}<b>{is}</b></span>}
    </li>
  )
}

// What the coach decided about ladders and moves on hold, in plain words. `all`: with what is not urgent.
function facts(fb, all, t, L) {
  const x = (id) => L(EX[id].name)
  return [
    ...(fb.swapped || []).map((m) => [Repeat, m.to ? t('next_swap', { x: x(m.ex), y: x(m.to), w: m.weeks }) : t('next_drop', { x: x(m.ex), w: m.weeks })]),
    ...[...new Set((fb.swapped || []).map((m) => m.part).filter(Boolean))].map((part) => [Repeat, t('next_avoid', { p: t('part_' + part) })]),
    ...(all ? [
      ...(fb.promoted || []).map((m) => [TrendingUp, t('promotedTo', { x: x(m.ex) })]),
      ...(fb.regressed || []).map((m) => [TrendingDown, t('movedTo', { x: x(m.ex) })]),
      ...(fb.progress || []).map((m) => [Trophy, t('ladderStep', { x: x(m.ex), c: m.clean, n: m.need })]),
    ] : []),
  ]
}

function NextChanges({ fb, now, first }) {
  const { t, L } = useT()
  const [all, setAll] = useState(false)
  const rows = (now?.rows || []).filter((r) => r.kind !== 'rest')
  const rest = (now?.rows || []).find((r) => r.kind === 'rest')
  // First what answers the rating; what only moved over to make room is behind "See all changes".
  const main = rows.filter((r) => r.dir === (now.say === 'less' ? 'down' : 'up'))
  // Nothing went up or down: the main moves with the numbers they keep.
  const keep = now?.say === 'same' ? mainMoves(now.session).filter((m) => m.main).slice(0, first).map(({ ex }) => { const x = now.session.steps.find((s) => s.section === 'core' && s.ex === ex); return { kind: 'keep', id: ex, to: x.reps ?? x.hold ?? x.amount } }) : []
  const shown = [...keep, ...(all ? [...main, ...rows.filter((r) => !main.includes(r))] : main.slice(0, first))]
  const lines = facts(fb, all || !now, t, L)
  const more = !all && now && (rows.length > shown.length - keep.length || facts(fb, true, t, L).length > lines.length)
  return (
    <>
      {shown.length > 0 && <ul className={`changelist ${shown.length === 1 ? 'one' : ''}`}>{shown.map((r, k) => <Change key={`${r.kind}${r.id}`} r={r} k={Math.min(k, 5)} />)}</ul>}
      {rest && <p className="change-rest">{t('fin_restIs', { a: rest.from, b: rest.to })}</p>}
      {lines.length > 0 && <ul className="changes">{lines.map(([Icon, text]) => <li key={text}><Icon size={20} aria-hidden="true" /> <span>{text}</span></li>)}</ul>}
      {more && <button className="seeall" onClick={() => setAll(true)}>{t('fin_all')}</button>}
    </>
  )
}

// Why the very next workout does not carry the change: when nothing changes at all, and when a later one does.
const WAITS = { test: [null, 'fin_afterTest'], full: ['fin_full', 'fin_moreLater'], light: ['fin_light', 'fin_moreAfter'], least: ['fin_least'], back: ['fin_back'] }
// The rating in the person's own words, and what came of it.
function answerOf(h, now, t, L) {
  const low = (s) => s.charAt(0).toLowerCase() + s.slice(1)
  const said = t('fin_said', { x: [low(t('rpe_' + h.rpe)), ...(h.tech > 1 ? [low(t('tech_' + h.tech))] : []), ...(h.flags || []).map((f) => t(f.how === 'pain' ? 'fin_markPain' : 'fin_markHard', { x: L(EX[f.ex].name) }))].join(', ') })
  if (!now) return [t('fin_tPast'), said]
  const w = now.next.title ? L(now.next.title) : ''
  const { say, next: { wait, long } } = now
  if (say === 'end') return [t('fin_tEnd'), said, t('fin_end')]
  if (say === 'test') return [t('fin_tTest'), said, t('fin_test')]
  if (say === 'old') return [t('fin_tPast'), said, t('fin_old')]
  if (say === 'same') return [t('fin_tSame'), said, WAITS[wait]?.[0] ? t(WAITS[wait][0], { w }) : t(h.tech > 1 ? 'fin_stayForm' : now.rows.length ? 'fin_even' : 'fin_stay', { w })]
  return [t('nextTime'), said, t(WAITS[wait]?.[1] || (say === 'less' ? (long ? 'fin_lessLong' : 'fin_less') : say === 'more' ? 'fin_harder' : 'fin_mix'), { w })]
}

// What a rated workout changed: at the end of it, and on its day on Home (there with a smaller heading).
export function Outcome({ h, first = 4, head: Head = 'h1' }) {
  const { state } = useStore()
  const { t, L } = useT()
  const p = activeProfile(state)
  const now = useMemo(() => changesNow(p, h, dayStr()), [p, h])
  const [head, said, then] = answerOf(h, now, t, L)
  return (
    <>
      <div className="recap-head">
        <Head>{head}</Head>
        <p className="recap-said">{said}</p>
        {then && <p>{then}</p>}
      </div>
      {h.fb && <NextChanges fb={h.fb} now={now} first={first} />}
    </>
  )
}

// ---------------------------------------------------------------- Recap & share
export function Recap({ hid, nav }) {
  const { state } = useStore()
  const { t, L, lang } = useT()
  const [busy, share] = useShare()
  const p = activeProfile(state)
  const h = p.history.find((x) => x.id === hid) || p.history[p.history.length - 1]
  if (!h) return null
  const title = titleOf(h, t, L)
  const { fb } = h
  const { n, show, unit, label, sub, kind } = headline(h, p, t, L)
  const run = weekRun(p, h.date)
  const small = [
    [clock(h.seconds ?? h.minutes * 60), t('duration')],
    ...(unit === t('bigReps') ? [] : [[h.reps || 0, t('totalReps')]]),
    [`~${h.kcal}`, t('calories')],
  ]
  const camp = campAdvice(h)
  const send = () => share({
    photo: photoOf(leadOf(h)),
    kicker: t(kind === 'start' ? 'shareStart' : kind === 'best' ? 'shareBest' : 'shareDone'),
    big: show(n), unit, title, line: [longDate(h.date, lang), kind === 'best' ? sub : !h.time ? `${h.minutes} ${t('min')}` : ''].filter(Boolean).join(' · '),
  }, t('shareCaption', { w: title, app: APP.name, url: APP.url }))
  return (
    <div className="screen plain lit recap docked">
      {h.rpe ? <Outcome h={h} /> : <h1>{title}</h1>}
      {fb?.pain && <p className="note warn">{t('painNote')}</p>}
      {camp && (
        <div className="recap-camp">
          <p>{t('fin_tryCamp', { w: L(PMAP[h.pid]?.name || h.title), s: t('split_' + camp) })}</p>
          <button className="btn ghost sm" onClick={() => nav.go('session', { pid: h.pid, split: camp })}>{t('fin_openCamp', { s: t('split_' + camp) })}</button>
        </div>
      )}
      <div className="recap-card">
        <div className="recap-photo"><Demo ex={EX[leadOf(h)]} size={140} animate={false} thumb /></div>
        <div className="grow">
          <span className="muted small">{longDate(h.date, lang)}</span>
          {!vague(h) && <p className="recap-big"><b>{show(n)}</b> {unit}</p>}
          <p>{label}</p>
          {sub && <p className="muted small">{sub}</p>}
        </div>
        {!vague(h) && <div className="recap-small">{small.map(([v, l]) => <div key={l}><b>{v}</b><span>{l}</span></div>)}</div>}
        {run >= 2 && <p className="recap-run"><Flame size={18} /> {t('weeksRow', { n: run })}</p>}
        {h.rpe && !vague(h) && <button className="sharelink" disabled={busy} onClick={send}><Share2 size={20} aria-hidden="true" /> {t('fin_share')}</button>}
      </div>
      <div className="float-dock low">
        {!h.rpe && <button className="btn ghost" onClick={nav.back}>{t('done')}</button>}
        {h.rpe ? <button className="btn" onClick={nav.back}>{t('done')}</button> : <button className="btn" onClick={() => nav.swap('calibrate', { hid: h.id }, 'deeper')}>{t('rateNow')}</button>}
      </div>
    </div>
  )
}
