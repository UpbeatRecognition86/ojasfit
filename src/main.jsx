import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { StoreProvider } from './lib/store.jsx'
import { AccountProvider } from './lib/account.jsx'
import '@fontsource-variable/anek-devanagari/wght.css'
import './styles.css'
import { loadVoicePack, loadVideoPack } from './lib/media.js'
import { startOffline } from './lib/offline.js'

loadVoicePack()
loadVideoPack()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <StoreProvider>
      <AccountProvider>
        <App />
      </AccountProvider>
    </StoreProvider>
  </StrictMode>
)

startOffline()
