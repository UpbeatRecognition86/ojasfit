// Accounts and cloud backup on Firebase (Auth + Firestore).
// The SDK is loaded only when accounts are switched on in config.js, and only after the first paint.
import { FIREBASE } from '../config.js'

const EMU = import.meta.env.VITE_FIREBASE_EMULATOR // e.g. "localhost" for local testing
const CONFIG = EMU ? { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-ojasfit', appId: 'demo' } : FIREBASE

export const ACCOUNTS_ON = !!CONFIG.apiKey

// One shared start-up, even when several callers ask at once.
let sdk = null
const fb = () => (sdk ||= start().catch((e) => { sdk = null; throw e }))
async function start() {
  // The small Firestore build: it only talks to the server, which is what a safe merge needs.
  const [{ initializeApp }, auth, store, saved] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore/lite'), savedLogin()])
  login = saved
  const app = initializeApp(CONFIG)
  // No popup/redirect resolver here: with one, phones wait for apis.google.com before they open.
  // The Google calls pass it themselves.
  const a = auth.initializeAuth(app, { persistence: [auth.indexedDBLocalPersistence, auth.browserLocalPersistence] })
  const db = store.getFirestore(app)
  if (EMU) {
    auth.connectAuthEmulator(a, `http://${EMU}:9099`, { disableWarnings: true })
    store.connectFirestoreEmulator(db, EMU, 8080)
  }
  // Earlier versions queued whole-state writes here; sent late, they would overwrite newer progress.
  try { indexedDB.deleteDatabase(`firestore/[DEFAULT]/${CONFIG.projectId}/main`) } catch { /* not there */ }
  try {
    if (sessionStorage.getItem(REDIRECT)) { sessionStorage.removeItem(REDIRECT); auth.getRedirectResult(a, auth.browserPopupRedirectResolver).catch(() => {}) }
  } catch { /* storage blocked */ }
  return { auth, store, a, db }
}
const REDIRECT = 'ojasfit_redirect'

// { uid, token } of the login on this phone. When a login stops working the SDK drops it without
// saying why, so the one it saved is read before it starts, to be able to ask (see wasDeleted).
let login = null
const savedLogin = () => Promise.race([new Promise((done) => { setTimeout(() => done(null), 1000) }), new Promise((done) => {
  try {
    const q = indexedDB.open('firebaseLocalStorageDb')
    q.onupgradeneeded = () => q.transaction.abort() // not there: do not create it
    q.onerror = () => done(null)
    q.onsuccess = () => {
      const db = q.result
      const end = (x) => { db.close(); done(x) }
      try {
        const get = db.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').get(`firebase:authUser:${CONFIG.apiKey}:[DEFAULT]`)
        get.onsuccess = () => { const u = get.result?.value; end(u?.uid ? { uid: u.uid, token: u.stsTokenManager?.refreshToken } : null) }
        get.onerror = () => end(null)
      } catch { end(null) }
    }
  } catch { done(null) }
})])

// Whether this account was deleted, on another phone for example. True only when Google says that
// the user does not exist; signed out, a changed password, no connection or any other doubt is false.
const DELETED = EMU ? /USER_NOT_FOUND|INVALID_REFRESH_TOKEN/ : /USER_NOT_FOUND/ // the emulator has its own word for it
export async function wasDeleted(uid) {
  if (login?.uid !== uid || !login.token) return false
  try {
    const r = await fetch(`${EMU ? `http://${EMU}:9099/` : 'https://'}securetoken.googleapis.com/v1/token?key=${CONFIG.apiKey}`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: login.token }),
    })
    return !r.ok && DELETED.test((await r.json())?.error?.message || '')
  } catch { return false }
}

// Calls back with the signed-in user (or null) whenever it changes.
export async function watchUser(cb) {
  const { auth, a } = await fb()
  return auth.onAuthStateChanged(a, (u) => { if (u) login = { uid: u.uid, token: u.refreshToken }; cb(u ? describe(u) : null) })
}

function describe(u) {
  const via = u.providerData[0]?.providerId || 'password'
  return { uid: u.uid, name: u.displayName || '', email: u.email || '', phone: u.phoneNumber || '', via }
}

// ---------- sign-in methods ----------
export async function signInGoogle() {
  const { auth, a } = await fb()
  const provider = new auth.GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  try {
    await auth.signInWithPopup(a, provider, auth.browserPopupRedirectResolver)
  } catch (e) {
    // Some in-app browsers block popups; a full-page redirect works everywhere.
    if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
      try { sessionStorage.setItem(REDIRECT, '1') } catch { /* storage blocked */ }
      return auth.signInWithRedirect(a, provider, auth.browserPopupRedirectResolver)
    }
    throw e
  }
}

