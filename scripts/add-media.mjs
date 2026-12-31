// Puts new media into the app. Everything it needs to know about them is written next to them, so no
// code changes. Run again whenever files are added or replaced; needs ffprobe.
//   node scripts/add-media.mjs clips <folder>    <id>.mp4 loops; manifest.json in it names the approved ones
//   node scripts/add-media.mjs voice <folder>    hi/<id>.mp3 and en/<id>.mp3
//   node scripts/add-media.mjs sfx <folder>      <name>.mp3 (the names are in src/lib/sound.js, CUES)
//   node scripts/add-media.mjs script <file>     the coach's lines: [{ id, group, en, hi }]
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ALTERNATING, EX, EXERCISES } from '../src/data/exercises.js'

const [what, from] = process.argv.slice(2)
if (!['clips', 'voice', 'sfx', 'script'].includes(what) || !from || !existsSync(from)) { console.error('Usage: node scripts/add-media.mjs <clips|voice|sfx|script> <folder or file>'); process.exit(1) }
const root = new URL('..', import.meta.url).pathname
const read = (f, none) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : none)
const seconds = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }))
const fresh = (dir) => { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }) }
const packFile = join(root, 'src/data/audio.json')
const SCRIPT = join(root, 'src/data/coach-script.json')

if (what === 'clips') {
  // The manifest is a list of ids, or { id: { reps } } to say how many reps a loop shows. Otherwise it is
  // one, or two when a move that changes sides takes that long.
  const repsIn = (id, s) => (ALTERNATING.includes(id) ? Math.max(1, Math.round(s / EX[id].spr)) : 1)
  const m = read(join(from, 'manifest.json'), null)
  const list = Array.isArray(m) ? Object.fromEntries(m.map((x) => (typeof x === 'string' ? [x, {}] : [x.id, x]))) : m?.approved ? Object.fromEntries(m.approved.map((id) => [id, {}])) : m || Object.fromEntries(readdirSync(from).filter((f) => f.endsWith('.mp4')).map((f) => [f.slice(0, -4), {}]))
  const out = {}
  fresh(join(root, 'public/video'))
  for (const id of Object.keys(list).sort()) {
    const f = join(from, `${id}.mp4`)
    if (!EX[id] || !existsSync(f)) { console.warn(`left out: ${id} (${EX[id] ? 'no file' : 'no such move'})`); continue }
    copyFileSync(f, join(root, `public/video/${id}.mp4`))
    const s = Math.round(seconds(f) * 1000) / 1000
    out[id] = [s, list[id]?.reps || repsIn(id, s)]
  }
  writeFileSync(join(root, 'src/data/clips.json'), `{\n${Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`)
  console.log(`${Object.keys(out).length} clips; ${EXERCISES.filter((e) => !out[e.id]).length} moves keep their photos`)
} else if (what === 'script') {
  const lines = read(from)
  const group = (l) => l.group && !/^(name|cue|reps|secs|num)$/.test(l.group) && lines.filter((x) => x.group === l.group).length > 1
  writeFileSync(SCRIPT, `[\n${lines.map((l) => JSON.stringify({ id: l.id, ...(group(l) ? { group: l.group } : {}), en: l.en, hi: l.hi })).join(',\n')}\n]\n`)
  console.log(`${lines.length} lines. Now run npm test, and node scripts/voice-script.mjs`)
} else {
  const pack = read(packFile, {})
  if (what === 'sfx') {
    fresh(join(root, 'public/audio/sfx'))
    pack.sfx = readdirSync(from).filter((f) => /^[a-z]\w*\.mp3$/.test(f)).map((f) => f.slice(0, -4)).sort()
    for (const n of pack.sfx) copyFileSync(join(from, `${n}.mp3`), join(root, `public/audio/sfx/${n}.mp3`))
    console.log(`Cues: ${pack.sfx.join(' ')}`)
  } else {
    const ids = read(SCRIPT).map((l) => l.id)
    for (const lang of ['hi', 'en']) {
      if (!existsSync(join(from, lang))) { console.warn(`no ${lang} folder`); continue }
      const have = ids.filter((id) => existsSync(join(from, lang, `${id}.mp3`)))
      fresh(join(root, `public/audio/${lang}`))
      pack[lang] = have
      pack.ms = { ...pack.ms, [lang]: {} }
      for (const id of have) { copyFileSync(join(from, lang, `${id}.mp3`), join(root, `public/audio/${lang}/${id}.mp3`)); pack.ms[lang][id] = Math.round(seconds(join(from, lang, `${id}.mp3`)) * 1000) }
      console.log(`${lang}: ${have.length} of ${ids.length} lines${have.length < ids.length ? `; the phone's voice says: ${ids.filter((id) => !have.includes(id)).slice(0, 12).join(' ')}` : ''}`)
    }
  }
  writeFileSync(packFile, JSON.stringify(pack) + '\n')
}
