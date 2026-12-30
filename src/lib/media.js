// Pictures and clips of the moves, the screen lock and the vibration motor.
import demoFrames from '../data/demos.json'
import clips from '../data/clips.json'

export async function keepAwake() {
  try { return await navigator.wakeLock?.request('screen') } catch { return null }
}

export function buzz(pattern) {
  try { navigator.vibrate?.(pattern) } catch { /* not supported */ }
}

export const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// ---- Exercise photos ----
// src/data/demos.json maps an exercise id to its number of frames, written by
// scripts/process_demos.py; the frames are public/demo/<id>-0.webp, <id>-1.webp, ...
// It is bundled into the app so photos show from the very first screen.
export const demoCount = (id) => demoFrames[id] || 0

// ---- Movement clips ----
// src/data/clips.json maps an exercise id to [seconds, reps shown] of its loop, written by
// scripts/add-media.mjs; the loop is public/video/<id>.mp4 and starts on the photo <id>-0.webp.
// Not for phones that ask for less motion or less data: they keep the photos.
const spare = () => calm() || !!navigator.connection?.saveData
export const clipOf = (id) => (clips[id] && !spare() ? { id, seconds: clips[id][0], reps: clips[id][1] || 1 } : null)
export const clipPath = (id) => (clips[id] && !spare() ? `./video/${id}.mp4` : null)

// The clip as an address inside this page, or null. Fetched whole, so it comes from the phone when it
// is stored there, and never stops half way for want of a connection. The last few are kept.
const ready = new Map()
export function clipSrc(id) {
  const path = clipPath(id)
  if (!path) return Promise.resolve(null)
  if (!ready.has(id)) {
    ready.set(id, fetch(path).then((r) => (r.ok ? r.blob() : null)).then((b) => b && URL.createObjectURL(b)).catch(() => null).then((u) => { if (!u) ready.delete(id); return u }))
    const [old] = ready.keys()
    if (ready.size > 5) { ready.get(old).then((u) => u && URL.revokeObjectURL(u)); ready.delete(old) }
  }
  return ready.get(id)
}
