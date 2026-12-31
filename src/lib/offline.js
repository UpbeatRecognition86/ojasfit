// Working without a connection: the service worker (public/sw.js) stores the app itself;
// this stores the exercise photos and clips on the phone.
import demoFrames from '../data/demos.json'
import { clipPath } from './media.js'

const CACHE = 'ojasfit-files' // the same name as in public/sw.js
const asked = new Set()

// Stores the photos of these exercises (all of them by default) that are not on the phone yet; with
// `clips` also their movement clips, for the workout about to start. All clips at once would be too much.
// Safe to call often and without waiting for it.
export async function keepPhotos(ids = Object.keys(demoFrames), clips = false) {
  if (!import.meta.env.PROD || !('caches' in window)) return
  try {
    const cache = await caches.open(CACHE)
    const have = new Set((await cache.keys()).map((r) => r.url))
    const urls = [...new Set(ids)].filter((id) => demoFrames[id])
      .flatMap((id) => ['t', ...Array(demoFrames[id]).keys()].map((n) => new URL(`./demo/${id}-${n}.webp`, location.href).href))
      .concat(clips ? [...new Set(ids)].map(clipPath).filter(Boolean).map((p) => new URL(p, location.href).href) : [])
      .filter((u) => !have.has(u) && !asked.has(u))
    const next = async () => {
      for (let u; (u = urls.shift()); ) {
        asked.add(u)
        // No connection: stop here and try again another time.
        try { await cache.add(u) } catch { asked.delete(u); return }
      }
    }
    await Promise.all([next(), next(), next(), next()])
  } catch { /* storage blocked or full */ }
}

// Versions until December 2026 kept everything in one cache. Once this version runs the page, its
// photos move over and the rest goes.
async function retireOld() {
  const OLD = 'ojasfit-v1'
  try {
    if (!(await caches.has(OLD))) return
    const [old, files] = await Promise.all([caches.open(OLD), caches.open(CACHE)])
    for (const r of await old.keys()) if (r.url.includes('/demo/') && !(await files.match(r))) { const res = await old.match(r); if (res) await files.put(r, res) }
    await caches.delete(OLD)
  } catch { /* another time */ }
}

export function startOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      // The page comes from the phone, so look for a new release behind it: soon after opening, and
      // when someone comes back to an app left open for hours.
      let last = 0
      const look = () => {
        if (document.visibilityState !== 'visible' || Date.now() - last < 6 * 36e5) return
        last = Date.now()
        reg?.update().catch(() => {})
      }
      setTimeout(look, 3000)
      document.addEventListener('visibilitychange', look)
    }).catch(() => {})
    // Now, or as soon as the new service worker has taken over from the old one.
    if ('caches' in window) {
      navigator.serviceWorker.addEventListener('controllerchange', retireOld)
      caches.keys().then((keys) => { if (navigator.serviceWorker.controller && keys.some((k) => k.startsWith('ojasfit-app-'))) retireOld() }).catch(() => {})
    }
    // Photos wait until the app is up and idle, and are not fetched ahead when the phone saves data.
    if (navigator.connection?.saveData) return
    setTimeout(() => (window.requestIdleCallback || setTimeout)(() => keepPhotos()), 4000)
  })
}
