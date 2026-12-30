import { useEffect, useRef, useState, useCallback } from 'react'
import { Sparkles, Map as MapIcon, Dumbbell, BarChart3, User } from 'lucide-react'
import { useStore, activeProfile, stats, dayStr, addDays } from './lib/store.jsx'
import { useT } from './lib/i18n.js'
import { JMAP, PMAP, pbKey } from './data/journeys.js'
import { totalSessions, daysPerWeek, mainMoves } from './lib/plan.js'
import { ENOUGH, hasStruck, dropStruck } from './lib/result.js'
import { keepLive } from './lib/live.js'
import { startHistory, pushScreen, swapScreen, resetScreen } from './lib/back.js'
import { tidyLink } from './lib/start.js'
import Onboarding from './screens/Onboarding.jsx'
import { SignIn, Details, Splash } from './screens/Account.jsx'
import { useAccount } from './lib/account.jsx'
import Session, { getPlayer } from './screens/Session.jsx'
import { unlock } from './lib/sound.js'
import { Home, Journeys, JourneyDetail, Explore, Finish, Short, Gone, Calibrate, Recap } from './screens/Main.jsx'
import { Progress, Profile, Paywall } from './screens/Me.jsx'

const TABS = [['home', Sparkles], ["journeys", MapIcon], ['explore', Dumbbell], ['progress', BarChart3], ['profile', User]]
const isTab = (n) => TABS.some(([t]) => t === n)

// Draws the app again when the day changes: at midnight, and on coming back to it later.
function useToday() {
  const [today, setToday] = useState(dayStr)
  useEffect(() => {
    let timer
    const check = () => {
      setToday(dayStr())
      clearTimeout(timer)
      const [y, m, d] = addDays(dayStr(), 1).split('-').map(Number)
      timer = setTimeout(check, new Date(y, m - 1, d) - Date.now() + 500)
    }
    const seen = () => { if (document.visibilityState === 'visible') check() }
    check()
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('focus', check)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', seen); window.removeEventListener('focus', check) }
  }, [])
  return today
}

