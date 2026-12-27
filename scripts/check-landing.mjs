// Checks the public pages against the app: every number and rule they state, both languages, the tags
// for search and sharing, and that landing/gate.js opens the app for everyone who already uses it.
// Usage: node scripts/check-landing.mjs
import assert from 'node:assert/strict'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { EX, EXERCISES, TREES, START_TIERS } from '../src/data/exercises.js'
import { JMAP, JOURNEYS, PEAKS, PMAP, SPLITS, LENGTHS, splitRounds } from '../src/data/journeys.js'
import { buildSession, applyFeedback } from '../src/lib/plan.js'

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
const pages = { en: read('index.html'), hi: read('hi/index.html') }
const both = (fn) => { for (const lang of ['en', 'hi']) fn(pages[lang], lang) }
const all = (s, re) => [...s.matchAll(re)].map((m) => m[1])

// ---------- The workout to try, the ladder and the plans ----------
const nilgiri = PMAP.nilgiri
assert.equal(splitRounds(nilgiri, 'base'), 1, 'Nilgiri Base Camp is one round')
assert.equal(SPLITS.length, 3)
const rungs = TREES.push
both((page, lang) => {
  assert.deepEqual(all(page, /<h3><b>(\d+)<\/b>/g).map(Number), nilgiri.items.map(([, n]) => n), `${lang}: reps of Nilgiri`)
  assert.deepEqual(all(page, /class="pair"><img src="[^"]*demo\/(\w+)-0\.webp/g), nilgiri.items.map(([id]) => id), `${lang}: moves of Nilgiri`)
  const cues = page.match(/<ol class="moves">[\s\S]*?<\/ol>/)[0]
  for (const [id] of nilgiri.items) assert.ok(cues.includes(`<p>${EX[id].cue[lang]}</p>`), `${lang}: ${id} is explained as in the app`)
  const list = page.match(/<ol class="rungs">[\s\S]*?<\/ol>/)[0]
  assert.deepEqual(all(list, /demo\/(\w+)-t\.webp/g), rungs.steps, `${lang}: steps of the push ladder`)
  assert.deepEqual(all(list, /<span>(\d+) /g).map(Number), rungs.goals, `${lang}: goals of the push ladder`)
  for (const j of JOURNEYS) assert.ok(new RegExp(`<h3>${j.name[lang]}</h3><p>${j.weeks} `).test(page), `${lang}: ${j.id} and its weeks`)
  assert.ok(page.includes(LENGTHS.join(', ').replace(/, (\d+)$/, lang === 'hi' ? ' या $1' : ' or $1')), `${lang}: workout lengths`)
})
assert.equal(PEAKS.length, 15); assert.equal(Object.keys(TREES).length, 6)
assert.ok(JMAP.express.quiet, 'Living Room Express has no jumping')
assert.ok(EXERCISES.every((e) => existsSync(new URL(`../public/demo/${e.id}-0.webp`, import.meta.url))), 'every exercise has a photo')

// ---------- What the coach does with an answer ----------
const date = '2026-12-01'
const who = (o = {}) => ({ level: 'inter', days: 3, length: 45, limits: [], quiet: false, volume: 1, rest: 75, history: [], progress: {}, ladders: 3, ...o, tiers: { ...START_TIERS[o.level || 'inter'], ...o.tiers } })
const rate = (p, rpe, tech, moves = [], i = 1, j = JMAP.strength) => { const s = buildSession(j, i, p, {}, { date }); return applyFeedback(p, s, rpe, tech, moves, { ...s.plan }, date) }
const up = (f) => f.amounts.filter((a) => a.to > a.from).length + f.promoted.length
const less = (f) => f.amounts.filter((a) => a.to < a.from).length + f.regressed.length
{
  const light = rate(who(), 1, 1), right = rate(who(), 3, 1), hard = rate(who(), 4, 1), spent = rate(who(), 5, 1), broke = rate(who(), 3, 3)
  assert.ok(light.change > 0 && up(light) && !less(light), 'too light: a little more')
  assert.ok(right.change >= 0 && right.change <= 5 && !less(right), 'perfect: the same or a small step')
  assert.ok(hard.change <= 0 && !up(hard), 'very hard: holds or eases off')
  for (const f of [spent, broke]) assert.ok(f.change < 0 && less(f) && !up(f), 'exhausting or broken form: eases off')
  assert.ok(rate(who({ loads: { pushup: 0.5 } }), 5, 1).regressed.some((x) => x.ex === 'knee_pushup'), 'with an easier move when needed')
  const hurt = who(); const f = rate(hurt, 1, 1, [{ ex: 'pushup', how: 'pain', part: 'other' }])
  assert.ok(f.swapped[0].weeks === 4 && f.change <= 0 && !up(f), 'a move that hurt is out for four weeks and nothing gets harder')
}
{
  const p = who({ level: 'beginner', length: 30 })
  const has = (ex) => buildSession(JMAP.express, 1, p, {}, { date }).steps.some((s) => s.section === 'core' && s.ex === ex)
  assert.ok(has('incline_pushup') && has('squat'), 'beginners start with incline push-ups and squats')
  rate(p, 4, 1, [{ ex: 'incline_pushup', how: 'hard' }, { ex: 'squat', how: 'hard' }], 1, JMAP.express)
  assert.ok(has('wall_pushup') && has('chair_sit_stand') && !has('incline_pushup'), 'too hard brings the wall and the chair')
}
// Quiet mode, small space, sore parts and short days, over whole plans.
for (const j of JOURNEYS) for (const level of ['beginner', 'inter', 'advanced']) {
  const p = who({ level })
  for (let i = 0; i < j.weeks * 3; i++) {
    const moves = (adapt) => buildSession(j, i, p, adapt, { date }).steps.map((s) => EX[s.ex])
    assert.ok(moves({ quiet: true }).every((e) => !e.jump), 'quiet mode removes every jump')
    assert.ok(moves({ tight: true }).every((e) => !e.wide), 'small space stays on a mat')
    for (const part of ['knees', 'wrists', 'shoulders', 'back']) assert.ok(moves({ sore: [part] }).every((e) => !e.stress.includes(part)), `sore ${part}`)
    for (const time of [20, 15]) assert.ok(buildSession(j, i, p, { time }, { date }).minutes <= time, `${time}-minute day`)
  }
  assert.ok(buildSession(j, 0, p, {}, { date }).benchmark && buildSession(j, j.weeks * 3 - 1, p, {}, { date }).benchmark, 'a plan opens and closes with the same test')
}

