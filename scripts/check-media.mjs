// The picture gate: every move has its photos, whole and square, and every clip that is named exists.
// Usage: node scripts/check-media.mjs
// The light itself is made in scripts/studio.py; here we check that page and pictures agree on it.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { EX, EXERCISES } from '../src/data/exercises.js'

let n = 0
const test = (name, fn) => { try { fn(); n++ } catch (e) { console.error(`FAIL ${name}\n${e.message}`); process.exitCode = 1 } }

const at = (f) => new URL(`../${f}`, import.meta.url)
const json = (f) => JSON.parse(readFileSync(at(f), 'utf8'))
const demos = json('src/data/demos.json'), clips = json('src/data/clips.json')

// Width and height as written at the start of a WebP file.
function size(f) {
  const b = readFileSync(at(f)), kind = b.toString('latin1', 12, 16)
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L') { const x = b.readUInt32LE(21); return [(x & 0x3fff) + 1, ((x >> 14) & 0x3fff) + 1] }
  if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]
  throw new Error(`${f} is not a WebP picture`)
}
const photos = (id) => Array.from({ length: demos[id] }, (_, k) => `public/demo/${id}-${k}.webp`)

test('every move has photos and a small one for lists', () => {
  for (const { id } of EXERCISES) {
    assert.ok(demos[id] > 0, `${id} has no photo`)
    for (const f of [...photos(id), `public/demo/${id}-t.webp`]) assert.ok(existsSync(at(f)), f)
  }
})
test('photos are square, so they are never cropped', () => {
  for (const id of Object.keys(demos)) for (const f of [...photos(id), `public/demo/${id}-t.webp`]) { const [w, h] = size(f); assert.equal(w, h, f) }
})
test('the clips named are the clips there, and each says how long it is and how many reps it shows', () => {
  assert.deepEqual(readdirSync(at('public/video')).filter((f) => f.endsWith('.mp4')).sort(), Object.keys(clips).map((id) => `${id}.mp4`).sort())
  for (const [id, [seconds, reps]] of Object.entries(clips)) assert.ok(EX[id] && seconds > 0 && reps >= 1, id)
})
// Length in seconds, and width and height, as written in the header of an MP4 file.
function clip(f) {
  const b = readFileSync(at(f)), m = b.indexOf('mvhd') + 4, t = b.indexOf('tkhd') + 4
  assert.ok(m > 3 && t > 3 && b[m] === 0 && b[t] === 0, `${f} is not a clip we can read`)
  return { seconds: b.readUInt32BE(m + 16) / b.readUInt32BE(m + 12), w: b.readUInt32BE(t + 76) / 65536, h: b.readUInt32BE(t + 80) / 65536 }
}
test('clips are square, and as long as the count thinks they are', () => {
  for (const [id, [seconds]] of Object.entries(clips)) {
    const c = clip(`public/video/${id}.mp4`)
    assert.equal(c.w, c.h, id)
    assert.ok(Math.abs(c.seconds - seconds) < 0.02, `${id} lasts ${c.seconds} s, clips.json says ${seconds}`)
  }
})
test('pictures stay light enough for a slow connection', () => {
  const kb = (dir) => readdirSync(at(dir)).map((f) => statSync(at(`${dir}/${f}`)).size / 1024)
  assert.ok(Math.max(...kb('public/video')) < 170, 'one clip is over 170 KB')
  assert.ok(Math.max(...kb('public/demo')) < 24, 'one photo is over 24 KB')
})
test('the edges of a photo have the colours of the page, so no border shows', () => {
  const py = readFileSync(at('scripts/studio.py'), 'utf8'), css = readFileSync(at('src/styles/base.css'), 'utf8')
  const [, top, low] = py.match(/^TOP, LOW = \(([^)]+)\), \(([^)]+)\)/m)
  assert.equal(css.match(/--studio-top: rgb\(([^)]+)\)/)[1], top)
  assert.equal(css.match(/--studio-low: rgb\(([^)]+)\)/)[1], low)
  const beside = css.match(/--studio: linear-gradient\(to bottom, (.+)\);/)[1].replaceAll(' ', '')
  assert.ok(beside.startsWith(`rgb(${top})0%`.replaceAll(' ', '')) && beside.endsWith(`rgb(${low})100%`.replaceAll(' ', '')), '--studio')
})
test('every photo has its place in the frame written down', () => {
  const place = json('scripts/motion/place.json')
  for (const id of Object.keys(demos)) assert.ok(Object.keys(place).some((k) => k.startsWith(`${id}/`)), id)
})

if (!process.exitCode) console.log(`PASS: ${n} checks on ${EXERCISES.length} moves, ${Object.keys(clips).length} with a clip`)
