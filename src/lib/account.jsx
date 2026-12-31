import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { useStore, revive, keepView, dayStr } from './store.jsx'
import { merge, content, covers, pack } from './merge.js'
import * as cloud from './cloud.js'
import { keepLive } from './live.js'
import { APP } from '../config.js'

// Who is signed in, their account details, and keeping their progress backed up.
// status: 'off' (accounts not configured) | 'loading' | 'out' | 'syncing' | 'offline' | 'in'
// backup: 'saved' | 'waiting' (changes not in the cloud yet) | 'failed'
//
// Every save reads the cloud copy, merges it with this phone and writes the result only if it
// differs (see merge.js), so no phone can write over progress it has not seen.
const Ctx = createContext(null)

// ---------- kept on this phone ----------
// { uid, account, dirty: account details not saved yet, synced: a cloud copy has been seen }
const KEY = 'ojasfit_account'
const readCache = (uid) => { try { const a = JSON.parse(localStorage.getItem(KEY)); return a?.uid === uid && a.account?.created ? a : null } catch { return null } }
const writeCache = (c) => { try { localStorage.setItem(KEY, JSON.stringify(c)) } catch { /* storage full or blocked */ } }
// Tells landing/gate.js, which runs before anything is drawn, that someone is signed in here.
const mark = (on) => { try { if (on) localStorage.setItem('ojasfit_signed', '1'); else localStorage.removeItem('ojasfit_signed') } catch { /* ignore */ } }
const forget = (key = KEY) => { try { localStorage.removeItem(key) } catch { /* ignore */ } }

// If someone else signs in on a phone that still holds another person's progress (their login ended
// without a sign-out), that progress is put aside and joins their account when they come back.
const ASIDE = 'ojasfit_aside'
const putAside = (s) => { if (s.profiles.length) try { localStorage.setItem(ASIDE, JSON.stringify(s)) } catch { /* storage full */ } }
const readAside = (uid) => { try { const s = JSON.parse(localStorage.getItem(ASIDE)); return s?.owner === uid ? revive(s) : null } catch { return null } }

// An email belongs to one account at a time: a new account with it means the old one was deleted.
const replaced = (old, u) => {
  try { const c = JSON.parse(localStorage.getItem(KEY)); return c.uid === old && c.account.via === 'password' && u.via === 'password' && c.account.email.toLowerCase() === u.email.toLowerCase() } catch { return false }
}

const within = (ms, work) => {
  let t
  return Promise.race([work, new Promise((_, no) => { t = setTimeout(() => no(new Error('network timeout')), ms) })]).finally(() => clearTimeout(t))
}
const trained = (p) => p.history.length > 0 || p.weights.length > 0

// One round trip: bring in the cloud copy, send back what it was missing.
async function exchange(uid, mine, { changed = false, first = false } = {}) {
  const cache = readCache(uid)
  const today = dayStr()
  let merged, account
  await within(20000, cloud.syncUser(uid, {
    changed,
    known: !!cache?.synced,
    plan: (saved) => {
      const theirs = saved?.data ? { ...revive(saved.data), owner: uid } : null
      // An unused profile made before signing in is only clutter next to the real ones.
      const ours = first && theirs?.profiles.length ? { ...mine, profiles: mine.profiles.filter(trained) } : mine
      merged = theirs ? merge(theirs, ours) : ours
      const write = {}
      if (cache && (cache.dirty || !saved?.account?.created)) write.account = cache.account
      account = write.account || saved?.account || null
      if (theirs ? !covers(theirs, merged, today) : merged.profiles.length) write.data = pack(keepView(merged, mine), today)
      return Object.keys(write).length ? write : null
    },
  }))
  const now = readCache(uid)
  const dirty = !!now?.dirty && JSON.stringify(now.account) !== JSON.stringify(account) // edited meanwhile
  if (account?.created && !dirty) writeCache({ uid, account, synced: true })
  return { merged, account: dirty ? now.account : account, dirty }
}