// ---------- Search and sharing ----------
both((page, lang) => {
  const url = `https://ojasfit.co.in/${lang === 'hi' ? 'hi/' : ''}`
  assert.ok(page.includes(`<link rel="canonical" href="${url}" />`) && page.includes(`property="og:url" content="${url}"`), `${lang}: address`)
  for (const [l, u] of [['en', ''], ['hi', 'hi/'], ['x-default', '']]) assert.ok(page.includes(`hreflang="${l}" href="https://ojasfit.co.in/${u}"`), `${lang}: hreflang ${l}`)
  const ld = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])
  assert.ok(!/Rating|review/.test(JSON.stringify(ld)), 'no ratings')
  const og = new URL(`../public/og-${lang}.jpg`, import.meta.url)
  assert.ok(page.includes(`content="https://ojasfit.co.in/og-${lang}.jpg"`) && statSync(og).size < 300e3, `${lang}: share picture`)
  for (const src of all(page, /<(?:img|script)[^>]* src="(?!\/src\/)([^"]+)"/g)) assert.ok(existsSync(new URL(`../public/${src.replace(/^\.\.?\//, '')}`, import.meta.url)), `${lang}: ${src} exists`)
})
const shape = (page) => all(page.split('<header')[1], /<(h1|h2|h3|section|figure|li|tr|dt|details|img)\b/g).join()
assert.equal(shape(pages.en), shape(pages.hi), 'both pages have the same parts in the same order')

// The Hindi font holds only this page's words.
const kept = new Set(read('landing/landing-hi.txt').trim().split(' '))
const body = pages.hi.split('<body>')[1]
const words = `${body.replace(/<[^>]+>/g, ' ')} ${all(body, /data-\w+="([^"]*)"/g).join(' ')}`.match(/[\u0900-\u097f\u200c\u200d]+/g)
assert.deepEqual(words.filter((w) => !kept.has(w)), [], 'words of hi/index.html missing from its font: run scripts/landing-font.py')

// ---------- Landing page or app ----------
function open({ search = '', ls = {}, ss = {}, home = null, installed = false, referrer = '', onLine = true, worker = false, blocked = false }) {
  let app = false, left = null
  const box = (o) => ({ getItem: (k) => o[k] ?? null, setItem: (k, v) => { o[k] = v } })
  const document = { documentElement: { getAttribute: () => home, style: {} }, referrer, write: (s) => { if (s === 'APP') app = true }, addEventListener() {} }
  const window = { sessionStorage: box(ss), matchMedia: () => ({ matches: installed }), addEventListener() {}, get localStorage() { if (blocked) throw new Error('blocked'); return box(ls) } }
  runInNewContext(read('landing/gate.js').replace('__APP_TAGS__', '"APP"'), { window, document, navigator: { onLine, serviceWorker: { controller: worker ? {} : null } }, location: { search, replace: (u) => { left = u } } })
  return home ? left === home : app
}
const saved = (o) => ({ kasrat_v1: JSON.stringify({ v: 2, lang: 'en', profiles: [], settings: {}, ...o }) })
for (const home of [null, '../']) {
  const landing = (o, why) => assert.equal(open({ home, ...o }), false, `landing: ${why}`)
  const app = (o, why) => assert.equal(open({ home, ...o }), true, `app: ${why}`)
  landing({}, 'someone new')
  landing({ search: '?utm_source=whatsapp&appeal=1' }, 'a shared link')
  landing({ referrer: 'android-app://com.google.android.googlequicksearchbox/' }, 'a link opened in the Google app')
  landing({ ls: saved({}) }, 'signed out, nothing saved')
  landing({ blocked: true }, 'storage blocked')
  landing({ onLine: false }, 'no connection and no app stored')
  app({ search: '?start=create' }, 'Start free'); app({ search: '?start=signin&lang=hi' }, 'Sign in')
  app({ ls: saved({ profiles: [{ id: 'a' }] }) }, 'progress on the phone'); app({ ls: saved({ owner: 'u' }) }, 'signed in, no profile yet')
  app({ ls: { ojasfit_account: '{}' } }, 'an account'); app({ ls: { ojasfit_signed: '1' } }, 'signed in, first sync not finished'); app({ ls: { ojasfit_aside: '{}' } }, 'progress put aside')
  app({ ls: { kasrat_v1: '{broken' } }, 'progress that cannot be read')
  app({ installed: true }, 'installed'); app({ search: '?app' }, 'start_url'); app({ referrer: 'android-app://in.co.ojasfit.app/' }, 'the Play app'); app({ ss: { ojasfit_app: '1' } }, 'later pages of the Play app')
  app({ onLine: false, worker: true }, 'offline with the app stored')
}
const manifest = JSON.parse(read('public/manifest.webmanifest'))
assert.deepEqual([manifest.id, manifest.start_url, manifest.scope], ['./', './?app', './'], 'installed copies keep their identity')
console.log('Public pages: every claim matches the app, in both languages, and people who use the app go straight to it.')
