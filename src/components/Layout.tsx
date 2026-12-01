import AssistantChat from './AssistantChat'
import AuthDialogs from './AuthDialogs'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigationType } from 'react-router-dom'
import { scrollLocked } from '../lib/mobilePanel'
import { takeLastWork, trackLocation } from '../lib/nav'
import { useAuth } from '../lib/auth'
import { useFriendNet } from '../lib/friends'
import { useStore, useToasts } from '../lib/store'
import { ensureTitles } from '../lib/titles'
import { Icon } from './ui'

const NAV = [
  { to: '/', label: 'Start', icon: 'home', section: null },
  { to: '/suche', label: 'Suche', icon: 'search', section: null },
  { to: '/bibliothek', label: 'Bibliothek', icon: 'library', section: null },
  { to: '/radar', label: 'Release-Radar', icon: 'radar', section: null },
  { to: '/news', label: 'Nachrichten', icon: 'news', section: null },
  { to: '/universen', label: 'Universen', icon: 'universe', section: 'Entdecken' },
  { to: '/sammlungen', label: 'Sammlungen', icon: 'layers', section: null },
  { to: '/freunde', label: 'Freunde', icon: 'users', section: null },
  { to: '/heute', label: 'Empfehlungen & KI', icon: 'sparkle', section: null },
  { to: '/statistik', label: 'Statistik', icon: 'chart', section: 'Du' },
  { to: '/lieblinge', label: 'Lieblinge', icon: 'badge', section: null },
  { to: '/profil', label: 'Mein Profil', icon: 'user', section: null },
  { to: '/einstellungen', label: 'Einstellungen', icon: 'settings', section: null },
]

// Untere Leiste auf dem Handy: vier feste Ziele plus „Mehr“ für den Rest
const MOBILE_NAV = [
  { to: '/', label: 'Start', icon: 'home' },
  { to: '/suche', label: 'Suche', icon: 'search' },
  { to: '/bibliothek', label: 'Bibliothek', icon: 'library' },
  { to: '/sammlungen', label: 'Listen', icon: 'layers' },
]
const MOBILE_MORE = NAV.filter((n) => !MOBILE_NAV.some((m) => m.to === n.to))

const SIDEBAR_KEY = 'medienradar-seitenleiste'

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === 'eingeklappt'
  } catch {
    return false
  }
}

function Brand({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <div className="brand">
      <svg className="brand-logo" width="26" height="26" viewBox="0 0 100 100" aria-hidden>
        <circle cx="50" cy="50" r="44" fill="none" stroke="var(--accent)" strokeWidth="6" />
        <circle cx="50" cy="50" r="24" fill="none" stroke="var(--accent)" strokeWidth="4" opacity=".5" />
        <circle cx="50" cy="50" r="7" fill="var(--accent)" />
        <line x1="50" y1="50" x2="86" y2="22" stroke="var(--amber)" strokeWidth="5" strokeLinecap="round" />
      </svg>
      <span className="nav-label">Medienradar</span>
      <button
        className="sidebar-toggle"
        onClick={onToggle}
        title={collapsed ? 'Seitenleiste ausklappen (⌘B / Strg+B)' : 'Seitenleiste einklappen (⌘B / Strg+B)'}
        aria-label={collapsed ? 'Seitenleiste ausklappen' : 'Seitenleiste einklappen'}
        aria-expanded={!collapsed}
      >
        <Icon name="sidebar" size={17} />
      </button>
    </div>
  )
}

