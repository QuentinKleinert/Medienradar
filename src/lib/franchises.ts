// Franchise-Vorlagen: Filmuniversen, die TMDB nicht als EINE Filmreihe führt
// (z. B. das Marvel Cinematic Universe mit Phase 1–6). Die Filme kommen über
// ein TMDB-Schlagwort; Kurzfilme, Making-ofs & Co. werden herausgefiltert.
// Übernommen wird eine eigene Filmreihe mit den ausgewählten Filmen.

import { fetchKeywordMovies } from './api/tmdb'
import { collectionParts, collectionStatus } from './collections'
import { useStore } from './store'
import type { Work } from './types'
import { nowISO, PARTS_GROUP, todayISO, uid } from './utils'

export interface FranchisePhase {
  label: string
  until: string // letzter Erscheinungstag der Phase (ISO)
}

export interface FranchiseTemplate {
  id: string // „mcu“ – steckt in der externen ID der Reihe („franchise_mcu“)
  name: string
  match: RegExp // Suchbegriffe, bei denen die Vorlage erscheint
  keywordId: number // TMDB-Schlagwort
  minVotes: number // ab so vielen Bewertungen gilt ein erschienener Titel als Kinofilm
  specials: string[] // „Special Presentations“ (kein Kinofilm, aber offiziell dabei)
  phases: FranchisePhase[]
  sagas: { label: string; phases: string[] }[]
  defaultSaga?: string // beim Öffnen vorausgewählt
}

export const FRANCHISES: FranchiseTemplate[] = [
  {
    id: 'mcu',
    name: 'Marvel Cinematic Universe',
    match: /\b(marvel|mcu|infinity[ -]?saga|multiverse[ -]?saga)\b/i,
    keywordId: 180547, // „marvel cinematic universe (mcu)“
    minVotes: 1000,
    specials: ['movie_894205', 'movie_774752', 'movie_1439930'], // Werewolf by Night, Holiday Special, Punisher
    phases: [
      { label: 'Phase 1', until: '2012-12-31' },
      { label: 'Phase 2', until: '2015-12-31' },
      { label: 'Phase 3', until: '2019-12-31' },
      { label: 'Phase 4', until: '2022-12-31' },
      { label: 'Phase 5', until: '2025-06-30' },
      { label: 'Phase 6', until: '2027-12-31' },
      { label: 'Danach (angekündigt)', until: '9999-12-31' },
    ],
    sagas: [
      { label: 'Infinity Saga', phases: ['Phase 1', 'Phase 2', 'Phase 3'] },
      { label: 'Multiverse Saga', phases: ['Phase 4', 'Phase 5', 'Phase 6'] },
    ],
    defaultSaga: 'Infinity Saga',
  },
]

export function franchiseFor(query: string): FranchiseTemplate | undefined {
  const q = query.trim()
  if (q.length < 3) return undefined
  return FRANCHISES.find((f) => f.match.test(q))
}

export function franchiseById(id: string): FranchiseTemplate | undefined {
  return FRANCHISES.find((f) => f.id === id)
}

// „franchise_mcu“ → Vorlage (für „Weitere Filme wählen“ auf der Seite der Reihe)
export function franchiseOfWork(w: Work): FranchiseTemplate | undefined {
  const m = (w.external.id ?? '').match(/^franchise_([a-z0-9]+)/)
  return w.isCollection && m ? franchiseById(m[1]!) : undefined
}

export interface FranchiseFilm {
  key: string // „movie_1726“
  work: Work
  date?: string
  phase: string
  special: boolean
  released: boolean
}

const cache = new Map<string, { at: number; films: FranchiseFilm[] }>()

export async function loadFranchise(t: FranchiseTemplate): Promise<FranchiseFilm[]> {
  const hit = cache.get(t.id)
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.films
  const { parts, dates, votes } = await fetchKeywordMovies(t.keywordId)
  const today = todayISO()
  const recent = new Date(Date.now() - 60 * 86400_000).toISOString().slice(0, 10)
  const films: FranchiseFilm[] = []
  for (const w of parts) {
    const key = w.external.id ?? ''
    const date = dates[key]
    const released = !!date && date <= today
    const special = t.specials.includes(key)
    const v = votes[key] ?? 0
    // Erschienene Titel mit wenigen Bewertungen sind Kurzfilme, Making-ofs,
    // Podcasts … – frisch erschienene Filme bekommen eine Schonfrist
    if (released && !special && v < t.minVotes && !(date! >= recent && v >= 50)) continue
    const phase = (date && t.phases.find((p) => date <= p.until)?.label) || t.phases[t.phases.length - 1]!.label
    films.push({ key, work: w, date, phase, special, released })
  }
  films.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
  cache.set(t.id, { at: Date.now(), films })
  return films
}

