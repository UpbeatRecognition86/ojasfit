// Landing page or app? Runs first in <head>, before anything is drawn (vite.config.js puts it there).
// The landing page is only for people who are new here, in a browser tab. It gives way to the app when
//   1. the link asks for the app        /?start=create, /?start=signin
//   2. this phone holds an account or progress
//   3. OjasFit runs as an installed app or inside the Play app
//   4. there is no connection, and the app is stored on this phone
;(function (w, d) {
  var home = d.documentElement.getAttribute('data-home') // set on /hi/: where the app is from there

  // Kept in step with src/lib/store.jsx and src/lib/account.jsx.
  function saved() {
    var raw
    try {
      var s = w.localStorage
      if (s.getItem('ojasfit_account') || s.getItem('ojasfit_signed') || s.getItem('ojasfit_aside')) return true
      raw = s.getItem('kasrat_v1')
    } catch (e) { return false } // storage blocked: nothing can be saved here
    if (!raw) return false
    try { var v = JSON.parse(raw); return !!(v.owner || (v.profiles && v.profiles.length)) } catch (e) { return true }
  }
  function installed() {
    var is = /[?&]app\b/.test(location.search) || navigator.standalone === true ||
      w.matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui), (display-mode: window-controls-overlay)').matches ||
      // Only our own package: links opened from the Google or Gmail app also have an android-app:// referrer.
      d.referrer.indexOf('android-app://in.co.ojasfit.app') === 0
    try { if (is) w.sessionStorage.setItem('ojasfit_app', '1'); return is || !!w.sessionStorage.getItem('ojasfit_app') } catch (e) { return is }
  }
  function offline() { return navigator.onLine === false && !!(navigator.serviceWorker && navigator.serviceWorker.controller) }

  if (/[?&]start=/.test(location.search) || saved() || installed() || offline()) {
    d.title = 'OjasFit'
    if (home) {
      d.documentElement.style.background = '#0b0d1a'
      location.replace(home)
      d.write('<template>') // the rest of the page is read into it and never drawn
    } else {
      w.ojasfitApp = true
      d.write(__APP_TAGS__) // the app's own script and styles, exactly as Vite wrote them
    }
    return
  }
  d.write('<link rel="preload" as="image" fetchpriority="high" href="' + (home || './') + 'demo/pushup-0.webp">')

  // The page can come back later without loading again: with the Back button, or from another tab.
  function look() { if (saved()) { d.documentElement.style.visibility = 'hidden'; location.replace(home || './') } else d.documentElement.style.visibility = '' }
  w.addEventListener('pagehide', function () { d.documentElement.style.visibility = 'hidden' })
  w.addEventListener('pageshow', look)
  d.addEventListener('visibilitychange', function () { if (d.visibilityState === 'visible') look() })
})(window, document)
