import { useMemo, useState } from 'react'
import { VolumeX, Maximize2 } from 'lucide-react'
import { useStore, activeProfile, dayStr } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import { EX } from '../data/exercises.js'
import { adaptChange } from '../lib/coach.js'
import { buzz } from '../lib/media.js'
import Sheet from '../components/Sheet.jsx'

const NONE = {}
export const todayAdapt = (p) => (p.adapt && p.adapt.date === dayStr() ? p.adapt : NONE)
export const adaptCount = (a) => (a.quiet ? 1 : 0) + (a.tight ? 1 : 0) + (a.time ? 1 : 0) + (a.sore?.length ? 1 : 0)

const PARTS = ['knees', 'back', 'shoulders', 'wrists']

// The name of a move without what stands in brackets behind it.
export const shortName = (name) => name.replace(/\s*\([^)]*\)/g, '')

// "15 min instead of 44 · same 4 main moves · no drill"
function changeWords(c, now, t, L) {
  const name = (id) => shortName(L(EX[id].name))
  const [a, b] = c.min
  const out = [a === b ? t('live_minSame', { b }) : t('live_min', { a, b })]
  const main = [...new Set(now.steps.filter((s) => s.section === 'core' && s.block === 1).map((s) => s.ex))]
  const more = c.swaps.length + c.gone.length - 1
  if (c.swaps.length) out.push(t(more ? 'live_swapMore' : 'live_swap', { x: name(c.swaps[0].to), y: name(c.swaps[0].id), n: more }))
  else if (c.gone.length || c.added.length) out.push(t('live_newMoves', { x: main.map(name).join(', ') }))
  else out.push(t('live_moves', { n: main.length }))
  for (const x of c.cut) out.push(t({ drill: 'live_noDrill', skill: 'live_noSkill', extra: 'live_noExtra' }[x]))
  return out.join(' · ')
}

// What today is like, and what that does to the workout. For today only.
//   build  (choices) => the session they give; with it the sheet says what would change
export function AdaptSheet({ canShorten = true, build, onClose }) {
  const { state, update } = useStore()
  const { t, L } = useT()
  const p = activeProfile(state)
  const was = adaptCount(todayAdapt(p))
  const [a, setA] = useState(() => ({ quiet: false, tight: false, time: 0, sore: [], ...todayAdapt(p) }))
  const set = (patch) => setA((x) => ({ ...x, ...patch }))
  const n = adaptCount(a)
  const usual = useMemo(() => build?.({}), []) // eslint-disable-line react-hooks/exhaustive-deps
  const now = useMemo(() => (build && n ? build(a) : usual), [a]) // eslint-disable-line react-hooks/exhaustive-deps
  const line = useMemo(() => {
    if (!now) return null
    if (!n) return t('live_none', { n: usual.minutes })
    const c = adaptChange(usual, now)
    return c.same ? t('live_fits') : changeWords(c, now, t, L)
  }, [now]) // eslint-disable-line react-hooks/exhaustive-deps
  const apply = () => {
    if (n || was) { buzz(10); update((s) => { activeProfile(s).adapt = n ? { ...a, date: dayStr() } : null }) }
    onClose()
  }
  const toggle = (k, icon, title, sub) => (
    <button className={`opt ${a[k] ? 'on' : ''}`} onClick={() => set({ [k]: !a[k] })} role="switch" aria-checked={!!a[k]}>
      <span className="opt-icon">{icon}</span>
      <span className="grow"><b>{title}</b><span className="muted small">{sub}</span></span>
      <span className={`switch ${a[k] ? 'on' : ''}`} />
    </button>
  )
  return (
    <Sheet onClose={onClose}>
      <h2 className="adapt-q">{t('adaptTitle')}</h2>
      {toggle('quiet', <VolumeX size={20} />, t('askQuiet'), t('askQuietD'))}
      {toggle('tight', <Maximize2 size={20} />, t('askTight'), t('askTightD'))}
      {canShorten && (
        <div className="stack adapt-part">
          <h3>{t('askTime')}</h3>
          <div className="seg">{[0, 20, 15].map((m) => <button key={m} aria-pressed={a.time === m} className={a.time === m ? 'on' : ''} onClick={() => set({ time: m })}>{t('time_' + m)}</button>)}</div>
        </div>
      )}
      <div className="stack adapt-part">
        <h3>{t('askSore')}</h3>
        <div className="pills">
          {PARTS.map((part) => (
            <button key={part} aria-pressed={a.sore.includes(part)} className={`pill ${a.sore.includes(part) ? 'on' : ''}`} onClick={() => set({ sore: a.sore.includes(part) ? a.sore.filter((x) => x !== part) : [...a.sore, part] })}>{t('part_' + part)}</button>
          ))}
        </div>
        {a.sore.length > 0 && <p className="muted small">{t('soreNote')}</p>}
      </div>
      <div className="adapt-end">
        {line && <p className="adapt-line" role="status">{line}</p>}
        <button className="btn" onClick={apply}>{t(!n && was ? 'useFull' : 'useThis')}</button>
      </div>
    </Sheet>
  )
}
