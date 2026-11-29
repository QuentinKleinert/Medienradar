// Filmreihen (z. B. „John Wick Filmreihe“ mit Teil 1–4) als EIN Eintrag in der
// Bibliothek. Die einzelnen Filme bleiben eigene Werke mit eigenem Status und
// eigener Bewertung, stehen aber unter der Reihe (Gruppe „Teile der Reihe“).
// Ableger wie „Ballerina“ oder „The Continental“ kommen in die Gruppe „Ableger“.

import { fetchTmdbCollection, TMDB_ATTRIBUTION, tmdbMovieCollection } from './api/tmdb'
import { useStore } from './store'
import type { EntryStatus, ExcludedPart, LibraryEntry, Work } from './types'
import { nowISO, PARTS_GROUP, seriesKindLabel, seriesPartsNoun, todayISO, uid } from './utils'

// Status der Reihe aus ihren Teilen ableiten
export function collectionStatus(parts: LibraryEntry[]): EntryStatus {
  if (!parts.length) return 'geplant'
  if (parts.every((e) => e.status === 'abgeschlossen')) return 'abgeschlossen'
  if (parts.some((e) => e.status === 'abgeschlossen' || e.status === 'aktiv')) return 'aktiv'
  return 'geplant'
}

export function collectionParts(collectionId: string): LibraryEntry[] {
  const { entries } = useStore.getState()
  return Object.values(entries)
    .filter((e) => e.parentWorkId === collectionId && (e.subGroup ?? '') === PARTS_GROUP)
    .sort((a, b) => (a.subOrder ?? 999) - (b.subOrder ?? 999))
}

// Fortschritt einer Reihe: gesehene Teile / alle Teile
export function collectionProgress(collectionId: string, entries: Record<string, LibraryEntry>): { done: number; total: number } {
  const parts = Object.values(entries).filter((e) => e.parentWorkId === collectionId && e.subGroup === PARTS_GROUP)
  return { done: parts.filter((e) => e.status === 'abgeschlossen').length, total: parts.length }
}

// Reihe von TMDB übernehmen. `status`: „Kenne ich“ (alle erschienenen Teile
// gesehen) oder „Merken“; ohne Angabe bleiben vorhandene Einträge, wie sie sind.
export async function importFilmCollection(
  tmdbCollectionId: number,
  status?: 'abgeschlossen' | 'geplant',
  // Nur bestimmte Filme (z. B. die mit Daniel Craig) unter eigenem Namen
  opts?: { onlyKeys?: string[]; name?: string },
): Promise<{ workId: string; parts: number; name: string }> {
  const full = await fetchTmdbCollection(tmdbCollectionId)
  const subset = !!opts?.onlyKeys && opts.onlyKeys.length < full.parts.length
  const c = subset ? { ...full, parts: full.parts.filter((p) => opts!.onlyKeys!.includes(p.external.id ?? '')) } : full
  const name = opts?.name?.trim() || full.name
  const slug = name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '')
  const today = todayISO()
  const genres = [...new Set(c.parts.flatMap((p) => p.genres))].slice(0, 4)
  const container: Work = {
    id: uid('w_'),
    type: 'film',
    isCollection: true,
    title: name,
    // Name von TMDB (deutsch) – bei eigenem Namen bleibt der, wie er ist
    titleDe: !subset && name === full.name ? full.name : undefined,
    titleChosen: subset || name !== full.name ? true : undefined,
    year: c.parts[0]?.year,
    genres,
    description: c.overview,
    image: c.image,
    external: {
      source: 'tmdb',
      // Teilauswahl als eigene Reihe (James Bond – Daniel Craig ≠ ganze Reihe)
      id: subset || name !== full.name ? `collection_${c.id}_${slug}` : `collection_${c.id}`,
      url: `https://www.themoviedb.org/collection/${c.id}`,
      attribution: TMDB_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    totalUnits: c.parts.length,
    unitLabel: 'Filme',
  }
  const st = useStore.getState()
  const containerId = st.upsertWork(container)
  useStore.getState().updateWork(containerId, { isCollection: true, totalUnits: c.parts.length, unitLabel: 'Filme' })

  // Bewusst weggelassene Filme (z. B. Matrix 4) nicht wieder hineinholen –
  // außer der Film steht inzwischen selbst in der Bibliothek
  const excludedKeys = new Set(useStore.getState().entries[containerId]?.excludedParts?.map((p) => p.key) ?? [])
  const reincluded: string[] = []
  c.parts.forEach((part, i) => {
    const key = part.external.id ?? ''
    if (excludedKeys.has(key)) {
      const st0 = useStore.getState()
      const have = Object.values(st0.works).find((w) => w.external.source === 'tmdb' && w.external.id === key)
      if (!have || !st0.entries[have.id]) return
      reincluded.push(key)
    }
    const childId = useStore.getState().upsertWork(part)
    // Zustand NACH dem Anlegen lesen (sonst fehlt das neue Werk)
    const s = useStore.getState()
    const date = c.dates[part.external.id ?? '']
    const released = !!date && date <= today
    if (!s.entries[childId]) {
      s.addToLibrary(s.works[childId]!, status === 'abgeschlossen' && released ? 'abgeschlossen' : 'geplant')
    } else if (status === 'abgeschlossen' && released) {
      s.updateEntry(childId, { status: 'abgeschlossen' })
    }
    useStore.getState().setEntryParent(childId, containerId, PARTS_GROUP)
    useStore.getState().updateEntry(childId, { subOrder: i + 1 })
  })

  if (reincluded.length) {
    const own = useStore.getState().entries[containerId]
    useStore.getState().updateEntry(containerId, {
      excludedParts: own?.excludedParts?.filter((p) => !reincluded.includes(p.key)),
    })
  }
  const parts = collectionParts(containerId)
  const s = useStore.getState()
  if (!s.entries[containerId]) s.addToLibrary(s.works[containerId]!, status === 'geplant' ? 'geplant' : collectionStatus(parts))
  else s.updateEntry(containerId, { status: collectionStatus(parts) })
  return { workId: containerId, parts: c.parts.length, name }
}

