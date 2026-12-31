import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { StoreProvider } from './lib/store.jsx'
import { AccountProvider } from './lib/account.jsx'
import Oops from './components/Oops.jsx'
import './fonts.css'
import './styles/base.css'
import './styles/player.css'
import './styles/home.css'
import './styles/finish.css'
import './styles/rest.css'
import { startOffline } from './lib/offline.js'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Oops>
      <StoreProvider>
        <AccountProvider>
          <App />
        </AccountProvider>
      </StoreProvider>
    </Oops>
  </StrictMode>
)

startOffline()
