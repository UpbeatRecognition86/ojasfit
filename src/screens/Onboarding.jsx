import { useMemo, useState } from 'react'
import { ArrowLeft, Check, Clock } from 'lucide-react'
import { useStore, newProfile, dayStr, addDays, FREE_LAUNCH } from '../lib/store.jsx'
import { useT, LANGS, tr as T } from '../lib/i18n.js'
import { JOURNEYS, JMAP, recommend, LENGTHS, defaultLength } from '../data/journeys.js'
import { buildSession, mainMoves, daysPerWeek, TRAIN_DAYS } from '../lib/plan.js'
import { demoCount } from '../lib/media.js'
import { APP } from '../config.js'
import { MovePhoto, MoveThumb, Welcome } from '../components/Photo.jsx'

// Each choice is shown by a move that belongs to it.
const GOALS = [['lose', 'high_knees'], ['strong', 'cossack_squat'], ['active', 'shadow_boxing']]
const LEVELS = [['beginner', 'chair_sit_stand'], ['inter', 'lunge'], ['advanced', 'pistol_squat']]
const JOURNEY_PHOTO = { shred: 'jumping_jacks', strength: 'hindu_pushup', express: 'glute_bridge' }
export const LIMITS = ['knees', 'back', 'shoulders', 'wrists']

// A choice with a photo. `chips` sit under the text.
function PhotoOption({ photo, on, onClick, title, sub, chips }) {
  return (
    <button className={`photo-opt ${on ? 'on' : ''}`} onClick={onClick} role="radio" aria-checked={on}>
      <MoveThumb id={photo} />
      <span className="grow">
        <b>{title}</b>
        <span className="muted small">{sub}</span>
        {chips && <span className="row wrap" style={{ gap: 6, marginTop: 4 }}>{chips}</span>}
      </span>
      <span className="tick">{on && <Check size={16} strokeWidth={3} />}</span>
    </button>
  )
}

function JourneyOption({ j, on, onClick, badge }) {
  const { t, L } = useT()
  return (
    <PhotoOption photo={JOURNEY_PHOTO[j.id] || 'squat'} on={on} onClick={onClick} title={L(j.name)} sub={L(j.tag)} chips={<>
      {badge && <span className="chip ok">{badge}</span>}
      <span className="chip plain">{t('weeksN', { n: j.weeks })}</span>
      {!FREE_LAUNCH && <span className={`chip ${j.premium ? 'gold' : 'ok'}`}>{j.premium ? t('week1Free') : t('free')}</span>}
    </>} />
  )
}

const asDate = (str) => { const [y, m, d] = str.split('-').map(Number); return new Date(y, m - 1, d) }

// The first seven days, laid out exactly as the Coach tab does it: today is always a session,
// then the training days of the chosen pattern.
function firstWeek(profile) {
  const j = JMAP[profile.journeyId]
  const pattern = TRAIN_DAYS[daysPerWeek(j, profile)]
  const seen = new Set()
  const out = []
  for (let k = 0; k < 7; k++) {
    const date = addDays(dayStr(), k)
    if (k > 0 && !pattern.includes((asDate(date).getDay() + 6) % 7)) continue
    const session = buildSession(j, out.length, profile)
    const moves = mainMoves(session).map((m) => m.ex)
    const photo = moves.find((m) => !seen.has(m)) || moves[0]
    seen.add(photo)
    out.push({ date, session, photo })
  }
  return out
}

function FirstWeek({ profile }) {
  const { t, L, lang } = useT()
  const week = useMemo(() => firstWeek(profile), [profile])
  const fmt = (date, o) => new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', o).format(asDate(date))
  const title = (s) => `${L(s.title)}${s.peakId && !s.benchmark ? ` · ${t('split_' + s.split)}` : ''}`
  const [first, ...rest] = week
  return (
    <>
      <div><h1>{t('weekTitle', { name: profile.name.split(' ')[0] })}</h1><p className="muted">{t('weekSub')}</p></div>
      <div className="week-first">
        <div className="week-first-text">
          <span className="chip solid">{t('todayLong', { d: fmt(first.date, { weekday: 'long' }) })}</span>
          <h2>{title(first.session)}</h2>
          <div className="meta"><span><Clock size={15} /> {first.session.minutes} {t('min')}</span></div>
          {first.session.benchmark && <p className="small">{t('weekTest')}</p>}
        </div>
        <MovePhoto id={first.photo} frame={demoCount(first.photo) > 1 ? 1 : 0} />
      </div>
      <div className="week-rest">
        {rest.map((d) => (
          <div className="week-row" key={d.date}>
            <span className="week-date"><b>{asDate(d.date).getDate()}</b><span>{fmt(d.date, { weekday: 'short' })}</span></span>
            <span className="grow"><b>{title(d.session)}</b><span className="muted small">{d.session.minutes} {t('min')}</span></span>
            <MoveThumb id={d.photo} size={64} />
          </div>
        ))}
      </div>
      <p className="muted small">{t('weekRest')}</p>
    </>
  )
}

