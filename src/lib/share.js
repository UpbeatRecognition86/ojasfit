import { APP } from '../config.js'

const load = (src) => new Promise((resolve) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = () => resolve(null); im.src = src })

// Draws the workout as a 1080×1920 picture (WhatsApp Status and Instagram Story size): one whole
// photo of a move, one big result, the app's name and address. The top and bottom 230 px stay free
// of text because those apps put their own buttons there, and the middle square also works on its own
// as a chat preview.
// card: { photo, kicker, big, unit, title, line }
export async function recapImage(card) {
  const W = 1080, H = 1920, TOP = 330
  const cv = document.createElement('canvas')
  cv.width = W; cv.height = H
  const c = cv.getContext('2d')
  const font = (w, px) => `${w} ${px}px 'Anek Devanagari Variable', 'Anek Devanagari', system-ui, sans-serif`
  try { await Promise.all([document.fonts.load(font(800, 60), `${card.title}${card.kicker}Aa`), document.fonts.ready]) } catch { /* draw with fallback fonts */ }
  const [photo, mark] = await Promise.all([load(card.photo), load('./icon-192.png')])
  // The photo's own backdrop colours carry on above and below it, so it has no visible edge.
  c.fillStyle = 'rgb(27,31,66)'; c.fillRect(0, 0, W, TOP + 10)
  c.fillStyle = 'rgb(15,14,30)'; c.fillRect(0, TOP + 10, W, H)
  if (photo) c.drawImage(photo, 0, TOP, W, W)
  const shade = c.createLinearGradient(0, TOP + W - 260, 0, TOP + W)
  shade.addColorStop(0, 'rgba(15,14,30,0)'); shade.addColorStop(1, 'rgb(15,14,30)')
  c.fillStyle = shade; c.fillRect(0, TOP + W - 260, W, 262)

  const X = 72
  const fit = (text, w, px, max, min = 34) => { let s = px; c.font = font(w, s); while (c.measureText(text).width > max && s > min) { s -= 2; c.font = font(w, s) } return s }
  if (mark) { c.save(); c.beginPath(); c.roundRect(X, 232, 92, 92, 24); c.clip(); c.drawImage(mark, X, 232, 92, 92); c.restore() }
  c.textBaseline = 'alphabetic'; c.textAlign = 'left'
  c.fillStyle = '#f4f5ff'; c.font = font(800, 60); c.fillText(APP.name, X + 116, 299)
  // result
  c.fillStyle = '#ff5a6e'; c.font = font(750, 46); c.fillText(card.kicker, X, 1352)
  c.fillStyle = '#f4f5ff'
  const size = fit(card.big, 800, 230, card.unit ? 560 : 936, card.unit ? 120 : 72) // the name of a move can be long
  c.fillText(card.big, X - 8, 1352 + 34 + size * 0.72)
  if (card.unit) { const x = X + 20 + c.measureText(card.big).width; c.fillStyle = '#c3c8e6'; fit(card.unit, 700, 58, W - X - x); c.fillText(card.unit, x, 1352 + 34 + size * 0.72) }
  c.fillStyle = '#f4f5ff'; fit(card.title, 750, 56, W - 2 * X); c.fillText(card.title, X, 1630)
  c.fillStyle = '#c3c8e6'
  const url = (APP.url || '').replace(/^https?:\/\//, '').replace(/\/$/, '')
  c.font = font(750, 46); const wide = c.measureText(url).width
  c.fillText(url, W - X - wide, 299)
  fit(card.line, 600, 42, W - 2 * X); c.fillText(card.line, X, 1690)
  return new Promise((resolve) => cv.toBlob(resolve, 'image/png'))
}

// Shares the image through the phone's share sheet (WhatsApp, Instagram…). Where that is not
// supported, saves the image and opens WhatsApp with the caption instead.
export async function shareRecap(card, caption) {
  const blob = await recapImage(card)
  const file = new File([blob], 'ojasfit-workout.png', { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text: caption }); return 'shared' } catch (e) { if (e.name === 'AbortError') return 'cancelled' }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  window.open(`https://wa.me/?text=${encodeURIComponent(caption)}`, '_blank', 'noopener')
  return 'saved'
}
