// Offline support. The build fills in the next line with this release's files (see vite.config.js).
const BUILD = { version: 'dev', entry: '', files: [] } // @build
const APP = `ojasfit-app-${BUILD.version}` // one release: the page and everything it needs to start
const FILES = 'ojasfit-files-2' // exercise photos and other files, shared by all releases (also filled by src/lib/offline.js)
const HASHED = /^assets\// // the name changes with the content, so a cached copy is always right
const SCOPE = new URL('./', self.location).pathname
const DAY = 864e5

// A release is stored completely or not at all, the page last. Until then the previous one stays in use.
async function install() {
  const page = await fetch('./', { cache: 'reload' })
  if (!page.ok || !(await page.clone().text()).includes(BUILD.entry)) throw new Error('release still being published')
  const app = await caches.open(APP)
  await Promise.all(BUILD.files.map(async (f) => {
    const res = (HASHED.test(f) && (await caches.match(f))) || (await fetch(f, HASHED.test(f) ? {} : { cache: 'reload' }))
    if (!res.ok) throw new Error(`missing ${f}`)
    await app.put(f, res)
  }))
  await app.put('./', page)
}
self.addEventListener('install', (e) => {
  e.waitUntil(install().then(() => self.skipWaiting(), async (err) => { await caches.delete(APP); throw err }))
})

// The release before this one is kept: a page still open from it may need its files.
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const old = (await caches.keys()).filter((k) => k.startsWith('ojasfit-') && k !== APP && !k.startsWith('ojasfit-files'))
    await Promise.all(old.slice(0, -1).map((k) => caches.delete(k)))
    await self.clients.claim()
  })())
})

// The app opens from this phone at once; a new release is fetched behind it and used next time.
const appPage = async (req) => (await (await caches.open(APP)).match('./')) || fetch(req)

// Other pages (privacy policy): the current one if it arrives within 3 seconds, else the stored one.
async function otherPage(req) {
  const net = fetch(req)
  const stored = await caches.match(req, { ignoreSearch: true })
  // Without a connection a page that is not stored, such as /hi/, gives way to the app.
  if (!stored) return net.catch(() => Response.redirect(SCOPE))
  return Promise.race([net.catch(() => stored), new Promise((r) => setTimeout(() => r(stored), 3000))])
}

const asset = async (req) => (await caches.match(req)) || fetch(req)

// Everything else: the stored copy now, a newer one for next time (checked at most once a day).
async function stored(req) {
  const files = await caches.open(FILES)
  const get = () => fetch(req).then(async (res) => { if (res.status === 200) await files.put(req, res.clone()); return res })
  const own = await files.match(req)
  const old = own || (await caches.match(req))
  // Pictures kept by an earlier version look different: they are only for want of a connection.
  if (old && !own && /\/(demo|video)\//.test(req.url)) return { now: await get().catch(() => old) }
  if (old && Date.now() - Date.parse(old.headers.get('date')) < DAY) return { now: old }
  return old ? { now: old, later: get().catch(() => {}) } : { now: await get() }
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  // Media asked for in pieces cannot be answered from a stored whole file.
  if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range')) return
  const path = url.pathname.slice(SCOPE.length)
  if (req.mode === 'navigate') e.respondWith(path === '' || path === 'index.html' ? appPage(req) : otherPage(req))
  else if (HASHED.test(path)) e.respondWith(asset(req))
  else {
    const work = stored(req)
    e.respondWith(work.then((r) => r.now))
    e.waitUntil(work.then((r) => r.later, () => {}))
  }
})