export default function App() {
  const today = useToday()
  const { state, update } = useStore()
  const { t, lang } = useT()
  const [route, setRoute] = useState({ name: 'home' })
  const [onboarded, setOnboarded] = useState(() => state.profiles.length > 0)
  const profile = activeProfile(state)
  const acct = useAccount()

  useEffect(() => tidyLink(acct.status === 'in' || acct.status === 'off'), [acct.status])
  // Browser history drives navigation so the Android back button works.
  useEffect(() => startHistory(setRoute), [])
  useEffect(() => { window.scrollTo(0, 0) }, [route])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.classList.toggle('big', !!state.settings.bigText)
  }, [lang, state.settings.bigText])
  useEffect(() => { setOnboarded(!!profile) }, [profile])
  useEffect(() => { if (acct.status !== 'in') { resetScreen({ name: 'home' }); setRoute({ name: 'home' }) } }, [acct.status])

  // The player's code, once the first screen is up and idle; again when the connection comes back.
  useEffect(() => {
    if (!profile) return
    const get = () => getPlayer().catch(() => {})
    const id = setTimeout(() => (window.requestIdleCallback || setTimeout)(get), 1500)
    window.addEventListener('online', get)
    return () => { clearTimeout(id); window.removeEventListener('online', get) }
  }, [!profile])

  // A copy from another phone can bring back a Peak time that was removed here: take it off again.
  useEffect(() => { if (profile && hasStruck(profile)) update((s) => s.profiles.forEach(dropStruck)) }, [profile, update])

  // Unfinished workouts of someone who is no longer here go too.
  useEffect(() => { keepLive(state.profiles.map((p) => p.id)) }, [state.profiles])
  // A workout goes on to its end even if the profile is removed on another phone meanwhile.
  const [playing, setPlaying] = useState(false)
  useEffect(() => { if (route.name !== 'session') setPlaying(false) }, [route])
  const alone = (playing && route.name === 'session') || route.name === 'gone'

  const go = useCallback((name, params = {}) => { const r = { name, ...params }; pushScreen(r); setRoute(r) }, [])
  const swap = useCallback((name, params = {}) => { const r = { name, ...params }; swapScreen(r); setRoute(r) }, [])
  const resuming = useRef(null) // the workout being carried on, until it is left or finished
  const resume = (live) => { unlock(); resuming.current = live; go('session', { ...live.route, resume: true }) }
  const home = useCallback(() => { resuming.current = null; const r = { name: 'home' }; resetScreen(r); setRoute(r) }, [])
  const nav = { go, swap, home, resume, back: () => history.back(), tab: (name) => (isTab(route.name) ? swap(name) : go(name)) }

  // With accounts on, nobody trains without signing in; the first sign-in also asks for contact details.
  if (acct.status === 'loading') return <div className="app"><Splash /></div>
  if (acct.status === 'out') return <div className="app"><SignIn /></div>
  if (acct.status === 'syncing') return <div className="app"><Splash text={t('loadingProgress')} /></div>
  if (acct.status === 'offline') return <div className="app"><Splash text={t('authErrNetwork')} onRetry={acct.retry} /></div>
  if (acct.status === 'in' && !acct.account?.created) return <div className="app"><Details /></div>
  if (!alone && (!onboarded || !profile)) return <div className="app"><Onboarding name={acct.account?.name} onDone={() => { setOnboarded(true); swap('home') }} /></div>

  const finish = ({ live, seconds, coreSeconds, reps, rounds, done, share, clean, skipped, away, tempo }) => {
    const { route: from, session: ses, date } = live
    const tpl = from.jid ? JMAP[from.jid] : null
    const index = from.idx || 0
    // Always saved to the person who started it, whoever is open now.
    if (!state.profiles.some((x) => x.id === live.profileId)) { swap('gone', { who: live.name }); return }
    if (share < ENOUGH) { swap('short', { jid: from.jid, pid: from.pid, idx: index, split: from.split }); return }
    const minutes = Math.max(1, Math.round(seconds / 60))
    const kcal = Math.round(ses.kcalPerSec * seconds)
    const hid = Date.now()
    update((s) => {
      const p = s.profiles.find((x) => x.id === live.profileId)
      if (!p) return
      s.activeId = p.id
      const st = stats(p)
      const firstToday = !st.days.has(date)
      p.pbs = p.pbs || {}
      // Any for-time session on a Peak (a benchmark inside a journey, or a Peak on its own) can set a
      // time, as long as every move of it was done. The first one is a starting time, not a record.
      const pid = ses.forTime ? ses.peakId : null
      const key = pid ? pbKey(pid, ses.split) : null
      const time = pid && clean && !away ? Math.max(1, coreSeconds) : null
      const prev = time ? p.pbs[key] || null : null
      const first = !!time && !prev
      const pb = !!prev && time < prev
      if (first || pb) p.pbs[key] = time
      const points = minutes * 10 + (firstToday ? 20 + Math.min(st.streak, 7) * 5 : 0) + (first || pb ? 50 : 0)
      const entry = { id: hid, date, title: ses.title, jid: from.jid || null, idx: from.jid ? index : null, pid, split: pid ? ses.split : null, format: ses.format, minutes, seconds, time, kcal, points, pb, reps, goal: p.days, trees: ses.trees, plan: ses.plan, light: ses.light, quiet: ses.quiet, moves: mainMoves(ses), done: done || {} }
      if (first) entry.first = true
      if (pb) entry.prev = prev
      if (pid && !time) entry.noTime = clean ? 'break' : 'skip'
      if (skipped) entry.skipped = skipped
      if (ses.format === 'amrap') entry.loops = rounds
      p.history.push(entry)
      p.points += points
      if (tempo) p.tempo = { ...p.tempo, ...tempo }
      if (tpl && (p.progress[tpl.id] || 0) === index) {
        p.progress[tpl.id] = index + 1
        const dpw = daysPerWeek(tpl, p)
        if ((index + 1) % dpw === 0) entry.weekDone = (index + 1) / dpw
        if (index + 1 >= totalSessions(tpl, p) && !p.completed.includes(tpl.id)) p.completed.push(tpl.id)
      }
    })
    swap('finish', { hid })
  }

  let body
  switch (route.name) {
    case 'journeys': body = <Journeys nav={nav} />; break
    case 'journey': body = <JourneyDetail jid={route.jid} nav={nav} />; break
    case 'explore': body = <Explore nav={nav} part={route.part} />; break
    case 'progress': body = <Progress />; break
    case 'profile': body = <Profile nav={nav} />; break
    case 'paywall': body = <Paywall nav={nav} />; break
    case 'finish': body = <Finish hid={route.hid} nav={nav} />; break
    case 'short': body = <Short route={route} nav={nav} />; break
    case 'gone': body = <Gone name={route.who} nav={nav} />; break
    case 'calibrate': body = <Calibrate hid={route.hid} nav={nav} />; break
    case 'recap': body = <Recap hid={route.hid} nav={nav} />; break
    case 'addProfile': body = <Onboarding add onCancel={nav.back} onDone={() => swap('home')} />; break
    case 'session': {
      const { jid, pid, idx, split } = route
      const live = route.resume ? resuming.current : null
      const tpl = jid ? JMAP[jid] : PMAP[pid]
      body = tpl
        ? <Session key={live ? 'live' : `${jid}${pid}${idx}`} tpl={tpl} index={idx || 0} split={split} route={{ jid, pid, idx: idx || 0 }} resume={live} onPlay={() => setPlaying(true)} onBack={nav.back} onLeave={home} onFinish={finish} />
        : <Home nav={nav} today={today} />
      break
    }
    default: body = <Home nav={nav} today={today} />
  }

  return (
    <div className="app">
      {body}
      {isTab(route.name) && (
        <nav className="tabbar">
          {TABS.map(([name, Icon]) => (
            <button key={name} className={route.name === name ? 'on' : ''} onClick={() => nav.tab(name)}>
              <Icon size={22} />{t('tab_' + name)}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}
