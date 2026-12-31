import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react'
import { Sparkles, Map as MapIcon, Dumbbell, BarChart3, User } from 'lucide-react'
import { useStore, activeProfile, stats, dayStr, addDays } from './lib/store.jsx'
import { useT } from './lib/i18n.js'
import { JMAP, PMAP, pbKey } from './data/journeys.js'
import { totalSessions, daysPerWeek, mainMoves } from './lib/plan.js'
import { ENOUGH, hasStruck, dropStruck } from './lib/result.js'
import { keepLive } from './lib/live.js'
import { startHistory, pushScreen, swapScreen, resetScreen, goBack } from './lib/back.js'
import { move } from './lib/move.js'
import { tidyLink } from './lib/start.js'
import Onboarding from './screens/Onboarding.jsx'
import { SignIn, Details, Splash } from './screens/Account.jsx'
import { useAccount } from './lib/account.jsx'
import Session, { getPlayer } from './screens/Session.jsx'
import { unlock } from './lib/sound.js'
import { Home } from './screens/Home.jsx'
import { Journeys, JourneyDetail } from './screens/Journeys.jsx'
import { Explore } from './screens/Train.jsx'
import { Finish, Short, Gone, Calibrate, Recap } from './screens/Finish.jsx'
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
  // Puts a screen on, with a movement or at once, at the top or where it was left.
  const place = useRef(0)
  const show = useCallback((r, kind, y = 0) => move(kind, () => { place.current = y; setRoute(r) }), [])
  useLayoutEffect(() => { window.scrollTo(0, place.current) }, [route])
  // Browser history drives navigation so the Android back button works.
  useEffect(() => startHistory(show), [show])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.classList.toggle('big', !!state.settings.bigText)
  }, [lang, state.settings.bigText])
  useEffect(() => { setOnboarded(!!profile) }, [profile])
  useEffect(() => { if (acct.status !== 'in') { resetScreen({ name: 'home' }); show({ name: 'home' }) } }, [acct.status, show])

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

  // A second tap on a button whose page is on its way is not a second page.
  const coming = useRef(null)
  const starting = useRef(false)
  useEffect(() => { coming.current = null; starting.current = false }, [route])
  const send = useCallback((r, put, kind) => {
    const id = JSON.stringify(r)
    if (coming.current === id) return
    coming.current = id
    put(r)
    show(r, kind)
  }, [show])
  const go = useCallback((name, params = {}, kind = 'deeper') => send({ name, ...params }, pushScreen, kind), [send])
  const swap = useCallback((name, params = {}, kind) => send({ name, ...params }, swapScreen, kind), [send])
  const resuming = useRef(null) // the workout being carried on, until it is left or finished
  const resume = (live) => { unlock(); resuming.current = live; go('session', { ...live.route, resume: true }, 'rise') }
  // Straight into the player, without the page before a workout; that page is what a way back to it shows.
  const train = (params) => { unlock(); starting.current = true; go('session', params, 'rise') }
  const home = useCallback((kind) => { resuming.current = null; send({ name: 'home' }, resetScreen, kind) }, [send])
  // nav.go and nav.swap take the movement last ('deeper', 'back', 'rise', 'drop'; see lib/move.js).
  // go: deeper unless told otherwise. swap: at once unless told otherwise.
  const nav = { go, swap, home: () => home(), resume, train, back: goBack, tab: (name) => (isTab(route.name) ? swap(name) : go(name)) }

  // With accounts on, nobody trains without signing in; the first sign-in also asks for contact details.
  if (acct.status === 'loading') return <div className="app"><Splash /></div>
  if (acct.status === 'out') return <div className="app"><SignIn /></div>
  if (acct.status === 'syncing') return <div className="app"><Splash text={t('loadingProgress')} /></div>
  if (acct.status === 'offline') return <div className="app"><Splash text={t('authErrNetwork')} onRetry={acct.retry} /></div>
  if (acct.status === 'in' && !acct.account?.created) return <div className="app"><Details /></div>
  if (!alone && (!onboarded || !profile)) return <div className="app"><Onboarding name={acct.account?.name} onDone={() => { setOnboarded(true); swap('home') }} /></div>

  const finish = ({ live, seconds, coreSeconds, reps, rounds, done, sets, land, share, clean, skipped, away, tempo, doubt }) => {
    const { route: from, session: ses, date } = live
    const tpl = from.jid ? JMAP[from.jid] : null
    const index = from.idx || 0
    // Always saved to the person who started it, whoever is open now.
    if (!state.profiles.some((x) => x.id === live.profileId)) { swap('gone', { who: live.name }, 'rise'); return }
    if (share < ENOUGH) { swap('short', { jid: from.jid, pid: from.pid, idx: index, split: from.split }, 'rise'); return }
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
      const entry = { id: hid, date, title: ses.title, jid: from.jid || null, idx: from.jid ? index : null, pid, split: pid ? ses.split : null, format: ses.format, minutes, seconds, time, kcal, points, pb, reps, goal: p.days, trees: ses.trees, plan: ses.plan, light: ses.light, quiet: ses.quiet, moves: mainMoves(ses), done: done || {}, sets, land, work: Math.round(ses.work * share) }
      if (doubt) entry.doubt = doubt // asked about at the finish, or when it is rated later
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
    swap('finish', { hid }, 'rise')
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
        ? <Session key={live ? 'live' : `${jid}${pid}${idx}`} tpl={tpl} index={idx || 0} split={split} route={{ jid, pid, idx: idx || 0 }} resume={live} start={starting.current} onPlay={() => setPlaying(true)} onBack={nav.back} onLeave={() => home('drop')} onFinish={finish} />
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
