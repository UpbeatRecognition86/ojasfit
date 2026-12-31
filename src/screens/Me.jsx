import { useRef, useState } from 'react'
import { ArrowLeft, Check, Crown, Plus, Trash2, Share2, Download, Upload, Pencil, LogOut, ChevronDown, Trophy } from 'lucide-react'
import { useAccount } from '../lib/account.jsx'
import * as cloud from '../lib/cloud.js'
import { rescaleProgress } from '../lib/merge.js'
import { isBackup } from '../lib/repair.js'
import { useStore, activeProfile, stats, isPlus, maxProfiles, dayStr, addDays, weekStart, badges, rank, FREE_LAUNCH } from '../lib/store.jsx'
import { useT, LANGS } from '../lib/i18n.js'
import { JMAP, PMAP } from '../data/journeys.js'
import { APP, PLANS, PAYMENTS } from '../config.js'
import { purchase } from '../lib/payments.js'
import { LIMITS } from './Onboarding.jsx'
import Glyph from '../components/Glyph.jsx'
import Sheet from '../components/Sheet.jsx'
import { weeklyMinutes } from '../lib/coach.js'
import { LENGTHS } from '../data/journeys.js'
import { EX, TREES } from '../data/exercises.js'
import { ladderStatus } from '../lib/plan.js'
import { moveGains, peakTimes, stepsClimbed, weeklyGoal } from '../lib/progress.js'
import { demoCount } from '../lib/media.js'
import { MovePhoto, MoveThumb } from '../components/Photo.jsx'

import { LEVELS } from '../lib/sound.js'
import { clock } from './Session.jsx'
import { shortDate } from '../lib/dates.js'
import { holds, clearHold } from '../lib/plan.js'

function bmiInfo(kg, cm) {
  if (!kg || !cm) return null
  const v = kg / (cm / 100) ** 2
  return { v: v.toFixed(1), key: v < 18.5 ? 'under' : v < 23 ? 'normal' : v < 25 ? 'over' : 'obese' }
}

function WeightChart({ points }) {
  if (points.length < 2) return null
  const pts = points.slice(-12)
  const min = Math.min(...pts.map((p) => p.kg)) - 1
  const max = Math.max(...pts.map((p) => p.kg)) + 1
  const xy = pts.map((p, i) => [8 + (i / (pts.length - 1)) * 284, 8 + (1 - (p.kg - min) / (max - min)) * 74])
  return (
    <svg viewBox="0 0 300 90" width="100%" role="img" aria-label="weight trend">
      <polyline points={xy.map((p) => p.join(',')).join(' ')} fill="none" stroke="var(--brand)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
      {xy.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="4" fill="var(--brand)" />)}
    </svg>
  )
}

const asDate = (str) => { const [y, m, d] = str.split('-').map(Number); return new Date(y, m - 1, d) }
const useFmt = () => {
  const { t, lang } = useT()
  return {
    day: (str) => new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' }).format(asDate(str)),
    unit: (ex, n) => t(EX[ex].type === 'time' ? 'goalSec' : 'goalReps', { n }),
  }
}

