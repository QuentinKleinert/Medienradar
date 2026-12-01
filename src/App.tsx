import { lazy, Suspense, useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { initAuth } from './lib/auth'
import { initFriendSync } from './lib/friends'
import { resumeQueue } from './lib/importRun'
import { onStorageFull } from './lib/storage'
import { useStore, useToasts } from './lib/store'
import { initProfileSync } from './lib/sharing'
import Dashboard from './pages/Dashboard'
import FriendProfile, { AccountFriendProfile } from './pages/FriendProfile'
import Friends from './pages/Friends'
import Library from './pages/Library'
import LibraryCategory from './pages/LibraryCategory'
import SearchPage from './pages/SearchPage'
import WorkDetail from './pages/WorkDetail'
import Radar from './pages/Radar'
import News from './pages/News'
import Universes from './pages/Universes'
import Collections from './pages/Collections'
import CollectionDetail from './pages/CollectionDetail'
import Assistant from './pages/Assistant'
import Favorites from './pages/Favorites'
import Stats from './pages/Stats'
import ProfilePreview from './pages/ProfilePreview'
import PublicProfile from './pages/PublicProfile'
import Settings from './pages/Settings'
import SharedCollection from './pages/SharedCollection'

// Nur bei Bedarf laden (Dateileser)
const ImportPage = lazy(() => import('./pages/ImportPage'))

export default function App() {
  useEffect(() => {
    initAuth()
    initProfileSync()
    initFriendSync()
    // Alte Umfänge, die nur noch nicht erschienene Staffeln ausschließen, aufheben
    useStore.getState().normalizeScopes()
    // Nach einem Import fehlende Folgenlisten weiterladen
    resumeQueue()
    let told = 0
    onStorageFull(() => {
      if (Date.now() - told < 120000) return
      told = Date.now()
      useToasts.getState().push('Der Speicher dieses Browsers ist voll – melde dich an, damit nichts verloren geht, oder entferne Einträge')
    })
  }, [])

  return (
    <HashRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/suche" element={<SearchPage />} />
          <Route path="/bibliothek" element={<Library />} />
          <Route path="/bibliothek/:kategorie" element={<LibraryCategory />} />
          <Route path="/werk/:id" element={<WorkDetail />} />
          <Route path="/radar" element={<Radar />} />
          <Route path="/news" element={<News />} />
          <Route path="/universen" element={<Universes />} />
          <Route path="/sammlungen" element={<Collections />} />
          <Route path="/sammlungen/:id" element={<CollectionDetail />} />
          <Route path="/s/vorschau/:id" element={<SharedCollection />} />
          <Route path="/s/:token" element={<SharedCollection />} />
          <Route path="/p/:token" element={<PublicProfile />} />
          <Route path="/freunde" element={<Friends />} />
          <Route path="/freunde/konto/:userId" element={<AccountFriendProfile />} />
          <Route path="/freunde/:id" element={<FriendProfile />} />
          <Route path="/heute" element={<Assistant />} />
          <Route path="/statistik" element={<Stats />} />
          <Route path="/lieblinge" element={<Favorites />} />
          <Route path="/profil" element={<ProfilePreview />} />
          <Route path="/einstellungen" element={<Settings />} />
          <Route
            path="/import"
            element={
              <Suspense fallback={<p className="muted">Lädt …</p>}>
                <ImportPage />
              </Suspense>
            }
          />
          {/* Fängt u. a. den OAuth-Rücksprung (#access_token=…) ab */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}
