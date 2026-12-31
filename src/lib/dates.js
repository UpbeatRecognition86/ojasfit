// Saved days are text, "2026-12-31", in the phone's own time zone; these turn them into dates and words.
const LOCALE = { en: 'en-IN', hi: 'hi-IN' }
export const asDate = (str) => { const [y, m, d] = str.split('-').map(Number); return new Date(y, m - 1, d) }
export const weekday = (str, lang, style = 'long') => new Intl.DateTimeFormat(LOCALE[lang] || 'en-IN', { weekday: style }).format(asDate(str))
export const shortDate = (str, lang) => new Intl.DateTimeFormat(LOCALE[lang] || 'en-IN', { day: 'numeric', month: 'short' }).format(asDate(str))
export const longDate = (str, lang) => new Intl.DateTimeFormat(LOCALE[lang] || 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' }).format(asDate(str))
export const dowOf = (str) => (asDate(str).getDay() + 6) % 7
