import { useEffect, useRef, useState } from 'react'
import { clipOf, clipSrc, demoCount } from '../lib/media.js'
import Figure from './Figure.jsx'

// The demonstration of a move: its clip, else its photos, else the drawn figure. `thumb` is the small
// square still. animate={false} holds it: from the start it is a still, later on it is a pause.
// `tempo`: this person's pace for the move (see pace.js). `beat` ties it to the guided count: { ms: length of one rep, rep: reps complete, on: a rep is under way }.
export default function Demo({ ex, size, animate = true, thumb = false, beat = null, tempo = 1 }) {
  const moved = useRef(false)
  moved.current ||= animate
  const [failed, setFailed] = useState(null)
  const clip = !thumb && moved.current && failed !== ex.id ? clipOf(ex.id) : null
  if (clip) return <Clip key={ex.id} ex={ex} clip={clip} run={animate} beat={beat} tempo={tempo} onFail={() => setFailed(ex.id)} />
  if (demoCount(ex.id)) return <Photos key={ex.id} ex={ex} frames={demoCount(ex.id)} animate={animate} thumb={thumb} beat={beat} />
  return <Figure pose={ex.pose} animate={animate} size={size} />
}

const between = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// The first photo stays underneath, exactly where the clip begins, so the clip takes over unseen.
function Clip({ ex, clip, run, beat, tempo, onFail }) {
  const v = useRef(null)
  const [src, setSrc] = useState(null)
  const [on, setOn] = useState(false)
  const fail = useRef(onFail)
  fail.current = onFail
  useEffect(() => {
    let here = true
    clipSrc(clip.id).then((u) => { if (!here) return; if (u) setSrc(u); else fail.current() })
    return () => { here = false }
  }, [clip.id])
  // One loop shows clip.reps reps; it runs at the pace of the count, or at the natural pace of the move.
  const one = clip.seconds / clip.reps
  const rate = ex.type === 'reps' ? between((one * 1000) / (beat?.ms || ex.spr * tempo * 1000), 0.5, 2) : 1
  const go = run && (!beat || beat.on)
  useEffect(() => {
    const el = v.current
    if (!el || !src) return
    el.muted = true
    if (!go) { el.pause(); return }
    el.playbackRate = rate
    const play = () => { if (document.visibilityState === 'visible') el.play().catch((e) => { if (e.name === 'NotAllowedError' || e.name === 'NotSupportedError') fail.current() }) }
    play()
    document.addEventListener('visibilitychange', play)
    return () => document.removeEventListener('visibilitychange', play)
  }, [src, go, rate])
  // Every counted rep starts where a rep starts in the clip.
  const rep = beat?.rep
  useEffect(() => {
    const el = v.current
    if (!el || rep == null || !go || !el.duration) return
    const want = (rep % clip.reps) * one
    let off = el.currentTime - want
    if (off > clip.seconds / 2) off -= clip.seconds
    if (off < -clip.seconds / 2) off += clip.seconds
    if (Math.abs(off) > 0.35 || rep === 0) el.currentTime = want
    else el.playbackRate = rate * between(1 - off / one, 0.85, 1.15)
  }, [rep, go, src]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = () => { const el = v.current; if (el?.requestVideoFrameCallback) el.requestVideoFrameCallback(() => setOn(true)); else setOn(true) }
  return (
    <div className="photos">
      <img src={`./demo/${clip.id}-0.webp`} alt="" draggable="false" className="on" />
      {src && <video ref={v} src={src} className={on ? 'on' : ''} muted loop playsInline disablePictureInPicture disableRemotePlayback preload="auto" tabIndex={-1} aria-hidden="true" onPlaying={shown} onError={() => fail.current()} />}
    </div>
  )
}

// How long each photo stays: half a rep, so slow moves are held, and never so short that it flickers.
const holdOf = (ex) => (ex.type === 'reps' ? between(ex.spr * 500, 900, 2500) : ex.area === 'mobility' ? 2400 : 900)

// Steps through the photos (start, end, and the other side for alternating moves) with quick cuts,
// because a slow fade makes the body see-through. A still picture shows the end position, which says
// the most about the move.
function Photos({ ex, frames, animate, thumb, beat }) {
  const { id } = ex
  const [i, setI] = useState(animate || frames < 2 ? 0 : 1)
  const free = animate && frames > 1 && !beat
  useEffect(() => {
    if (!free) return
    const t = setInterval(() => setI((x) => (x + 1) % frames), holdOf(ex))
    return () => clearInterval(t)
  }, [free, frames, ex])
  const { rep, on, ms } = beat || {}
  useEffect(() => {
    if (rep == null || !animate || frames < 2) return
    setI((rep * 2) % frames)
    if (!on) return
    const t = setTimeout(() => setI((rep * 2 + 1) % frames), ms / 2)
    return () => clearTimeout(t)
  }, [rep, on, ms, animate, frames])
  // Thumbnails are a square crop of the end position, framed on the person.
  if (thumb) return <div className="photos thumb"><img src={`./demo/${id}-t.webp`} alt="" draggable="false" /></div>
  return (
    <div className="photos">
      {Array.from({ length: frames }, (_, n) => (
        <img key={n} src={`./demo/${id}-${n}.webp`} alt="" draggable="false" className={n === i ? 'on' : ''} />
      ))}
    </div>
  )
}