// Eigene Filmreihe ohne TMDB-Vorlage (Filme fügst du danach hinzu)
export function createCustomCollection(
  name: string,
  firstFilmId?: string,
  type: 'film' | 'spiel' | 'buch' | 'manga' | 'lightnovel' | 'webnovel' | 'comic' = 'film',
): string {
  const st = useStore.getState()
  const work: Work = {
    id: uid('w_'),
    type,
    isCollection: true,
    title: name.trim().slice(0, 120) || `Meine ${seriesKindLabel(type)}`,
    titleChosen: true,
    genres: [],
    external: { source: 'manuell', id: uid('reihe_'), lastChecked: nowISO() },
    unitLabel: seriesPartsNoun(type),
  }
  const id = st.upsertWork(work)
  const first = firstFilmId ? useStore.getState().entries[firstFilmId] : undefined
  useStore.getState().addToLibrary(useStore.getState().works[id]!, first?.status ?? 'geplant')
  if (firstFilmId) {
    const s = useStore.getState()
    if (!s.entries[firstFilmId]) s.addToLibrary(s.works[firstFilmId]!, 'geplant')
    useStore.getState().setEntryParent(firstFilmId, id, PARTS_GROUP)
    useStore.getState().updateEntry(firstFilmId, { subOrder: 1 })
    const fw = useStore.getState().works[firstFilmId]
    if (fw?.image) useStore.getState().updateWork(id, { image: fw.image, year: fw.year, genres: fw.genres.slice(0, 4) })
  }
  return id
}

// Ein einzelner TMDB-Film → zu welcher Reihe gehört er? (null = keiner)
export async function findCollectionForFilm(work: Work): Promise<{ id: number; name: string } | null> {
  const m = work.external.source === 'tmdb' ? (work.external.id ?? '').match(/^movie_(\d+)$/) : null
  if (!m) return null
  return tmdbMovieCollection(Number(m[1]))
}

// Filme einer Reihe nach Erscheinungsjahr neu nummerieren (nach dem Hinzufügen)
export function resortParts(collectionId: string) {
  const { entries, works } = useStore.getState()
  const parts = Object.values(entries)
    .filter((e) => e.parentWorkId === collectionId && e.subGroup === PARTS_GROUP)
    .sort((a, b) => (works[a.workId]?.year ?? 9999) - (works[b.workId]?.year ?? 9999))
  parts.forEach((e, i) => useStore.getState().updateEntry(e.workId, { subOrder: i + 1 }))
  // Cover/Jahr einer eigenen Reihe vom ersten Film übernehmen, falls noch keins da ist
  const coll = useStore.getState().works[collectionId]
  const first = parts[0] ? works[parts[0].workId] : undefined
  if (coll && first && (!coll.image || !coll.year)) {
    useStore.getState().updateWork(collectionId, { image: coll.image ?? first.image, year: coll.year ?? first.year })
  }
}