export function AccountProvider({ children }) {
  const { state, replace, absorb } = useStore()
  // A phone that already holds this account's progress opens straight away; signing in is checked behind it.
  const [start] = useState(() => (cloud.ACCOUNTS_ON && state.owner ? readCache(state.owner) : null))
  const [status, setStatus] = useState(!cloud.ACCOUNTS_ON ? 'off' : start ? 'in' : 'loading')
  const [user, setUser] = useState(() => start && { uid: start.uid, name: '', phone: '', email: start.account.email, via: start.account.via })
  const [account, setAccountState] = useState(start?.account || null)
  const [backup, setBackup] = useState('waiting')
  const latest = useRef(state)
  latest.current = state
  const live = useRef(null) // uid once the login is confirmed; nothing is sent before that
  const inCloud = useRef(null) // content known to be in the cloud
  const job = useRef(null)
  const timer = useRef(null)
  const tries = useRef(0)
  const at = useRef(0) // when the last sync finished
  const turn = useRef(0)

  const changed = useCallback(() => inCloud.current !== null && content(latest.current, dayStr()) !== inCloud.current, [])

  // Resolves once everything on this phone is in the cloud; rejects when that did not work.
  const sync = useCallback((uid) => (job.current ||= (async () => {
    try {
      for (;;) {
        const mine = latest.current
        if (live.current !== uid || mine.owner !== uid) throw new Error('not signed in')
        const got = await exchange(uid, mine, { changed: changed() })
        if (live.current !== uid) return
        if (got.account?.created) setAccountState(got.account)
        absorb(got.merged)
        inCloud.current = content(got.merged, dayStr())
        if (latest.current === mine && !got.dirty) break // otherwise something changed meanwhile: go again
      }
      at.current = Date.now(); tries.current = 0
      setBackup('saved')
    } catch (e) {
      if (live.current === uid) setBackup(navigator.onLine === false ? 'waiting' : 'failed')
      if (cloud.loginGone(e)) cloud.signOut().catch(() => {})
      throw e
    } finally { job.current = null }
  })()), [absorb, changed])

  // Sync now, and keep trying (less and less often) until it works.
  const attempt = useCallback((uid) => {
    clearTimeout(timer.current)
    sync(uid).catch(() => {
      if (live.current !== uid) return
      timer.current = setTimeout(() => attempt(uid), Math.min(600, 15 * 2 ** tries.current++) * 1000)
    })
  }, [sync])

  // Called when someone is signed in: at opening, after signing in, and on "Try again".
  const enter = useCallback(async (u) => {
    const me = ++turn.current // a slow answer to an earlier try must not undo what happened since
    live.current = u.uid
    const mine = latest.current
    const cache = readCache(u.uid)
    if (mine.owner === u.uid && cache) { setAccountState(cache.account); setStatus('in'); attempt(u.uid); return }
    setStatus('syncing')
    const slow = setTimeout(() => { if (turn.current === me) setStatus('offline') }, 8000)
    try {
      // Progress on this phone that belongs to someone else is never mixed into this account.
      const foreign = mine.owner && mine.owner !== u.uid
      if (foreign && !replaced(mine.owner, u)) putAside(mine)
      let ours = foreign ? revive({ lang: mine.lang, owner: u.uid }) : { ...mine, owner: u.uid }
      const left = readAside(u.uid)
      if (left) ours = merge(ours, left)
      const got = await exchange(u.uid, ours, { first: !mine.owner })
      if (turn.current !== me || live.current !== u.uid) return
      if (left) forget(ASIDE)
      inCloud.current = content(got.merged, dayStr())
      // The language chosen on this phone, or else the one this person used before.
      replace({ ...keepView(got.merged, ours), lang: ours.lang || got.account?.lang || got.merged.lang || 'en' })
      setAccountState(got.account || { name: u.name, email: u.email, phone: u.phone, via: u.via })
      setBackup('saved')
      setStatus('in')
    } catch (e) {
      // Without the saved copy we cannot tell what is there, so wait for a connection rather than guess.
      if (cloud.loginGone(e)) cloud.signOut().catch(() => {})
      else if (turn.current === me) setStatus('offline')
    } finally { clearTimeout(slow) }
  }, [attempt, replace])

  // Leaves this phone empty for the next person; the progress stays in the account.
  const leave = useCallback(() => {
    live.current = null; inCloud.current = null
    clearTimeout(timer.current)
    forget()
    forget(APP.storageKey + '_damaged')
    keepLive([])
    replace({ lang: latest.current.lang, settings: latest.current.settings })
    setStatus('out')
  }, [replace])

  // The login ended without a sign-out here. If the account was deleted, nothing of it stays on this
  // phone; in every other case the progress waits here for the person to come back.
  const checkGone = useCallback(async (uid) => {
    if (!uid || !(await cloud.wasDeleted(uid))) return
    if (readAside(uid)) forget(ASIDE)
    if (latest.current.owner === uid) leave()
  }, [leave])

  useEffect(() => {
    if (!cloud.ACCOUNTS_ON) return
    let stop = () => {}
    let alive = true
    // Never sit on the logo: after a while, say so and offer to try again.
    const slow = setTimeout(() => setStatus((s) => (s === 'loading' ? 'offline' : s)), 8000)
    cloud.watchUser((u) => {
      if (!alive) return
      mark(!!u)
      if (!u) { live.current = null; inCloud.current = null; setUser(null); setAccountState(null); setStatus('out'); checkGone(latest.current.owner); return }
      setUser(u)
      enter(u)
    }).then((fn) => { if (alive) stop = fn; else fn() }).catch(() => { setBackup('failed'); setStatus((s) => (s === 'loading' ? 'offline' : s)) })
    return () => { alive = false; clearTimeout(slow); stop() }
  }, [enter, checkGone])

  // Back up a few seconds after each change.
  useEffect(() => {
    if (status !== 'in' || !user || state.owner !== user.uid) return
    if (content(state, dayStr()) === inCloud.current) return
    setBackup((b) => (b === 'failed' ? b : 'waiting'))
    clearTimeout(timer.current)
    timer.current = setTimeout(() => attempt(user.uid), 2500)
  }, [state, status, user, attempt])

  // Right away when the app goes to the background; again when it returns or the connection does.
  useEffect(() => {
    if (status !== 'in' || !user) return
    const onView = () => {
      if (live.current !== user.uid) return
      if (document.visibilityState === 'hidden' ? changed() : changed() || Date.now() - at.current > 60000) attempt(user.uid)
    }
    const onLine = () => { if (live.current === user.uid) attempt(user.uid) }
    document.addEventListener('visibilitychange', onView)
    window.addEventListener('online', onLine)
    return () => { document.removeEventListener('visibilitychange', onView); window.removeEventListener('online', onLine) }
  }, [status, user, attempt, changed])
  useEffect(() => () => clearTimeout(timer.current), [])

  const retry = useCallback(() => { if (live.current && user) enter(user); else location.reload() }, [user, enter])
  const saveNow = useCallback(async () => {
    if (!live.current) { location.reload(); return }
    clearTimeout(timer.current)
    setBackup('waiting')
    attempt(live.current)
  }, [attempt])

  // Saved on this phone at once and sent with the next sync.
  const setAccount = useCallback(async (a) => {
    const next = { ...a, lang: a.lang || latest.current.lang || 'en', via: user.via, created: a.created || new Date().toISOString() }
    writeCache({ uid: user.uid, account: next, dirty: true, synced: !!readCache(user.uid)?.synced })
    setAccountState(next)
    setBackup('waiting')
    if (live.current === user.uid) attempt(user.uid)
  }, [user, attempt])

  // A change of language is remembered in the account, for the next phone.
  const spoken = useRef(state.lang)
  useEffect(() => {
    const was = spoken.current
    spoken.current = state.lang
    if (was && state.lang && was !== state.lang && status === 'in' && account?.created && account.lang !== state.lang) setAccount({ ...account, lang: state.lang })
  }, [state.lang, status, account, setAccount])

  // Signs out only once the cloud has confirmed the latest progress; otherwise it rejects and nothing changes.
  const signOut = useCallback(async () => {
    if (navigator.onLine === false || live.current !== user.uid) throw new Error('offline')
    clearTimeout(timer.current)
    try { await within(12000, sync(user.uid)) } catch (e) { attempt(user.uid); throw e }
    await cloud.signOut()
    leave()
  }, [user, sync, attempt, leave])

  // `proof`: see cloud.reauthenticate. If deleting fails half-way the phone's copy is saved again,
  // so the account is either gone completely or still complete.
  const deleteAccount = useCallback(async (proof) => {
    await cloud.reauthenticate(proof)
    live.current = null
    clearTimeout(timer.current)
    await job.current?.catch(() => {})
    try { await cloud.deleteAccount() } catch (e) { live.current = user.uid; inCloud.current = null; attempt(user.uid); throw e }
    if (readAside(user.uid)) forget(ASIDE)
    leave()
  }, [user, attempt, leave])

  return <Ctx.Provider value={{ status, user, account, backup, setAccount, signOut, deleteAccount, retry, saveNow }}>{children}</Ctx.Provider>
}

export const useAccount = () => useContext(Ctx)
