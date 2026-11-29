import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { authLink, supabase } from './lib/supabase'
import './styles/global.css'

function start() {
// Nach einer neuen Fassung gibt es alte Dateiteile nicht mehr → neu laden
window.addEventListener('vite:preloadError', () => {
  if (sessionStorage.getItem('medienradar-neu-geladen')) return
  sessionStorage.setItem('medienradar-neu-geladen', '1')
  location.reload()
})

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}

// Anmeldung über einen E-Mail-Link: erst die Anmeldung abschließen lassen, dann
// rendern – sonst könnte die Navigation die Angaben hinter „#“ vorher ersetzen.
if (authLink && !authLink.error && !authLink.other) {
  const wait = new Promise((r) => setTimeout(r, 8000))
  void Promise.race([supabase.auth.getSession(), wait]).finally(() => {
    if (window.location.hash.includes('access_token=')) window.history.replaceState(null, '', `${window.location.pathname}#/`)
    start()
  })
} else {
  start()
}