let verifier = null, verifierEl = null
// Sends an SMS code. `button` is the element the invisible reCAPTCHA attaches to.
// With `again`, the code proves who is asking instead of signing in.
export async function sendPhoneCode(number, button, again) {
  const { auth, a } = await fb()
  a.languageCode = document.documentElement.lang || 'en'
  // A new sign-in screen (after signing out) has a new button, so the old widget is stale.
  if (verifier && verifierEl !== button) { verifier.clear(); verifier = null }
  if (!verifier) { verifier = new auth.RecaptchaVerifier(a, button, { size: 'invisible' }); verifierEl = button }
  try {
    return await (again ? auth.reauthenticateWithPhoneNumber(a.currentUser, number, verifier) : auth.signInWithPhoneNumber(a, number, verifier))
  } catch (e) {
    verifier.clear(); verifier = null
    throw e
  }
}

export async function emailSignIn(email, password, create) {
  const { auth, a } = await fb()
  return create ? auth.createUserWithEmailAndPassword(a, email, password) : auth.signInWithEmailAndPassword(a, email, password)
}

export async function emailReset(email) {
  const { auth, a } = await fb()
  a.languageCode = document.documentElement.lang || 'en'
  return auth.sendPasswordResetEmail(a, email)
}

export async function signOut() {
  const { auth, a } = await fb()
  return auth.signOut(a)
}

// ---------- the user's document: users/{uid} ----------
// { account: { name, email, phone, updates, created }, data: "<app state as JSON>", savedAt }
async function ref(uid) {
  const { store, db } = await fb()
  return store.doc(db, 'users', uid)
}

const read = (snap) => {
  if (!snap.exists()) return null
  const d = snap.data()
  let data = null
  try { data = d.data ? JSON.parse(d.data) : null } catch { /* unreadable backup: treat as none */ }
  return { account: d.account || null, data }
}

// The only way progress reaches the cloud. `plan` gets the saved copy ({ account, data } or null) and
// returns what to write, or null for nothing. A write happens in a transaction, so when two phones
// save at once the second one plans again on top of the first. May call `plan` more than once.
// `changed`: a write is expected, so go straight to the transaction.
// `known`: this phone has seen a saved copy before; if it is gone the account may have been deleted.
export async function syncUser(uid, { plan, changed, known }) {
  const { store, db, a } = await fb()
  const at = await ref(uid)
  // Login errors have to surface here: thrown inside a transaction, the SDK never settles it.
  await a.currentUser.getIdToken()
  const once = async () => {
    const gone = (snap) => known && !snap.exists()
    if (!changed) {
      const snap = await store.getDoc(at)
      if (gone(snap)) return true
      if (!plan(read(snap))) return false
    }
    return store.runTransaction(db, async (tx) => {
      const snap = await tx.get(at)
      if (gone(snap)) return true
      const write = plan(read(snap))
      if (write) tx.set(at, write.data ? { ...write, savedAt: store.serverTimestamp() } : write, { merge: true })
      return false
    })
  }
  if (await once()) {
    await a.currentUser.getIdToken(true) // fails when the login is gone too
    known = false
    await once()
  }
}

// The login behind this phone no longer works: deleted, disabled, or the password was changed.
export const loginGone = (e) => /user-token-expired|user-not-found|user-disabled|invalid-user-token|invalid-refresh-token/.test(e?.code || '')

// Google deletes a login only shortly after a sign-in, so prove it again first:
// { password } for email, { confirm, code } for a mobile number, nothing for Google (opens a popup).
export async function reauthenticate({ password, confirm, code } = {}) {
  const { auth, a } = await fb()
  const u = a.currentUser
  if (password) return auth.reauthenticateWithCredential(u, auth.EmailAuthProvider.credential(u.email, password))
  if (confirm) return confirm.confirm(code)
  return auth.reauthenticateWithPopup(u, new auth.GoogleAuthProvider(), auth.browserPopupRedirectResolver)
}

// Deletes the backup, then the login. Call reauthenticate() first.
export async function deleteAccount() {
  const { store, a } = await fb()
  const u = a.currentUser
  await store.deleteDoc(await ref(u.uid))
  await u.delete()
}

// Turns Firebase error codes into the i18n key of a message people can act on.
export function errorKey(e) {
  const c = e?.code || ''
  if (c.includes('popup-closed') || c.includes('cancelled-popup')) return null
  if (c.includes('network')) return 'authErrNetwork'
  if (c.includes('invalid-phone')) return 'authErrPhone'
  if (c.includes('invalid-verification-code') || c.includes('code-expired')) return 'authErrCode'
  if (c.includes('too-many-requests') || c.includes('quota')) return 'authErrMany'
  if (c.includes('email-already-in-use')) return 'authErrEmailUsed'
  if (c.includes('invalid-email')) return 'authErrEmail'
  if (c.includes('weak-password')) return 'authErrWeak'
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'authErrLogin'
  if (c.includes('account-exists-with-different-credential')) return 'authErrOther'
  return 'authErrGeneric'
}
