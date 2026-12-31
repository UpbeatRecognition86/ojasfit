import { useEffect, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { useT } from '../lib/i18n.js'
import { clipOf, clipSrc, demoCount } from '../lib/media.js'
import Figure from './Figure.jsx'

// The demonstration of a move: its clip, else its photos, else the drawn figure. `thumb` is the small
// square still. Without a clip `pair` shows the start position beside the end. animate={false} holds it: from the start it is a still, later on it is a pause.
// `tempo`: this person's pace for the move (see pace.js). `beat` ties it to the guided count: { ms: length of one rep, rep: reps complete, on: a rep is under way }.
// Before the count: rep null and `due`, the ms until its first rep; the clip moves on so that it begins a rep just then.
export default function Demo({ ex, size, animate = true, thumb = false, pair = false, beat = null, tempo = 1 }) {
  const moved = useRef(false)
  moved.current ||= animate
  const [failed, setFailed] = useState(null)
  const clip = !thumb && moved.current && failed !== ex.id ? clipOf(ex.id) : null
  if (clip) return <Clip key={ex.id} ex={ex} clip={clip} run={animate} beat={beat} tempo={tempo} onFail={() => setFailed(ex.id)} />
  if (demoCount(ex.id)) return <Photos id={ex.id} thumb={thumb} pair={pair} />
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
  const due = beat?.due
  useEffect(() => {
    const el = v.current
    if (!el || due == null || !go || !el.duration || due < 300) return
    const loop = due > clip.seconds * 2000 ? clip.seconds : one // with little time left, any rep will do
    const at = el.currentTime % loop, sec = due / 1000
    const end = Math.max(1, Math.round((at + rate * sec) / loop)) * loop
    el.playbackRate = between((end - at) / sec, rate * 0.75, rate * 1.3)
  }, [due, go, src, rate]) // eslint-disable-line react-hooks/exhaustive-deps
  // Every counted rep starts where a rep starts in the clip. The first one may be any of those it shows.
  const rep = beat?.rep
  const from = useRef(0)
  useEffect(() => {
    const el = v.current
    if (!el || rep == null || !go || !el.duration) return
    if (rep === 0) from.current = Math.round(el.currentTime / one) % clip.reps
    const want = ((rep + from.current) % clip.reps) * one
    let off = el.currentTime - want
    if (off > clip.seconds / 2) off -= clip.seconds
    if (off < -clip.seconds / 2) off += clip.seconds
    if (Math.abs(off) > (rep === 0 ? 0.12 : 0.35)) el.currentTime = want
    else el.playbackRate = rate * between(1 - off / one, 0.85, 1.15)
  }, [rep, go, src]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = () => { const el = v.current; if (el?.requestVideoFrameCallback) el.requestVideoFrameCallback(() => setOn(true)); else setOn(true) }
  return (
    <div className="photos">
      <img src={`./demo/${clip.id}-0.webp`} alt="" draggable="false" />
      {src && <video ref={v} src={src} className={on ? 'on' : ''} muted loop playsInline disablePictureInPicture disableRemotePlayback preload="auto" tabIndex={-1} aria-hidden="true" onPlaying={shown} onError={() => fail.current()} />}
    </div>
  )
}

// A move without a clip, or a phone that refuses to play one: the end position, which says the most about
// the move. With `pair` the start position is beside it, small. Two photos never take turns.
function Photos({ id, thumb, pair }) {
  const { t } = useT()
  // Thumbnails are a square crop of the end position, framed on the person.
  if (thumb) return <div className="photos thumb"><img src={`./demo/${id}-t.webp`} alt="" draggable="false" /></div>
  const end = Math.min(1, demoCount(id) - 1)
  return (
    <div className="photos">
      <img src={`./demo/${id}-${end}.webp`} alt="" draggable="false" />
      {pair && end > 0 && <div className="from"><img src={`./demo/${id}-0.webp`} alt="" draggable="false" /><span>{t('demoStart')} <ArrowRight size={18} aria-hidden="true" /></span></div>}
    </div>
  )
}