// The one thing to see first: the biggest real improvement, or what will create one.
function ProgressHero({ gains, peaks, clean }) {
  const { t, L } = useT()
  const { day, unit } = useFmt()
  const m = gains.better[0]
  const pk = peaks.again.find((x) => x.faster > 0)
  let photo, eyebrow, big, unitText, name, note
  if (m) {
    photo = m.ex; eyebrow = t('pgSince', { d: day(m.since) }); big = `+${m.to - m.from}`
    unitText = t(EX[m.ex].type === 'time' ? 'pgMoreSec' : 'pgMoreReps'); name = L(EX[m.ex].name)
    note = `${m.from} → ${unit(m.ex, m.to)}`
  } else if (pk) {
    photo = PMAP[pk.pid].items[0][0]; eyebrow = t('pgSince', { d: day(pk.first.date) }); big = `−${clock(pk.faster)}`
    unitText = t('pgFasterOn'); name = `${L(PMAP[pk.pid].name)} · ${t('split_' + pk.split)}`
    note = `${clock(pk.first.time)} → ${clock(pk.last.time)}`
  } else if (clean) {
    const b = gains.level[0]
    photo = b.ex; eyebrow = b.times > 1 ? t('pgLevel') : t('pgStart'); big = b.to
    unitText = t(EX[b.ex].type === 'time' ? 'pgSecOne' : 'pgRepsOne'); name = L(EX[b.ex].name)
    note = b.times > 1 ? t('pgLevelNote') : t('pgStartNote')
  } else {
    return (
      <div className="pg-hero"><div className="pg-hero-text"><h2>{t('pgNoClean')}</h2><p className="small">{t('pgNoCleanNote')}</p></div><MovePhoto id="plank" /></div>
    )
  }
  return (
    <div className={`pg-hero ${m || pk ? 'won' : ''}`}>
      <div className="pg-hero-text">
        <span className="chip">{eyebrow}</span>
        <span><b className="pg-big">{big}</b><span className="pg-unit">{unitText}</span></span>
        <h2>{name}</h2>
        <p className={m || pk ? 'num-font' : 'small'}>{note}</p>
      </div>
      <MovePhoto id={photo} frame={demoCount(photo) > 1 ? 1 : 0} />
    </div>
  )
}

function Fold({ title, side, children }) {
  return (
    <details className="card fold">
      <summary><h2 className="h3 grow">{title}</h2>{side && <span className="muted small">{side}</span>}<ChevronDown size={20} /></summary>
      <div className="stack">{children}</div>
    </details>
  )
}

