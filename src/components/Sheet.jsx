import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useBackLayer } from '../lib/back.js'
import { moving } from '../lib/move.js'

// Bottom sheet. Rendered into <body> so it is always positioned against the visible
// screen, whatever the page underneath is doing, and the page behind cannot scroll.
export default function Sheet({ onClose, children }) {
  const box = useRef(null)
  useBackLayer(onClose) // the phone's Back button closes the sheet
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [onClose])
  // However it is closed, the app goes on at once and what was drawn slides out by itself.
  useLayoutEffect(() => {
    const el = box.current
    return () => {
      const at = el.firstChild.scrollTop
      queueMicrotask(() => { if (!el.isConnected && !moving()) leave(el, at) })
    }
  }, [])
  return createPortal(
    <div className="sheet-bg" ref={box} onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>,
    document.body
  )
}

function leave(el, at) {
  el.classList.add('out')
  el.inert = true
  document.body.append(el)
  el.firstChild.scrollTop = at
  const gone = () => el.remove()
  el.firstChild.addEventListener('animationend', (e) => { if (e.target === el.firstChild) gone() })
  setTimeout(gone, 600) // an animation that never ran must not leave it there
}
