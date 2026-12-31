import { useState } from 'react'
import { VolumeX, Maximize2 } from 'lucide-react'
import { useStore, activeProfile, dayStr } from '../lib/store.jsx'
import { useT } from '../lib/i18n.js'
import Sheet from '../components/Sheet.jsx'

export const todayAdapt = (p) => (p.adapt && p.adapt.date === dayStr() ? p.adapt : {})
export const adaptCount = (a) => (a.quiet ? 1 : 0) + (a.tight ? 1 : 0) + (a.time ? 1 : 0) + (a.sore?.length ? 1 : 0)

const PARTS = ['knees', 'back', 'shoulders', 'wrists']

// "Adapt session": today's real-world constraints. Saved for today only.
export function AdaptSheet({ canShorten = true, onClose }) {
  const { state, update } = useStore()
  const { t } = useT()
  const p = activeProfile(state)
  const [a, setA] = useState(() => ({ quiet: false, tight: false, time: 0, sore: [], ...todayAdapt(p) }))
  const set = (patch) => setA((x) => ({ ...x, ...patch }))
  const apply = () => { update((s) => { activeProfile(s).adapt = { ...a, date: dayStr() } }); onClose() }
  const Toggle = ({ k, icon, title, sub }) => (
    <button className={`opt ${a[k] ? 'on' : ''}`} onClick={() => set({ [k]: !a[k] })} role="switch" aria-checked={a[k]}>
      <span className="opt-icon">{icon}</span>
      <span className="grow"><b>{title}</b><span className="muted small">{sub}</span></span>
      <span className={`switch ${a[k] ? 'on' : ''}`} />
    </button>
  )
  return (
    <Sheet onClose={onClose}>
      <div><h2>{t('adaptTitle')}</h2><p className="muted small">{t('adaptSub')}</p></div>
      <Toggle k="quiet" icon={<VolumeX size={20} />} title={t('optQuiet')} sub={t('optQuietD')} />
      <Toggle k="tight" icon={<Maximize2 size={20} />} title={t('optTight')} sub={t('optTightD')} />
      {canShorten && (
        <div className="stack" style={{ gap: 6 }}>
          <h3 className="eyebrow">{t('optTime')}</h3>
          <div className="seg">{[0, 20, 15].map((m) => <button key={m} className={a.time === m ? 'on' : ''} onClick={() => set({ time: m })}>{t('time_' + m)}</button>)}</div>
        </div>
      )}
      <div className="stack" style={{ gap: 6 }}>
        <h3 className="eyebrow">{t('optSore')}</h3>
        <div className="pills">
          {PARTS.map((part) => (
            <button key={part} className={`pill ${a.sore.includes(part) ? 'on' : ''}`} onClick={() => set({ sore: a.sore.includes(part) ? a.sore.filter((x) => x !== part) : [...a.sore, part] })}>{t('part_' + part)}</button>
          ))}
        </div>
      </div>
      <button className="btn" onClick={apply}>{t('applyAdapt')}</button>
    </Sheet>
  )
}
