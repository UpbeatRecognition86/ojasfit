// Links from the public pages (index.html, hi/index.html): /?start=create or /?start=signin, with
// &lang=hi from the Hindi one. landing/gate.js opens the app instead of the page for them.
const get = (key, allowed) => { const v = new URLSearchParams(window.location.search).get(key); return allowed.includes(v) ? v : null }

export const startForm = () => get('start', ['create', 'signin'])
export const startLang = () => get('lang', ['en', 'hi'])
// Someone who came from the public page goes back to it.
export const fromPage = () => !!startForm() && window.history.length > 1 && document.referrer.startsWith(window.location.origin)

// The language is taken once, so a refresh keeps the one chosen since. `start` stays until sign-in:
// without it a refresh of the form would show the public page.
export function tidyLink(signedIn) {
  const url = new URL(window.location.href)
  url.searchParams.delete('lang')
  if (signedIn) url.searchParams.delete('start')
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url)
}
