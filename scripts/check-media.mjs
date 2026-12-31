// The picture gate: every move has its photos, whole and square, and every clip that is named exists.
// Usage: node scripts/check-media.mjs
// A starter: it checks the files. Where the person stands in the frame goes here with the new pictures.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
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

if (!process.exitCode) console.log(`PASS: ${n} checks on ${EXERCISES.length} moves, ${Object.keys(clips).length} with a clip`)