export default function Onboarding({ add = false, name = '', onDone, onCancel = onDone }) {
  const { state, update } = useStore()
  const { t } = useT()
  // A signed-in account has already chosen a language and given a name.
  const first = name ? [] : ['lang', 'who']
  const steps = [...(add ? ['who'] : first), 'goal', 'level', 'health', 'plan', 'week']
  const [i, setI] = useState(0)
  const [d, setD] = useState({ name: add ? '' : name.split(' ')[0], goal: 'active', level: 'beginner', days: 3, limits: [], quiet: false, length: null, kg: '', cm: '' })
  const [jid, setJid] = useState(null)
  const set = (patch) => setD((x) => ({ ...x, ...patch }))
  const step = steps[i]

  const rec = recommend(d)
  const others = JOURNEYS.filter((j) => j.id !== rec).slice(0, 3)
  const chosen = jid && (jid === rec || others.some((j) => j.id === jid)) ? jid : rec

  const data = {
    name: d.name.trim(), goal: d.goal, level: d.level, days: d.days, limits: d.limits, quiet: d.quiet, length: d.length || defaultLength(d.level),
    kg: Number(d.kg) || null, cm: Number(d.cm) || null, journeyId: chosen,
  }
  const preview = useMemo(() => (step === 'week' ? newProfile(data) : null), [step]) // eslint-disable-line react-hooks/exhaustive-deps

  const goTo = (n) => { setI(n); window.scrollTo(0, 0) }
  const next = () => {
    if (i < steps.length - 1) return goTo(i + 1)
    const p = newProfile(data)
    if (p.kg) p.weights.push({ date: dayStr(), kg: p.kg })
    update((s) => { s.profiles.push(p); s.activeId = p.id })
    onDone?.()
  }
  const back = () => (i > 0 ? goTo(i - 1) : onCancel?.())
  const toggleLimit = (id) => set({ limits: d.limits.includes(id) ? d.limits.filter((x) => x !== id) : [...d.limits, id] })
  const canNext = step !== 'who' || d.name.trim().length > 0

  if (step === 'lang') return (
    <Welcome title={<>{T('en', 'heroLine')}<span lang="hi" className="welcome-second">{T('hi', 'heroLine')}</span></>} top={(
      <div className="topbar"><span className="brandmark"><img src="./icon.svg" alt="" />{APP.name}</span></div>
    )}>
      <p className="center muted">Choose your language · अपनी भाषा चुनें</p>
      <div className="lang-pick" role="radiogroup" aria-label="Language · भाषा">
        {LANGS.map((l) => (
          <button key={l.code} lang={l.code} className={`opt ${state.lang === l.code ? 'on' : ''}`} role="radio" aria-checked={state.lang === l.code} onClick={() => update((s) => { s.lang = l.code })}>
            <b className="grow">{l.label}</b>{state.lang === l.code && <Check size={20} />}
          </button>
        ))}
      </div>
      <button className="btn lg" disabled={!state.lang} onClick={next}>Continue · आगे बढ़ें</button>
    </Welcome>
  )

  return (
    <div className="screen plain">
      <div className="topbar">
        {(i > 0 || add) && <button className="iconbtn" onClick={back} aria-label={t('back')}><ArrowLeft size={20} /></button>}
        <div className="progress-steps" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={i + 1}>{steps.map((s, n) => <i key={s} className={n <= i ? 'on' : ''} />)}</div>
      </div>

      {step === 'who' && (
        <>
          <div><h1>{t('whoTitle')}</h1><p className="muted">{t('whoSub')}</p></div>
          <input className="input" placeholder={t('namePh')} value={d.name} maxLength={24} onChange={(e) => set({ name: e.target.value })} autoComplete="given-name" />
        </>
      )}

      {step === 'goal' && (
        <>
          <h1>{t('goalTitle')}</h1>
          <div className="stack" role="radiogroup" aria-label={t('goalTitle')}>
            {GOALS.map(([id, photo]) => <PhotoOption key={id} photo={photo} on={d.goal === id} onClick={() => set({ goal: id })} title={t('goal_' + id)} sub={t(`goal_${id}_d`)} />)}
          </div>
        </>
      )}

      {step === 'level' && (
        <>
          <h1>{t('levelTitle')}</h1>
          <div className="stack low" role="radiogroup" aria-label={t('levelTitle')}>
            {LEVELS.map(([id, photo]) => <PhotoOption key={id} photo={photo} on={d.level === id} onClick={() => set({ level: id })} title={t('level_' + id)} sub={t(`level_${id}_d`)} />)}
          </div>
          <div><h2 className="h3">{t('daysTitle')}</h2><p className="muted small">{t('daysSub')}</p></div>
          <div className="pills even">
            {[2, 3, 4, 5, 6].map((n) => <button key={n} className={`pill ${d.days === n ? 'on' : ''}`} onClick={() => set({ days: n })}>{n}</button>)}
          </div>
          <div><h2 className="h3">{t('lengthTitle')}</h2><p className="muted small">{t('lengthSub')}</p></div>
          <div className="seg">
            {LENGTHS.map((n) => <button key={n} className={(d.length || defaultLength(d.level)) === n ? 'on' : ''} onClick={() => set({ length: n })}>{t('lengthN', { n })}{defaultLength(d.level) === n && <small>{t('suggested')}</small>}</button>)}
          </div>
        </>
      )}

      {step === 'health' && (
        <>
          <div><h1>{t('healthTitle')}</h1><p className="muted">{t('healthSub')}</p></div>
          <div className="limit-grid">
            {LIMITS.map((id) => (
              <button key={id} className={`opt ${d.limits.includes(id) ? 'on' : ''}`} aria-pressed={d.limits.includes(id)} onClick={() => toggleLimit(id)}>
                <b className="grow">{t('limit_' + id)}</b>{d.limits.includes(id) && <Check size={18} />}
              </button>
            ))}
            <button className={`opt wide ${d.limits.length === 0 ? 'on' : ''}`} aria-pressed={d.limits.length === 0} onClick={() => set({ limits: [] })}>
              <b className="grow">{t('limit_none')}</b>{d.limits.length === 0 && <Check size={18} />}
            </button>
          </div>
          <button className={`opt ${d.quiet ? 'on' : ''}`} onClick={() => set({ quiet: !d.quiet })} role="switch" aria-checked={d.quiet}>
            <span className="grow"><b>{t('quietHome')}</b><span className="muted small">{t('quietHomeD')}</span></span>
            <span className={`switch ${d.quiet ? 'on' : ''}`} />
          </button>
          <div><h2 className="h3">{t('bodyTitle')} <span className="muted small">({t('optional')})</span></h2><p className="muted small">{t('bodySub')}</p></div>
          <div className="row" style={{ gap: 10 }}>
            <label className="field grow">{t('cm')}<input className="input" inputMode="numeric" value={d.cm} onChange={(e) => set({ cm: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>
            <label className="field grow">{t('kg')}<input className="input" inputMode="decimal" value={d.kg} onChange={(e) => set({ kg: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) })} /></label>
          </div>
          <p className="note warn small">{t('doctorNote')}</p>
        </>
      )}

      {step === 'plan' && (
        <>
          <div><h1>{t('planTitle')}</h1><p className="muted">{t('planSub')}</p></div>
          <JourneyOption j={JMAP[rec]} on={chosen === rec} onClick={() => setJid(rec)} badge={t('recommended')} />
          {others.length > 0 && <h2 className="h3">{t('otherOptions')}</h2>}
          {others.map((j) => <JourneyOption key={j.id} j={j} on={chosen === j.id} onClick={() => setJid(j.id)} />)}
        </>
      )}

      {step === 'week' && preview && <FirstWeek profile={preview} />}

      <div className="spacer" />
      {/* On the health step the button waits below the doctor's note, so the note is not skipped. */}
      <div className={step === 'health' ? '' : 'sticky-cta fade'}><button className="btn lg" disabled={!canNext} onClick={next}>{step === 'week' ? t('seeToday') : t('continue')}</button></div>
    </div>
  )
}
