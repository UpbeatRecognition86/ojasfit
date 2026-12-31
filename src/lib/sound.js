// Everything heard during a workout: the coach's recorded lines, the phone's own voice when a line
// has no recording, and the short sound cues. One line at a time, always.
//
// Browsers allow sound only after a tap, so unlock() runs inside the tap that starts a workout and
// inside every later tap in the player (a phone call or a locked screen can take the sound away).
// Lines play on two <audio> elements that take turns: a clip that short lowers the athlete's own
// music on Android instead of stopping it. Cues are mixed in with Web Audio on top of everything.

export const LEVELS = ['full', 'essential', 'off'] // how much the coach says: settings.coach

let ctx = null
let els = null
const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'

export function unlock() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'transient' // iPhone: play over other music
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
  } catch { /* no Web Audio */ }
  if (els) return
  try {
    els = [new Audio(SILENCE), new Audio(SILENCE)]
    for (const a of els) a.play().catch(() => {})
  } catch { els = null }
}
// Called when the player opens; the returned function gives the sound back to whatever else is playing,
// once the last line is over.
let open = false
export function holdSound() {
  open = true
  return () => {
    open = false
    setTimeout(() => { if (open) return; try { ctx?.suspend(); if (navigator.audioSession) navigator.audioSession.type = 'auto' } catch { /* ignore */ } }, 6000)
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (open && document.visibilityState === 'visible' && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}) })
}

// ---------- what is recorded ----------
// src/data/audio.json (written by scripts/add-media.mjs), a part of the release so that it always fits it:
// { hi: [ids], en: [ids], sfx: [names], ms: { hi: { id: length }, en: {} } }
let manifest = null
let asked = null
export function loadPack() {
  asked ||= import('../data/audio.json').then((m) => { manifest = m.default }).catch(() => { asked = null })
  return asked
}
const recorded = (lang, id) => !!manifest?.[lang]?.includes(id)
const hasVoicePack = (lang) => !!manifest?.[lang]?.length

const files = new Map() // path -> promise of an address inside this page, or null when it cannot be had
const file = (path) => {
  if (!files.has(path)) {
    files.set(path, fetch(path).then((r) => (r.ok ? r.blob() : null)).then((b) => b && URL.createObjectURL(b)).catch(() => null).then((u) => { if (!u) files.delete(path); return u }))
  }
  return files.get(path)
}
// Fetches these lines and the cues now, so that they play at once and without a connection later.
// The service worker keeps what is fetched here.
export async function prime(lang, wanted) {
  await loadPack()
  for (const n of manifest?.sfx || []) buffer(n)
  if (navigator.connection?.saveData) return // then line by line, as they are needed
  const list = (manifest?.[lang] || []).filter(wanted)
  const next = async () => { for (let id; (id = list.shift()); ) if (!(await file(`./audio/${lang}/${id}.mp3`))) return }
  await Promise.all([next(), next(), next(), next()])
}

// ---------- the phone's own voice ----------
// Phones ship several voices per language; the default is often the most robotic.
// Prefer network/"natural" voices, then Google's, and an Indian accent for English.
let voiceCache = {}
function scoreVoice(v, lang) {
  const name = v.name.toLowerCase()
  const code = v.lang.replace('_', '-').toLowerCase()
  let s = 0
  if (lang === 'hi') { if (!code.startsWith('hi')) return -1 } else {
    if (!code.startsWith('en')) return -1
    s += code === 'en-in' ? 6 : code === 'en-gb' ? 2 : 0
  }
  if (/natural|neural|wavenet|enhanced|premium|online/.test(name)) s += 5
  if (/google/.test(name)) s += 3
  if (!v.localService) s += 2
  if (/female|woman|heera|swara|lekha|neerja|kalpana/.test(name)) s += 1
  return s
}
function pickVoice(lang) {
  if (voiceCache[lang]) return voiceCache[lang]
  const voices = window.speechSynthesis.getVoices()
  let best = null
  let top = -1
  for (const v of voices) { const sc = scoreVoice(v, lang); if (sc > top) { top = sc; best = v } }
  if (best) voiceCache[lang] = best
  return best
}
try { window.speechSynthesis?.addEventListener?.('voiceschanged', () => { voiceCache = {} }); window.speechSynthesis?.getVoices() /* starts loading them */ } catch { /* ignore */ }

// Whether the coach can be heard in this language: true, false, or a promise of it while the phone is
// still loading its voices. Reading Hindi text with an English voice helps nobody.
const mute = new Set() // languages the phone listed a voice for but could not speak
export const canSpeak = (lang) => hasVoicePack(lang) || phoneSpeaks(lang)
function phoneSpeaks(lang) {
  try {
    const synth = window.speechSynthesis
    if (!synth || mute.has(lang)) return false
    if (synth.getVoices().length) return !!pickVoice(lang)
    return new Promise((resolve) => {
      const end = () => { clearTimeout(timer); synth.removeEventListener?.('voiceschanged', end); resolve(!!pickVoice(lang)) }
      const timer = setTimeout(end, 1500)
      synth.addEventListener?.('voiceschanged', end)
    })
  } catch { return false }
}

function speak(text, lang, done) {
  try {
    const synth = window.speechSynthesis
    if (!synth) return done()
    const u = new SpeechSynthesisUtterance(text)
    const v = pickVoice(lang)
    if (v) u.voice = v
    u.lang = v ? v.lang : lang === 'hi' ? 'hi-IN' : 'en-IN'
    u.onend = done
    u.onerror = (e) => { if (/language-unavailable|voice-unavailable/.test(e.error)) mute.add(lang); done() }
    synth.speak(u)
  } catch { done() }
}

