// Pictures for the public pages, taken from the running app:
//   public/landing/rate-<lang>.webp, answer-<lang>.webp   the rating screen and the coach's reply to it
//   public/og-<lang>.jpg                                  1200×630 picture for shared links
// Prints the picture heights and the reply in words: update index.html and hi/index.html if they change.
// No Firebase needed: progress is put on the phone and the Firebase files are kept from loading.
// Usage: npm run build && npx vite preview --port 4174, then
//   node scripts/landing-shots.cjs [http://localhost:4174/]
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')

const BASE = process.argv[2] || 'http://localhost:4174/'
const PUBLIC = path.join(__dirname, '..', 'public')
const HEAD = { en: 'Tell it how today felt. It sets your next workout.', hi: 'आज की कसरत कैसी लगी, बताइए। अगली उसी हिसाब से तय होगी।' }
const SUB = { en: 'Home workouts · No equipment · Free', hi: 'घर पर कसरत · बिना सामान · मुफ़्त' }

// Someone who has just done the second workout of Desi Strength, exactly as planned.
async function seed(lang) {
  const { buildSession, mainMoves } = await import('../src/lib/plan.js')
  const { JMAP } = await import('../src/data/journeys.js')
  const { START_TIERS } = await import('../src/data/exercises.js')
  const d = new Date()
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const p = {
    id: 'a', name: 'Ojas', goal: 'strong', level: 'inter', limits: [], quiet: false, kg: null, cm: null, days: 3, journeyId: 'strength', progress: { strength: 1 }, completed: [],
    weights: [], pbs: {}, points: 0, volume: 1, rest: 75, mastery: {}, best: {}, loads: {}, moved: {}, swaps: {}, avoids: {}, frozen: {}, ladders: 3, tiers: START_TIERS.inter, length: 45, history: [],
  }
  const s = buildSession(JMAP.strength, 1, p)
  p.progress.strength = 2
  p.history.push({ id: 1, date, title: s.title, jid: 'strength', idx: 1, pid: null, format: s.format, minutes: s.minutes, seconds: s.seconds, kcal: s.kcal, points: 0, reps: 0, trees: s.trees, plan: s.plan, light: s.light, quiet: s.quiet, moves: mainMoves(s), done: { ...s.plan } })
  return {
    kasrat_v1: { v: 2, lang, owner: 'shots', profiles: [p], activeId: 'a', premium: null, settings: { voice: false, sound: false, bigText: false } },
    ojasfit_account: { uid: 'shots', account: { name: 'Ojas', email: '', phone: '', via: 'password', created: date }, synced: true },
  }
}

// Chromium only saves PNG and JPEG itself; a canvas makes the WebP.
async function webp(page, png, file) {
  const [data, h] = await page.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode()
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
    c.getContext('2d').drawImage(img, 0, 0)
    return [c.toDataURL('image/webp', 0.82), img.height]
  }, 'data:image/png;base64,' + png.toString('base64'))
  fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'))
  return h
}

// The part of the screen from the top of one element to the bottom of another, full width.
async function part(page, from, to) {
  const a = await from.boundingBox(), b = await to.boundingBox()
  const y = await page.evaluate(() => window.scrollY)
  return page.screenshot({ fullPage: true, animations: 'disabled', clip: { x: 0, y: a.y + y - 20, width: 390, height: b.y + b.height - a.y + 32 } })
}

async function screens(browser, lang) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce', serviceWorkers: 'block' })
  await ctx.route((url) => url.origin !== new URL(BASE).origin || /index\.esm/.test(url.pathname), (r) => r.abort())
  await ctx.addInitScript((s) => { for (const k in s) if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(s[k])) }, await seed(lang))
  const p = await ctx.newPage()
  await p.goto(BASE)
  await p.locator('.workout-body .btn, .done-card .btn').first().click()
  await p.locator('.five button').nth(3).click()
  await p.locator('.three button').first().click()
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(400)
  const h1 = await webp(p, await part(p, p.locator('.rate > .stack').nth(0), p.locator('.rate > .stack').nth(1)), path.join(PUBLIC, 'landing', `rate-${lang}.webp`))
  await p.locator('.savebar .btn').click()
  await p.locator('.changes').waitFor()
  await p.waitForTimeout(400)
  const reply = p.locator('.recap > .stack')
  const h2 = await webp(p, await part(p, reply, reply), path.join(PUBLIC, 'landing', `answer-${lang}.webp`))
  console.log(`${lang}: rate ${h1}px, answer ${h2}px\n  ${(await reply.innerText()).replace(/\s*\n\s*/g, ' | ')}`)
  await ctx.close()
}

async function share(browser, lang) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.goto(BASE + 'privacy.html')
  const css = fs.readdirSync(path.join(__dirname, '..', 'dist', 'assets')).find((f) => /^index-.*\.css$/.test(f))
  await page.setContent(`<!doctype html><html lang="${lang}"><head><link rel="stylesheet" href="${BASE}assets/${css}"><style>
    body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: linear-gradient(rgb(27,31,66), rgb(26,30,61) 20%, rgb(24,28,56) 40%, rgb(22,26,52) 60%, rgb(18,23,49) 80%, rgb(19,21,45) 87.6%, rgb(22,26,54) 89.7%, rgb(19,24,50) 91.8%, rgb(15,19,38) 97%, rgb(15,14,30)); }
    .photo { position: absolute; right: 0; top: 0; width: 630px; height: 630px; -webkit-mask-image: linear-gradient(to right, transparent, #000 14%); }
    .words { position: absolute; left: 64px; top: 56px; bottom: 56px; width: 620px; display: flex; flex-direction: column; }
    .brand { display: flex; align-items: center; gap: 18px; font-size: 44px; font-weight: 800; }
    .brand img { width: 72px; height: 72px; border-radius: 19px; }
    h1 { font-size: ${lang === 'hi' ? 57 : 68}px !important; line-height: ${lang === 'hi' ? 1.34 : 1.06} !important; margin-top: 44px; }
    p { margin-top: auto; font-size: 31px; font-weight: 600; color: #c3c8e6; }
  </style></head><body><img class="photo" src="${BASE}demo/pushup-0.webp">
    <div class="words"><div class="brand"><img src="${BASE}icon.svg">OjasFit</div><h1>${HEAD[lang]}</h1><p>${SUB[lang]}</p></div></body></html>`)
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]))
  await page.waitForTimeout(300)
  await page.screenshot({ path: path.join(PUBLIC, `og-${lang}.jpg`), type: 'jpeg', quality: 86 })
  await page.close()
}

;(async () => {
  fs.mkdirSync(path.join(PUBLIC, 'landing'), { recursive: true })
  const browser = await chromium.launch()
  for (const lang of ['en', 'hi']) { await screens(browser, lang); await share(browser, lang) }
  await browser.close()
})().catch((e) => { console.error('FAIL', e.message); process.exit(1) })
