// Navigation merken: woher man kam (für „← Bibliothek“ auf der Werkseite) und
// welches Werk zuletzt offen war (wird beim Zurückgehen kurz hervorgehoben).

import { typeFromSlug } from './libraryView'
import { typePlural } from './sharing'

let current: string | null = null
let previous: string | null = null
let lastWork: string | null = null

export function trackLocation(pathname: string) {
  if (current === pathname) return
  const m = current?.match(/^\/werk\/([^/]+)/)
  if (m) lastWork = decodeURIComponent(m[1]!)
  previous = current
  current = pathname
}

// Zuletzt geöffnetes Werk (einmal abholen)
export function takeLastWork(): string | null {
  const id = lastWork
  lastWork = null
  return id
}

// Seite vor `here` (die Werkseite wird angezeigt, bevor der neue Pfad gemerkt ist)
export function previousPath(here: string): string | null {
  return before(here)
}

function before(here: string): string | null {
  return current === here ? previous : current
}

// Gibt es in der App einen Schritt zurück? (React Router zählt mit)
export function canGoBack(here: string): boolean {
  const idx = (window.history.state as { idx?: number } | null)?.idx
  return typeof idx === 'number' && idx > 0 && !!before(here)
}

// „← Bibliothek“, „← Filme“, „← Suche“ …
export function backLabel(here: string): string {
  const p = canGoBack(here) ? before(here) ?? '' : '/bibliothek'
  if (p === '/bibliothek') return 'Bibliothek'
  const cat = p.match(/^\/bibliothek\/([^/]+)/)
  if (cat) {
    const t = typeFromSlug(cat[1])
    return t ? typePlural(t) : 'Bibliothek'
  }
  if (p.startsWith('/suche')) return 'Suche'
  if (p === '/') return 'Start'
  if (p.startsWith('/radar')) return 'Release-Radar'
  if (p.startsWith('/profil')) return 'Mein Profil'
  if (p.startsWith('/freunde')) return 'Freunde'
  if (p.startsWith('/universen')) return 'Universen'
  if (p.startsWith('/sammlungen')) return 'Sammlungen'
  if (p.startsWith('/statistik')) return 'Statistik'
  return 'Zurück'
}