export function Progress() {
  const { state, update } = useStore()
  const { t, L } = useT()
  const { day, unit } = useFmt()
  const p = activeProfile(state)
  const st = stats(p)
  const today = dayStr()
  const [kg, setKg] = useState('')
  const [all, setAll] = useState(false)
  const start = addDays(weekStart(), -77)
  const cells = Array.from({ length: 84 }, (_, n) => addDays(start, n))
  const latest = p.weights.length ? p.weights[p.weights.length - 1].kg : p.kg
  const bmi = bmiInfo(latest, p.cm)
  const r = rank(p.points)
  const gains = moveGains(p)
  const peaks = peakTimes(p)
  const climbed = stepsClimbed(p)
  const ladders = ladderStatus(p, JMAP[p.journeyId])
  const wk = weeklyMinutes(p, 8)
  const goal = weeklyGoal(p)
  const wkMax = Math.max(goal * 1.15, ...wk.map((w) => w.minutes))
  const got = badges(p)
  const logWeight = () => {
    const v = Number(kg)
    if (!(v >= 10 && v <= 300)) return
    update((s) => {
      const pp = activeProfile(s)
      pp.weights = pp.weights.filter((w) => w.date !== today)
      pp.weights.push({ date: today, kg: v })
      pp.kg = v
    })
    setKg('')
  }

  const weight = (
    <Fold title={t('weight')} side={latest ? `${latest} kg` : null}>
      <WeightChart points={p.weights} />
      {p.weights.length < 2 && <p className="muted small">{t('noWeight')}</p>}
      <div className="row">
        <input className="input grow" inputMode="decimal" placeholder={t('kg')} aria-label={t('kg')} value={kg} onChange={(e) => setKg(e.target.value.replace(/[^\d.]/g, '').slice(0, 5))} />
        <button className="btn sm" style={{ minHeight: 52 }} onClick={logWeight}>{t('logWeight')}</button>
      </div>
      {bmi && (
        <div className="note">
          <b>{t('bmi')} {bmi.v}</b> · {t('bmi_' + bmi.key)}
          <div className="muted small">{t('bmiNote')}</div>
        </div>
      )}
    </Fold>
  )

  if (!p.history.length) return (
    <div className="screen">
      <h1>{t('tab_progress')}</h1>
      <div className="pg-empty">
        <MovePhoto id="jumping_jacks" frame={1} />
        <p>{t('pgEmpty')}</p>
      </div>
      {weight}
    </div>
  )

  const shown = all ? gains.better : gains.better.slice(0, 4)
  const once = peaks.once.slice(0, peaks.again.length ? 2 : 3)
  return (
    <div className="screen">
      <div className="row between"><h1>{t('tab_progress')}</h1><span className="chip">{L(r)} · {p.points}</span></div>

      <ProgressHero gains={gains} peaks={peaks} clean={gains.better.length + gains.level.length > 0} />

      {gains.better.length > 0 && (
        <section className="card stack">
          <div><h2>{t(gains.better.length === 1 ? 'pgMoves1' : 'pgMoves', { n: gains.better.length })}</h2><p className="muted small">{t('pgMovesSub')}</p></div>
          {shown.map((m) => (
            <div className="gain" key={m.ex}>
              <MoveThumb id={m.ex} size={56} />
              <div className="grow">
                <div className="row between"><b>{L(EX[m.ex].name)}</b><span className="num-font gain-n">{m.from} → <b>{unit(m.ex, m.to)}</b></span></div>
                <div className="gain-bar" aria-hidden="true"><i style={{ width: `${(m.from / m.to) * 100}%` }} /></div>
              </div>
            </div>
          ))}
          {gains.better.length > 4 && <button className="btn ghost plain-case" onClick={() => setAll(!all)} aria-expanded={all}>{all ? t('pgLess') : t('pgAll', { n: gains.better.length })}</button>}
          {gains.level.length > 0 && <p className="muted small">{t('pgRest', { n: gains.level.length })}</p>}
        </section>
      )}

      <section className="card stack">
        <div><h2>{t('pgPeaks')}</h2><p className="muted small">{t('pgPeaksSub')}</p></div>
        {peaks.again.map((x) => (
          <div className="peak-row" key={x.pid + x.split}>
            <div className="row between"><b>{L(PMAP[x.pid].name)} · {t('split_' + x.split)}</b>
              <span className={`chip ${x.faster > 0 ? 'ok' : 'plain'}`}>{x.faster > 0 ? t('pgFaster', { x: clock(x.faster) }) : x.faster < 0 ? t('pgSlower', { x: clock(-x.faster) }) : t('pgSame')}</span></div>
            <div className="peak-times num-font">
              <span><b>{clock(x.first.time)}</b><span className="muted small">{t('pgFirst')} · {day(x.first.date)}</span></span>
              <span className="muted">→</span>
              <span><b>{clock(x.last.time)}</b><span className="muted small">{t('pgLatest')} · {day(x.last.date)}</span></span>
            </div>
          </div>
        ))}
        {once.map((x) => (
          <div className="peak-row" key={x.pid + x.split}>
            <div className="row between"><b>{L(PMAP[x.pid].name)} · {t('split_' + x.split)}</b><b className="num-font">{clock(x.last.time)}</b></div>
          </div>
        ))}
        {once.length > 0 ? <p className="muted small">{t('pgOnce')}</p> : !peaks.again.length && <p className="muted small">{t('pgNoPeak')}</p>}
      </section>

      <section className="card stack">
        <div><h2>{t('weeklyMin')}</h2><p className="muted small">{t('pgWeek', { n: wk[7].minutes, g: goal })}</p></div>
        <div className="wkbars" role="img" aria-label={t('pgWeek', { n: wk[7].minutes, g: goal })}>
          <span className="wkgoal" style={{ bottom: `${(goal / wkMax) * 100}%` }}><span>{t('pgGoal', { n: goal })}</span></span>
          {wk.map((w, n) => <div key={w.start} className={`${n === 7 ? 'now' : ''} ${w.minutes >= goal ? 'hit' : ''}`}><i style={{ height: `${(w.minutes / wkMax) * 100}%` }}>{w.minutes > 0 && <span className="num-font">{w.minutes}</span>}</i></div>)}
        </div>
        <div className="row between muted small"><span>{day(wk[0].start)}</span><span>{t('thisWeek')}</span></div>
      </section>

      <section className="card stack">
        <div><h2>{t('skills')}</h2><p className="muted small">{t('pgLaddersSub')}</p></div>
        {Object.entries(TREES).filter(([id]) => !ladders[id].blocked).map(([id, tr]) => {
          const l = ladders[id]
          return (
            <div className="gain" key={id}>
              <MoveThumb id={l.ex} size={56} />
              <div className="grow">
                <div className="row between"><span className="small muted">{L(tr.name)}</span>{climbed[id] > 0 ? <span className="chip ok">{t(climbed[id] === 1 ? 'pgUp1' : 'pgUp', { n: climbed[id] })}</span> : <span className="small muted">{t('pgStep', { n: l.tier + 1, t: tr.steps.length })}</span>}</div>
                <b>{L(EX[l.ex].name)}</b>
                <div className="ladder">{tr.steps.map((s, k) => <i key={s} className={k <= l.tier ? 'on' : ''} />)}</div>
              </div>
            </div>
          )
        })}
      </section>

      <Fold title={t('history')} side={t(st.workouts === 1 ? 'pgTotals1' : 'pgTotals', { n: st.workouts, m: st.minutes })}>
        <h3 className="eyebrow">{t('last12')}</h3>
        <div className="heat">{cells.map((d) => <i key={d} className={`${st.days.has(d) ? 'on' : ''} ${d > today ? 'future' : ''}`} />)}</div>
        <div className="list">
          {p.history.slice(-10).reverse().map((h) => {
            const src = JMAP[h.jid] || PMAP[h.pid]
            return (
              <div className="li" key={h.id}>
                <span className="jbadge sm" style={src?.color ? { background: src.color + '1c', color: src.color } : null}><Glyph id={src?.icon || 'activity'} size={20} /></span>
                <span className="grow"><b>{L(h.title)}</b><span className="muted small" style={{ display: 'block' }}>{day(h.date)} · {h.pid ? clock(h.time ?? h.seconds) : `${h.minutes} ${t('min')}`} · {h.kcal} {t('kcal')}</span></span>
                {h.pb && <Trophy size={18} color="var(--gold)" aria-label={t('newPb')} />}
              </div>
            )
          })}
        </div>
      </Fold>
      {weight}
      <Fold title={t('badges')} side={t('pgBadges', { n: got.filter((b) => b.got).length, t: got.length })}>
        <div className="badges">{got.map((b) => <div key={b.id} className={`badge ${b.got ? 'got' : ''}`}><span><Glyph id={b.icon} size={24} /></span>{L(b)}</div>)}</div>
      </Fold>
    </div>
  )
}

