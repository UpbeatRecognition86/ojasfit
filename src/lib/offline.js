// Working without a connection: the service worker (public/sw.js) stores the app itself;
// this stores the exercise photos and clips on the phone.
import demoFrames from '../data/demos.json'
import { clipPath } from './media.js'

// The same name as in public/sw.js. Raise the number in both when pictures or clips change under the same
// file names: then nobody sees old and new ones side by side.
const CACHE = 'ojasfit-files-2'
const asked = new Set()
const photo = (id, n) => new URL(`./demo/${id}-${n}.webp`, location.href).href

// Stores the photos of these exercises (all of them by default) that are not on the phone yet; with
// `clips` also their movement clips, for the workout about to start. All clips at once would be too much.
// Safe to call often and without waiting for it.
export async function keepPhotos(ids = Object.keys(demoFrames), clips = false) {
  if (!import.meta.env.PROD || !('caches' in window)) return
  try {
    const cache = await caches.open(CACHE)
    const have = new Set((await cache.keys()).map((r) => r.url))
    const urls = [...new Set(ids)].filter((id) => demoFrames[id])
      .flatMap((id) => ['t', ...Array(demoFrames[id]).keys()].map((n) => photo(id, n)))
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
    if (Object.keys(demoFrames).every((id) => asked.has(photo(id, 't')) || have.has(photo(id, 't')))) await retireOld(cache)
  } catch { /* storage blocked or full */ }
}

// Once every picture of this version is on the phone the older caches go. Until then they are what shows
// without a connection. The coach's recorded lines have not changed and move over.
async function retireOld(cache) {
  if (!navigator.serviceWorker?.controller) return
  if (await caches.has('ojasfit-files')) {
    const old = await caches.open('ojasfit-files')
    for (const r of await old.keys()) if (r.url.includes('/audio/') && !(await cache.match(r))) { const res = await old.match(r); if (res) await cache.put(r, res) }
  }
  await Promise.all(['ojasfit-files', 'ojasfit-v1'].map((k) => caches.delete(k)))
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
    // Photos wait until the app is up and idle, and are not fetched ahead when the phone saves data.
    if (navigator.connection?.saveData) return
    setTimeout(() => (window.requestIdleCallback || setTimeout)(() => keepPhotos()), 4000)
  })
}