// Schon übernommene Reihe dieser Vorlage (falls vorhanden)
export function franchiseContainer(t: FranchiseTemplate): string | undefined {
  const { works, entries } = useStore.getState()
  return Object.values(works).find(
    (w) => w.isCollection && (w.external.id ?? '').startsWith(`franchise_${t.id}`) && entries[w.id],
  )?.id
}

// Ausgewählte Filme als (eigene) Filmreihe übernehmen bzw. zur vorhandenen
// Reihe dazunehmen. Filme, die schon in einer anderen Reihe stehen (z. B.
// „Avengers Filmreihe“), wandern hierher; leere Reihen kommen in den Papierkorb.
export function importFranchise(
  t: FranchiseTemplate,
  films: FranchiseFilm[],
  keys: string[],
  name: string,
  status: 'abgeschlossen' | 'geplant',
): { workId: string; added: number; moved: string[]; emptied: string[] } {
  let containerId = franchiseContainer(t)
  if (!containerId) {
    const first = films.find((f) => keys.includes(f.key))
    const container: Work = {
      id: uid('w_'),
      type: 'film',
      isCollection: true,
      title: name.trim().slice(0, 120) || t.name,
      titleChosen: true,
      year: first?.work.year,
      genres: [...new Set(films.filter((f) => keys.includes(f.key)).flatMap((f) => f.work.genres))].slice(0, 4),
      description: `Deine Auswahl aus dem ${t.name}.`,
      image: first?.work.image,
      external: { source: 'tmdb', id: `franchise_${t.id}`, lastChecked: nowISO() },
      unitLabel: 'Filme',
    }
    containerId = useStore.getState().upsertWork(container)
    useStore.getState().addToLibrary(useStore.getState().works[containerId]!, 'geplant')
  } else if (name.trim() && name.trim() !== useStore.getState().works[containerId]?.title) {
    useStore.getState().updateWork(containerId, { title: name.trim().slice(0, 120), titleChosen: true })
  }

  const moved: string[] = []
  const oldParents = new Set<string>()
  let added = 0
  for (const f of films) {
    if (!keys.includes(f.key)) continue
    const childId = useStore.getState().upsertWork(f.work)
    const s = useStore.getState()
    const e = s.entries[childId]
    if (!e) {
      s.addToLibrary(s.works[childId]!, status === 'abgeschlossen' && f.released ? 'abgeschlossen' : 'geplant')
      added++
    } else {
      if (e.parentWorkId === containerId) continue
      if (e.parentWorkId && s.entries[e.parentWorkId]) {
        oldParents.add(e.parentWorkId)
        moved.push(s.works[childId]?.title ?? '')
      }
      if (status === 'abgeschlossen' && f.released && e.status !== 'abgeschlossen') {
        s.updateEntry(childId, { status: 'abgeschlossen' })
      }
      added++
    }
    useStore.getState().setEntryParent(childId, containerId, PARTS_GROUP)
  }

  // Reihenfolge nach Erscheinungsdatum der ganzen Vorlage
  const order = new Map(films.map((f, i) => [f.key, i + 1]))
  const st = useStore.getState()
  for (const e of collectionParts(containerId)) {
    const k = st.works[e.workId]?.external.id ?? ''
    const n = order.get(k)
    if (n && e.subOrder !== n) useStore.getState().updateEntry(e.workId, { subOrder: n })
  }

  // Alte Reihen, die jetzt leer sind („Avengers Filmreihe“ ohne Filme)
  const emptied: string[] = []
  for (const pid of oldParents) {
    const left = Object.values(useStore.getState().entries).some((x) => x.parentWorkId === pid)
    if (!left) {
      emptied.push(useStore.getState().works[pid]?.title ?? '')
      useStore.getState().removeEntry(pid)
    } else if (useStore.getState().works[pid]?.isCollection) {
      // Status der alten Reihe folgt den Filmen, die dort bleiben
      const rest = collectionParts(pid)
      useStore.getState().updateEntry(pid, { status: collectionStatus(rest) })
      useStore.getState().updateWork(pid, { totalUnits: rest.length })
    }
  }

  const parts = collectionParts(containerId)
  useStore.getState().updateWork(containerId, { totalUnits: parts.length })
  useStore.getState().updateEntry(containerId, { status: collectionStatus(parts) })
  return { workId: containerId, added, moved, emptied }
}
