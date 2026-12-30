import { Component } from 'react'
import { tr } from '../lib/i18n.js'
import { APP } from '../config.js'

const read = () => { try { return localStorage.getItem(APP.storageKey) || '' } catch { return '' } }
function langNow() { try { return JSON.parse(read()).lang || 'en' } catch { return document.documentElement.lang || 'en' } }

// Shown instead of a blank page when something goes wrong while drawing the app. It uses nothing of
// the app's own state, which may be what broke. The file is the same as "Download backup" makes.
export default class Oops extends Component {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  componentDidCatch(e) { console.error(e) }
  render() {
    if (!this.state.broken) return this.props.children
    const lang = langNow()
    const save = () => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([read()], { type: 'application/json' }))
      a.download = `${APP.name.toLowerCase()}-backup.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    }
    return (
      <div className="app" lang={lang}>
        <div className="screen plain center" role="alert" style={{ justifyContent: 'center', minHeight: '100dvh' }}>
          <img src="./icon.svg" alt="" className="logo" style={{ margin: '0 auto' }} />
          <h1>{tr(lang, 'oopsTitle')}</h1>
          <p className="muted">{tr(lang, 'oopsSub')}</p>
          <button className="btn" onClick={() => location.reload()}>{tr(lang, 'tryAgain')}</button>
          {read() && <button className="btn ghost" onClick={save}>{tr(lang, 'oopsSave')}</button>}
        </div>
      </div>
    )
  }
}