// One of a few, with a line on what the chosen one does.
function Choice({ name, list, value, text, note, onPick }) {
  return (
    <div className="li choice" role="group" aria-label={name}>
      <span>{name}</span>
      <div className="seg">{list.map((k) => <button key={k} className={value === k ? 'on' : ''} aria-pressed={value === k} onClick={() => onPick(k)}>{text(k)}</button>)}</div>
      <span className="muted small">{note}</span>
    </div>
  )
}

function Toggle({ label, on, onChange }) {
  return (
    <button className="li" onClick={() => onChange(!on)} role="switch" aria-checked={on}>
      <span className="grow">{label}</span><span className={`switch ${on ? 'on' : ''}`} />
    </button>
  )
}

function EditSheet({ onClose }) {
  const { state, update } = useStore()
  const { t } = useT()
  const p = activeProfile(state)
  const [d, setD] = useState({ name: p.name, level: p.level, days: p.days, limits: p.limits, quiet: !!p.quiet, length: p.length || 45, kg: p.kg || '', cm: p.cm || '' })
  const set = (patch) => setD((x) => ({ ...x, ...patch }))
  const save = () => {
    update((s) => {
      const pp = activeProfile(s)
      pp.progress = rescaleProgress(pp.progress, pp.days || 3, d.days || 3) // same place in the journey
      Object.assign(pp, { name: d.name.trim() || pp.name, level: d.level, days: d.days, limits: d.limits, quiet: d.quiet, length: d.length, kg: Number(d.kg) || null, cm: Number(d.cm) || null })
    })
    onClose()
  }
  return (
    <Sheet onClose={onClose}>
        <input className="input" value={d.name} maxLength={24} placeholder={t('namePh')} onChange={(e) => set({ name: e.target.value })} />
        <h2 className="h3">{t('levelTitle')}</h2>
        <div className="pills">{['beginner', 'inter', 'advanced'].map((l) => <button key={l} className={`pill ${d.level === l ? 'on' : ''}`} onClick={() => set({ level: l })}>{t('level_' + l)}</button>)}</div>
        <h2 className="h3">{t('daysTitle')}</h2>
        <div className="pills">{[2, 3, 4, 5, 6].map((n) => <button key={n} className={`pill ${d.days === n ? 'on' : ''}`} onClick={() => set({ days: n })}>{n}</button>)}</div>
        <h2 className="h3">{t('lengthTitle')}</h2>
        <div className="seg">{LENGTHS.map((n) => <button key={n} className={d.length === n ? 'on' : ''} onClick={() => set({ length: n })}>{t('lengthN', { n })}</button>)}</div>
        <h2 className="h3">{t('healthTitle')}</h2>
        <div className="pills">
          {LIMITS.map((id) => (
            <button key={id} className={`pill ${d.limits.includes(id) ? 'on' : ''}`} onClick={() => set({ limits: d.limits.includes(id) ? d.limits.filter((x) => x !== id) : [...d.limits, id] })}>{t('limit_' + id)}</button>
          ))}
        </div>
        <button className={`opt ${d.quiet ? 'on' : ''}`} onClick={() => set({ quiet: !d.quiet })} role="switch" aria-checked={d.quiet}>
          <span className="grow"><b>{t('quietHome')}</b><span className="muted small">{t('quietHomeD')}</span></span>
          <span className={`switch ${d.quiet ? 'on' : ''}`} />
        </button>
        <div className="row">
          <label className="field grow">{t('kg')}<input className="input" inputMode="decimal" value={d.kg} onChange={(e) => set({ kg: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) })} /></label>
          <label className="field grow">{t('cm')}<input className="input" inputMode="numeric" value={d.cm} onChange={(e) => set({ cm: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>
        </div>
        <button className="btn" onClick={save}>{t('save')}</button>
        <button className="btn ghost" onClick={onClose}>{t('cancel')}</button>
    </Sheet>
  )
}

// Moves and body parts the coach is leaving out after pain or a move that was too hard.
function HoldsCard() {
  const { state, update } = useStore()
  const { t, L, lang } = useT()
  const list = holds(activeProfile(state))
  if (!list.length) return null
  return (
    <div className="card stack">
      <h2 className="h3">{t('holdsTitle')}</h2>
      <p className="muted small">{t('holdsSub')}</p>
      <div className="list">
        {list.map((x) => (
          <div className="li" key={x.ex || x.part}>
            <span className="grow"><b>{x.ex ? L(EX[x.ex]?.name) : t('holdPart', { p: t('part_' + x.part) })}</b><span className="muted small" style={{ display: 'block' }}>{t('holdUntil', { d: shortDate(x.until, lang) })}</span></span>
            <button className="btn sm ghost" onClick={() => update((s) => clearHold(activeProfile(s), x))}>{t('holdClear')}</button>
          </div>
        ))}
      </div>
    </div>
  )
}

// Deleting needs proof that it is really you, in the way you signed in.
function DeleteSheet({ onClose }) {
  const { t } = useT()
  const { user, account, deleteAccount } = useAccount()
  const [value, setValue] = useState('') // password or SMS code
  const [sent, setSent] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const btn = useRef(null)
  const via = user.via === 'phone' || user.via === 'password' ? user.via : 'google'
  const code = via === 'phone' && !sent
  const go = async () => {
    setBusy(true); setErr('')
    try {
      if (code) setSent(await cloud.sendPhoneCode(user.phone || account.phone, btn.current, true))
      else return await deleteAccount(via === 'password' ? { password: value } : via === 'phone' ? { confirm: sent, code: value } : undefined)
    } catch (e) {
      const k = cloud.errorKey(e)
      if (k) setErr(t(via === 'password' && k === 'authErrLogin' ? 'delPwWrong' : k))
    }
    setBusy(false)
  }
  return (
    <Sheet onClose={busy ? undefined : onClose}>
      <h2>{t('deleteAccount')}</h2>
      <p>{t('delWhat')}</p>
      {via === 'password' && <label className="field">{t('delPw')}<input className="input" type="password" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} autoFocus /></label>}
      {via === 'phone' && sent && <label className="field">{t('codeTitle')}<input className="input otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 6))} autoFocus /></label>}
      {via === 'google' && <p className="muted small">{t('delGoogle')}</p>}
      {err && <p className="note warn" role="alert">{err}</p>}
      <button ref={btn} className="btn" style={{ background: 'var(--danger)', color: '#fff' }} disabled={busy || (via === 'password' && !value) || (via === 'phone' && !!sent && value.length !== 6)} onClick={go}>{busy ? t('delBusy') : code ? t('sendCode') : t('delNow')}</button>
      <button className="btn ghost" disabled={busy} onClick={onClose}>{t('cancel')}</button>
    </Sheet>
  )
}

function AccountCard() {
  const { t } = useT()
  const acct = useAccount()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [deleting, setDeleting] = useState(false)
  if (acct.status !== 'in') return null
  const a = acct.account || {}
  const out = async () => {
    if (!confirm(t('signOutAsk'))) return
    setBusy(true); setErr('')
    try { await acct.signOut() } catch { setErr(t('signOutWait')); setBusy(false) }
  }
  const saved = { saved: 'syncSaved', failed: 'syncFailed' }[acct.backup] || (navigator.onLine === false ? 'syncOffline' : 'syncWaiting')
  return (
    <div className="card stack">
      <h2 className="h3">{t('account')}</h2>
      <div className="list">
        <div className="li"><span className="grow"><b>{a.name}</b>
          <span className="muted small" style={{ display: 'block' }}>{[a.phone && a.phone.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2'), a.email].filter(Boolean).join(' · ')}</span></span>
        </div>
        <Toggle label={t('updatesTitle')} on={!!a.updates} onChange={(v) => acct.setAccount({ ...a, updates: v })} />
      </div>
      <p className="muted small" role="status">
        {t(saved)}{acct.backup === 'failed' && <> <button className="link small" style={{ padding: '10px 4px' }} onClick={() => { setErr(''); acct.saveNow() }}>{t('tryAgain')}</button></>}
      </p>
      {err && <p className="note warn" role="alert">{err}</p>}
      <button className="btn ghost" disabled={busy} onClick={out}><LogOut size={18} /> {busy ? t('syncWaiting') : t('signOut')}</button>
      <button className="link small taplink" style={{ alignSelf: 'center', color: 'var(--danger)' }} disabled={busy} onClick={() => setDeleting(true)}>{t('deleteAccount')}</button>
      {deleting && <DeleteSheet onClose={() => setDeleting(false)} />}
    </div>
  )
}

export function Profile({ nav }) {
  const { state, update, eraseAll, restoreBackup } = useStore()
  const { t, L } = useT()
  const p = activeProfile(state)
  const plus = isPlus(state)
  const limit = maxProfiles(state)
  const [editing, setEditing] = useState(false)
  const [msg, setMsg] = useState('')
  const file = useRef(null)
  const setting = (k) => (v) => update((s) => { s.settings[k] = v })
  const url = APP.url || location.origin + location.pathname
  const invite = t('inviteText', { app: APP.name, url })

  const remove = (m) => {
    if (!confirm(t('removeAsk', { n: m.name }))) return
    update((s) => {
      s.profiles = s.profiles.filter((x) => x.id !== m.id)
      if (s.activeId === m.id) s.activeId = s.profiles[0]?.id || null
    })
  }
  const exportData = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' }))
    a.download = `${APP.name.toLowerCase()}-backup-${dayStr()}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const importData = async (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    try {
      const data = JSON.parse(await f.text())
      if (!isBackup(data)) throw new Error('not a backup')
      restoreBackup(data) // added to what is here, so newer workouts stay
      setMsg('')
    } catch { setMsg(t('importBad')) }
  }

  return (
    <div className="screen">
      <h1>{t('tab_profile')}</h1>
      <AccountCard />
      <HoldsCard />

      <div className="card">
        <h2 className="h3">{t('family')}</h2>
        <div className="list">
          {state.profiles.map((m) => (
            <div className="li" key={m.id}>
              <button className="row grow" onClick={() => update((s) => { s.activeId = m.id })}>
                <span className="avatar sm">{m.name[0]?.toUpperCase()}</span>
                <span className="grow"><b>{m.name}</b><span className="muted small" style={{ display: 'block' }}>{t('level_' + m.level)}{JMAP[m.journeyId] ? ` · ${L(JMAP[m.journeyId].name)}` : ''}</span></span>
                {m.id === p.id && <span className="chip ok"><Check size={12} /> {t('active')}</span>}
              </button>
              {m.id === p.id
                ? <button className="iconbtn" onClick={() => setEditing(true)} aria-label="edit"><Pencil size={18} /></button>
                : <button className="iconbtn" onClick={() => remove(m)} aria-label={t('remove')}><Trash2 size={18} /></button>}
            </div>
          ))}
        </div>
        {state.profiles.length < limit ? (
          <button className="btn soft" style={{ marginTop: 10 }} onClick={() => nav.go('addProfile')}><Plus size={18} /> {t('addMember')}</button>
        ) : (
          FREE_LAUNCH
            ? <p className="note" style={{ marginTop: 10 }}>{t('memberMax', { n: limit })}</p>
            : <button className="note" style={{ marginTop: 10, width: '100%' }} onClick={() => nav.go('paywall')}>{t('memberLimit', { n: limit })}</button>
        )}
      </div>

      {!FREE_LAUNCH && <button className="card tap" style={{ display: "flex", alignItems: "center", gap: 10 }} onClick={() => nav.go("paywall")}>
        <Crown size={24} color="var(--gold)" />
        <span className="grow"><b>{t('membership')}</b><span className="muted small" style={{ display: 'block' }}>{plus ? t('plusUntil', { d: state.premium.until }) : t('freePlan')}</span></span>
        <span className="chip gold">{plus ? t('manage') : t('upgrade')}</span>
      </button>}

      <a className="btn wa" href={`https://wa.me/?text=${encodeURIComponent(invite)}`} target="_blank" rel="noreferrer" style={{ textDecoration: 'none' }}><Share2 size={18} /> {t('inviteTitle')}</a>

      <div className="card">
        <h2 className="h3">{t('settings')}</h2>
        <div className="list">
          <div className="li">
            <span className="grow">{t('language')}</span>
            <div className="pills">{LANGS.map((l) => <button key={l.code} className={`pill ${state.lang === l.code ? 'on' : ''}`} onClick={() => update((s) => { s.lang = l.code })}>{l.label}</button>)}</div>
          </div>
          <Choice name={t('voice')} list={LEVELS} value={state.settings.coach} text={(k) => t('coach_' + k)} note={t('coachD_' + state.settings.coach)} onPick={(k) => update((s) => { s.settings.coach = k; s.settings.voice = k !== 'off' })} />
          <Choice name={t('paceTitle')} list={['guided', 'own']} value={state.settings.pace} text={(k) => t(k === 'own' ? 'paceOwn' : 'paceGuided')} note={t('paceD_' + state.settings.pace)} onPick={setting('pace')} />
          <Toggle label={t('sound')} on={state.settings.sound} onChange={setting('sound')} />
          <Toggle label={t('bigText')} on={state.settings.bigText} onChange={setting('bigText')} />
        </div>
      </div>

      <div className="card stack">
        <h2 className="h3">{t('data')}</h2>
        <p className="muted small">{t('dataNote')}</p>
        <button className="btn ghost" onClick={exportData}><Download size={18} /> {t('export')}</button>
        <button className="btn ghost" onClick={() => file.current.click()}><Upload size={18} /> {t('import')}</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={importData} />
        {msg && <p className="note warn">{msg}</p>}
        <button className="link small taplink" style={{ alignSelf: 'center' }} onClick={() => { if (confirm(t('resetAsk'))) eraseAll() }}>{t('reset')}</button>
      </div>

      <p className="muted small center">{t('disclaimer')}</p>
      <a className="link small taplink" href="./privacy.html" target="_blank" rel="noopener" style={{ alignSelf: 'center' }}>{t('privacy')}</a>
      {editing && <EditSheet onClose={() => setEditing(false)} />}
    </div>
  )
}

export function Paywall({ nav }) {
  const { state, update } = useStore()
  const { t } = useT()
  const plus = isPlus(state)
  const [pick, setPick] = useState('yearly')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const plan = PLANS.find((x) => x.id === pick)
  const buy = async () => {
    setBusy(true); setErr('')
    try {
      await purchase(plan)
      update((s) => { s.premium = { plan: plan.id, since: dayStr(), until: addDays(dayStr(), Math.round(plan.months * 30.5)) } })
    } catch { setErr(t('payFail')) }
    setBusy(false)
  }
  return (
    <div className="screen plain">
      <div className="topbar"><button className="iconbtn" onClick={nav.back} aria-label={t('back')}><ArrowLeft size={20} /></button></div>
      <div className="center stack">
        <Crown size={44} color="var(--gold)" style={{ margin: '0 auto' }} />
        <h1>{t('pwTitle', { app: APP.name })}</h1>
        <p className="muted">{t('pwSub')}</p>
      </div>
      <div className="card stack">
        {['pw1', 'pw2', 'pw3', 'pw4'].map((k) => <div className="row" key={k}><Check size={18} color="var(--ok)" style={{ flex: 'none' }} /><span>{t(k)}</span></div>)}
      </div>

      {plus ? (
        <>
          <div className="note center"><b>{t('plusOn')}</b><br />{t('plusUntil', { d: state.premium.until })}</div>
          <div className="spacer" />
          {PAYMENTS.mode === 'demo' && <button className="btn ghost" onClick={() => update((s) => { s.premium = null })}>{t('cancelPlus')}</button>}
        </>
      ) : (
        <>
          {PLANS.map((pl) => (
            <button key={pl.id} className={`plan ${pick === pl.id ? 'on' : ''}`} onClick={() => setPick(pl.id)}>
              <span className="radio" />
              <span className="grow">
                <b>{t('plan_' + pl.id)}</b> {pl.best && <span className="chip ok">{t('bestValue')}</span>}
                <span className="muted small" style={{ display: 'block' }}>
                  {t('profilesN', { n: pl.profiles })}{pl.months > 1 ? ` · ${t('onlyPerMonth', { n: Math.round(pl.price / pl.months) })}` : ''}
                </span>
              </span>
              <span style={{ textAlign: 'right' }}><span className="price">₹{pl.price}</span><span className="muted small" style={{ display: 'block' }}>{pl.months > 1 ? t('perYear') : t('perMonth')}</span></span>
            </button>
          ))}
          {err && <p className="note warn">{err}</p>}
          <div className="spacer" />
          {PAYMENTS.mode === 'demo' && <p className="note warn small">{t('demoNote')}</p>}
          <button className="btn" disabled={busy} onClick={buy}>{t('subscribe', { n: plan.price })}</button>
        </>
      )}
    </div>
  )
}