export default function Layout() {
  const unreadNews = useStore((s) => s.news.filter((n) => !n.read && !n.hidden).length)
  const openRequests = useFriendNet(
    (s) => s.friendships.filter((f) => f.status === 'pending' && f.direction === 'eingehend').length,
  )
  const { toasts, dismiss } = useToasts()
  const undo = useStore((s) => s.undo)
  const undoCount = useStore((s) => s.undoCount)
  const push = useToasts((s) => s.push)
  const session = useAuth((s) => s.session)
  const lastAccount = useAuth((s) => s.lastAccount)
  const choice = useAuth((s) => s.choice)
  const syncStatus = useAuth((s) => s.syncStatus)
  const location = useLocation()
  const { pathname } = location
  const navType = useNavigationType()

  const [moreOpen, setMoreOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(readCollapsed)

  function toggleSidebar() {
    setCollapsed((c) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, c ? 'offen' : 'eingeklappt')
      } catch {
        /* nur für diese Sitzung */
      }
      return !c
    })
  }

  // ⌘B / Strg+B klappt die Seitenleiste um (nicht beim Tippen in Feldern)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'b' || e.shiftKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      e.preventDefault()
      toggleSidebar()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Scroll-Position je Seite merken: Beim Zurückgehen (Browser-Zurück oder
  // „← Bibliothek“) landet man wieder dort, wo man war – nicht ganz oben.
  const positions = useRef(new Map<string, number>())
  const lastPath = useRef(pathname)
  const activeKey = useRef(location.key)
  useEffect(() => {
    try {
      window.history.scrollRestoration = 'manual'
    } catch {
      /* ältere Browser */
    }
  }, [])
  useEffect(() => {
    const key = location.key
    // Nur für die gerade sichtbare Seite speichern (nicht beim Wechsel verfälschen)
    const onScroll = () => {
      // Festgehalten (KI-Fenster am Handy): nicht als „ganz oben“ merken
      if (activeKey.current === key && !scrollLocked()) positions.current.set(key, window.scrollY)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [location.key])

  useLayoutEffect(() => {
    activeKey.current = location.key
    trackLocation(pathname)
    setMoreOpen(false)
    const pathChanged = lastPath.current !== pathname
    lastPath.current = pathname
    const highlightId = takeLastWork()
    const target = navType === 'POP' ? positions.current.get(location.key) : undefined
    // Zuletzt geöffnetes Werk kurz aufleuchten lassen (z. B. „Die Odyssee“)
    const highlight = () => {
      if (!highlightId) return
      const el = document.querySelector(`[data-work-id="${CSS.escape(highlightId)}"]`)
      if (!el) return
      el.classList.remove('just-viewed')
      void (el as HTMLElement).offsetWidth
      el.classList.add('just-viewed')
      setTimeout(() => el.classList.remove('just-viewed'), 2600)
      return el
    }
    if (target != null) {
      // Warten, bis die Seite lang genug ist (Bibliothek baut sich gerade auf)
      let tries = 0
      const restore = () => {
        const max = document.documentElement.scrollHeight - window.innerHeight
        if (max < target - 2 && tries++ < 30) {
          setTimeout(restore, 30)
          return
        }
        window.scrollTo(0, target)
        highlight()
      }
      restore()
    } else if (navType === 'POP' && highlightId) {
      setTimeout(() => highlight()?.scrollIntoView({ block: 'center' }), 30)
    } else if (navType !== 'REPLACE' && pathChanged) {
      window.scrollTo(0, 0)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])

  // „Englische Titel bevorzugen“: neu hinzugefügte Filme & Serien im
  // Hintergrund nachschlagen (schon geprüfte werden übersprungen)
  const titleLang = useStore((s) => s.profile.titleLang)
  const entryCount = useStore((s) => Object.keys(s.entries).length)
  useEffect(() => {
    if (titleLang !== 'en') return
    const t = setTimeout(() => {
      ensureTitles(Object.keys(useStore.getState().entries)).catch(() => {
        /* TMDB gerade nicht erreichbar – beim nächsten Mal */
      })
    }, 2000)
    return () => clearTimeout(t)
  }, [titleLang, entryCount])

  const moreBadge = unreadNews + openRequests
  const moreActive = MOBILE_MORE.some((n) => pathname === n.to || pathname.startsWith(`${n.to}/`))

  return (
    <div className={`app-shell${collapsed ? ' sidebar-collapsed' : ''}`}>
      <aside className="sidebar">
        <Brand collapsed={collapsed} onToggle={toggleSidebar} />
        {NAV.map((item) => (
          <span key={item.to}>
            {item.section && <div className="nav-section">{item.section}</div>}
            <NavLink
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              title={collapsed ? item.label : undefined}
            >
              <Icon name={item.icon} />
              <span className="nav-label">{item.label}</span>
              {item.to === '/news' && unreadNews > 0 && (
                <span className="badge-count">{unreadNews}</span>
              )}
              {item.to === '/freunde' && openRequests > 0 && (
                <span className="badge-count" title="Offene Freundschaftsanfragen">{openRequests}</span>
              )}
            </NavLink>
          </span>
        ))}
        <div style={{ flex: 1 }} />
        <button
          className="btn ghost sm sidebar-undo"
          style={{ justifyContent: 'flex-start' }}
          disabled={undoCount === 0}
          title={collapsed ? 'Rückgängig' : undefined}
          onClick={() => {
            const label = undo()
            if (label) push(`Rückgängig: ${label}`)
          }}
        >
          <Icon name="undo" /> <span className="nav-label">Rückgängig</span>
        </button>
        <Link
          to="/einstellungen?tab=konto"
          className="nav-link"
          style={{ marginTop: 6, fontSize: 12.5 }}
          title={collapsed ? (session ? `${session.user.email} – Konto & Sync` : lastAccount ? 'Nicht mehr angemeldet – wieder anmelden' : 'Als Gast – anmelden') : undefined}
        >
          <Icon name="user" size={15} />
          {session ? (
            <span className="nav-label" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {session.user.email}
              <span className="faint" style={{ display: 'block' }}>
                {choice
                  ? 'Abgleich: bitte entscheiden'
                  : syncStatus === 'syncing'
                  ? 'Synchronisiert …'
                  : syncStatus === 'error'
                    ? 'Sync-Fehler'
                    : 'Cloud-Sync aktiv'}
              </span>
            </span>
          ) : (
            <span className="nav-label">
              {lastAccount ? 'Nicht mehr angemeldet' : 'Als Gast unterwegs'}
              <span className="faint" style={{ display: 'block' }}>
                {lastAccount ? 'Wieder anmelden' : 'Anmelden & sichern'}
              </span>
            </span>
          )}
        </Link>
      </aside>

      <main className="main">
        <Outlet />
      </main>

      {/* KI-Assistent: per Satz eintragen */}
      <AssistantChat />
      <AuthDialogs />

      <nav className="mobile-nav">
        {MOBILE_NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            <Icon name={item.icon} size={20} />
            {item.label}
          </NavLink>
        ))}
        <button
          type="button"
          className={moreActive || moreOpen ? 'active' : ''}
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          aria-label="Weitere Bereiche"
        >
          <span className="mobile-nav-icon">
            <Icon name={moreOpen ? 'x' : 'menu'} size={20} />
            {moreBadge > 0 && !moreOpen && <span className="dot" aria-hidden />}
          </span>
          Mehr
        </button>
      </nav>

      {moreOpen && (
        <>
          <div className="mobile-more-backdrop" onClick={() => setMoreOpen(false)} />
          <div className="mobile-more" role="menu">
            {MOBILE_MORE.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => (isActive ? 'active' : '')}
                role="menuitem"
              >
                <Icon name={item.icon} size={21} />
                {item.label}
                {item.to === '/news' && unreadNews > 0 && <span className="badge-count">{unreadNews}</span>}
                {item.to === '/freunde' && openRequests > 0 && (
                  <span className="badge-count">{openRequests}</span>
                )}
              </NavLink>
            ))}
          </div>
        </>
      )}

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span style={{ flex: 1 }}>{t.text}</span>
            {t.undoable && (
              <button
                className="btn sm"
                onClick={() => {
                  const label = undo()
                  if (label) push(`Rückgängig: ${label}`)
                  dismiss(t.id)
                }}
              >
                <Icon name="undo" size={13} /> Rückgängig
              </button>
            )}
            <button className="btn ghost xs" onClick={() => dismiss(t.id)} aria-label="Schließen">
              <Icon name="x" size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
