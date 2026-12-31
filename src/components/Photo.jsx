import { useEffect, useState } from 'react'

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// A square photo of the model, always whole. `frame` picks one still; `move` steps slowly
// through start and end of the exercise (it stays still when the phone asks for less motion).
export function MovePhoto({ id, frame = 0, move = 0, className = '' }) {
  const [i, setI] = useState(frame)
  useEffect(() => {
    if (!move || calm()) return
    const timer = setInterval(() => setI((x) => (x + 1) % move), 1600)
    return () => clearInterval(timer)
  }, [move])
  const frames = move ? Array.from({ length: move }, (_, n) => n) : [frame]
  return (
    <div className={`movephoto ${className}`} aria-hidden="true">
      {frames.map((n) => <img key={n} src={`./demo/${id}-${n}.webp`} alt="" draggable="false" style={{ opacity: n === i || n === frames[0] ? 1 : 0, zIndex: n === i ? 1 : 0 }} />)}
    </div>
  )
}

// Small square picture, framed on the person by scripts/process_demos.py.
export const MoveThumb = ({ id, size }) => (
  <span className="movethumb" style={size ? { width: size, height: size } : null} aria-hidden="true"><img src={`./demo/${id}-t.webp`} alt="" draggable="false" /></span>
)

// The first thing anyone sees: one large photo with the promise in the empty space above the model.
export function Welcome({ top, title, sub, children }) {
  return (
    <div className="welcome">
      <div className="welcome-stage">
        <MovePhoto id="pushup" move={2} className="welcome-photo" />
        <div className="welcome-text">
          {top}
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
        </div>
      </div>
      <div className="welcome-actions">{children}</div>
    </div>
  )
}
