import Demo from './Demo.jsx'
import { EX } from '../data/exercises.js'

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// A square photo of the model, always whole. `frame` picks the still.
export const MovePhoto = ({ id, frame = 0, className = '' }) => (
  <div className={`movephoto ${className}`} aria-hidden="true"><img src={`./demo/${id}-${frame}.webp`} alt="" draggable="false" /></div>
)

// Small square picture, framed on the person by scripts/process_demos.py.
export const MoveThumb = ({ id, size }) => (
  <span className="movethumb" style={size ? { width: size, height: size } : null} aria-hidden="true"><img src={`./demo/${id}-t.webp`} alt="" draggable="false" /></span>
)

// The first thing anyone sees: the model training (still when the phone asks for less motion), with the promise in the empty space above the model.
export function Welcome({ top, title, sub, children }) {
  return (
    <div className="welcome">
      <div className="welcome-stage">
        <div className="movephoto welcome-photo" aria-hidden="true"><Demo ex={EX.pushup} animate={!calm()} /></div>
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