// ---------- saying a line ----------
let current = null // the line being said
export const isSpeaking = () => !!current

// About how long a line takes, in ms: measured for recordings, judged by its length otherwise.
export const lengthOf = (id, lang, text) => (recorded(lang, id) && manifest.ms?.[lang]?.[id]) || 250 + text.length * (lang === 'hi' ? 70 : 60)

// Pieces that may be left out rather than said in a different voice from the rest: the screen shows them.
const SPARE = /^(reps|secs|num)_/

// textOf(ids) gives the words of a line for the phone's own voice.
export function say(ids, lang, textOf) {
  stopSpeaking()
  const token = { ids }
  current = token
  const done = () => { clearTimeout(token.timer); if (current === token) current = null }
  const wait = (ms) => { clearTimeout(token.timer); token.timer = setTimeout(done, ms) } // in case the phone never reports the end
  const phone = () => {
    if (current !== token) return
    const go = (able) => { if (current !== token) return; if (!able) return done(); const text = textOf(ids); wait(3000 + text.length * 140); speak(text, lang, done) }
    const able = phoneSpeaks(lang)
    if (able instanceof Promise) able.then(go); else go(able)
  }
  let list = ids
  if (hasVoicePack(lang)) list = ids.filter((id) => recorded(lang, id) || !SPARE.test(id))
  if (!list.length) return done()
  if (!els || !list.every((id) => recorded(lang, id))) return phone()
  wait(4000 + list.length * 4000)
  Promise.all(list.map((id) => file(`./audio/${lang}/${id}.mp3`))).then((urls) => {
    if (current !== token) return
    if (!urls.every(Boolean)) return phone()
    const play = (n) => {
      if (current !== token) return
      if (n >= urls.length) return done()
      const a = els[n % 2]
      token.audio = a
      a.onended = () => play(n + 1)
      a.onerror = () => play(n + 1)
      if (a.src !== urls[n]) a.src = urls[n]
      a.play().then(() => { if (current !== token) a.pause(); else if (urls[n + 1]) els[(n + 1) % 2].src = urls[n + 1] }, () => { if (n === 0) phone(); else done() })
    }
    play(0)
  })
}
export function stopSpeaking() {
  const was = current
  current = null
  clearTimeout(was?.timer)
  try { if (was?.audio) { was.audio.onended = null; was.audio.pause() } } catch { /* ignore */ }
  try { if (was && window.speechSynthesis?.speaking !== false) window.speechSynthesis?.cancel() } catch { /* ignore */ }
}

// ---------- sound cues ----------
// The recorded cue, at which speed and loudness, and the notes that stand in when there is no file:
// [frequency, start, length] in Hz and ms.
const CUES = {
  tick: ['tick', 1, 0.8, [[880, 0, 110]]],
  tick_1: ['tick_1', 1, 0.8, [[1175, 0, 150]]],
  count: ['tick', 1, 1.5, [[740, 0, 160]]],
  count_1: ['tick_1', 1, 1.5, [[988, 0, 240]]],
  go: ['go', 1, 1, [[660, 0, 140], [990, 110, 260]]],
  rest: ['rest', 1, 1, [[784, 0, 170], [523, 140, 320]]],
  set: ['finish', 1.6, 0.8, [[659, 0, 150], [880, 110, 170], [1319, 230, 420]]],
  half: ['half', 1, 1, [[784, 0, 120], [784, 170, 160]]],
  round: ['round', 1, 1, [[587, 0, 130], [784, 120, 130], [1047, 240, 320]]],
  rep: ['done_rep', 1, 0.5, [[523, 0, 60]]],
  clock: ['round', 0.75, 1.5, [[523, 0, 500], [784, 0, 500], [1047, 120, 600]]],
  stop: ['rest', 0.8, 1.4, [[1047, 0, 200], [523, 160, 600]]],
  finish: ['finish', 1, 1, [[523, 0, 180], [659, 150, 180], [784, 300, 180], [1047, 450, 600]]],
}
const buffers = {}
function buffer(name) {
  buffers[name] ||= fetch(`./audio/sfx/${name}.mp3`).then((r) => r.arrayBuffer())
    .then((data) => (ctx || new OfflineAudioContext(1, 1, 44100)).decodeAudioData(data)).then((b) => { buffers[name] = b }).catch(() => { buffers[name] = null })
}

export function cue(name) {
  const c = CUES[name]
  try {
    if (!c || !ctx) return
    if (ctx.state !== 'running') ctx.resume().catch(() => {})
    const [f, rate, loud, notes] = c
    const g = ctx.createGain()
    g.connect(ctx.destination)
    if (buffers[f] instanceof AudioBuffer) {
      const s = ctx.createBufferSource()
      s.buffer = buffers[f]; s.playbackRate.value = rate; g.gain.value = loud * (current ? 0.6 : 1)
      s.connect(g); s.start()
      return
    }
    for (const [hz, at, ms] of notes) {
      const o = ctx.createOscillator(), e = ctx.createGain(), t = ctx.currentTime + at / 1000
      o.frequency.value = hz
      e.gain.setValueAtTime(0.0001, t)
      e.gain.exponentialRampToValueAtTime(0.16 * loud, t + 0.012)
      e.gain.exponentialRampToValueAtTime(0.0006, t + ms / 1000)
      o.connect(e).connect(g); o.start(t); o.stop(t + ms / 1000 + 0.02)
    }
  } catch { /* sound not available */ }
}