// Film in eine bestehende Reihe einsortieren
export function addFilmToCollection(filmId: string, collectionId: string) {
  const s = useStore.getState()
  if (!s.entries[filmId]) s.addToLibrary(s.works[filmId]!, 'geplant')
  useStore.getState().setEntryParent(filmId, collectionId, PARTS_GROUP)
  resortParts(collectionId)
  const parts = collectionParts(collectionId)
  const own = useStore.getState().entries[collectionId]
  if (own && useStore.getState().works[collectionId]?.type !== 'spiel') {
    useStore.getState().updateEntry(collectionId, { status: collectionStatus(parts) })
  }
}

// ─── Bewusst weggelassene Filme (z. B. Matrix 4) ────────────────────────

// TMDB-Nummer der Reihe („collection_2344“ bzw. Teilauswahl „collection_645_…“)
export function tmdbCollectionId(work: Work): { id: number; subset: boolean } | null {
  const m = work.external.source === 'tmdb' ? (work.external.id ?? '').match(/^collection_(\d+)(_.+)?$/) : null
  return m ? { id: Number(m[1]), subset: !!m[2] } : null
}

function partKey(w: Work): string {
  return w.external.source === 'tmdb' && w.external.id ? w.external.id : w.id
}

function syncCollectionStatus(collectionId: string) {
  const own = useStore.getState().entries[collectionId]
  // Spielereihen haben einen eigenen Status (Teile sind optional)
  if (!own || useStore.getState().works[collectionId]?.type === 'spiel') return
  const next = collectionStatus(collectionParts(collectionId))
  if (own.status !== next) useStore.getState().updateEntry(collectionId, { status: next })
}

function addExcluded(collectionId: string, part: ExcludedPart) {
  const own = useStore.getState().entries[collectionId]
  if (!own) return
  const list = (own.excludedParts ?? []).filter((p) => p.key !== part.key)
  useStore.getState().updateEntry(collectionId, { excludedParts: [...list, part] })
}

// Film, der schon in der Reihe steht, herausnehmen und als „weggelassen“
// vermerken. Er verschwindet aus der Bibliothek (Papierkorb, rückgängig machbar).
export function excludePart(collectionId: string, filmId: string, seen: boolean, order?: number) {
  const st = useStore.getState()
  const w = st.works[filmId]
  const e = st.entries[filmId]
  if (!w) return
  // Zuerst entfernen: „Rückgängig“ stellt dann beides wieder her
  if (e) st.removeEntry(filmId)
  addExcluded(collectionId, {
    key: partKey(w),
    title: w.title,
    year: w.year,
    image: w.image,
    order,
    seen,
    rating: e?.rating,
    at: nowISO(),
  })
  syncCollectionStatus(collectionId)
}

// Film der Reihe, der (noch) nicht in der Bibliothek ist, direkt weglassen
export function excludeMissingPart(collectionId: string, part: Work, seen: boolean, order?: number) {
  addExcluded(collectionId, {
    key: partKey(part),
    title: part.title,
    year: part.year,
    image: part.image,
    order,
    seen,
    at: nowISO(),
  })
  syncCollectionStatus(collectionId)
}

// Fehlenden Film dazunehmen (gesehen oder gemerkt)
export function includeMissingPart(collectionId: string, part: Work, status: EntryStatus) {
  const id = useStore.getState().upsertWork(part)
  const s = useStore.getState()
  if (!s.entries[id]) s.addToLibrary(s.works[id]!, status)
  else s.updateEntry(id, { status })
  addFilmToCollection(id, collectionId)
}

// Weggelassenen Film wieder in die Reihe aufnehmen (mit alter Bewertung)
export async function restoreExcludedPart(collectionId: string, key: string): Promise<void> {
  const st = useStore.getState()
  const own = st.entries[collectionId]
  const part = own?.excludedParts?.find((p) => p.key === key)
  if (!own || !part) return
  let work = Object.values(st.works).find((w) => partKey(w) === key || w.id === key)
  if (!work) {
    const coll = st.works[collectionId] ? tmdbCollectionId(st.works[collectionId]!) : null
    if (coll) work = (await fetchTmdbCollection(coll.id)).parts.find((p) => p.external.id === key)
  }
  if (!work) throw new Error('Film nicht gefunden')
  includeMissingPart(collectionId, work, part.seen ? 'abgeschlossen' : 'geplant')
  const id = Object.values(useStore.getState().works).find((w) => partKey(w) === partKey(work!))?.id
  if (id && part.rating != null) useStore.getState().updateEntry(id, { rating: part.rating })
  const fresh = useStore.getState().entries[collectionId]
  useStore.getState().updateEntry(collectionId, {
    excludedParts: (fresh?.excludedParts ?? []).filter((p) => p.key !== key),
  })
  syncCollectionStatus(collectionId)
}
