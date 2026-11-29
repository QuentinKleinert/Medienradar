// Manga- und Light-Novel-Reihen (z. B. „Tokyo Ghoul“ + „Tokyo Ghoul:re“ oder
// „Classroom of the Elite“ + „Year 2“): Fortsetzungen und Ableger kommen aus den
// Beziehungen bei AniList. Die Reihe wird – wie Film- und Buchreihen – EIN
// Eintrag in der Bibliothek; jeder Teil behält Status, Fortschritt (Band/Kapitel)
// und Bewertung.

import { fetchAniListRelations } from './api/anilist'
import { collectionParts, collectionStatus } from './collections'
import { useStore } from './store'
import type { EntryStatus, Work } from './types'
import { nowISO, PARTS_GROUP, uid } from './utils'

export interface MangaSeriesPart {
  work: Work
  main: boolean // Hauptreihe (Vorgänger/Fortsetzungen) – sonst Ableger/Nebengeschichte
  relation: string // „Fortsetzung“, „Ableger“ …
  order: number
}

export interface MangaSeriesHit {
  name: string
  type: Work['type'] // manga oder lightnovel
  parts: MangaSeriesPart[]
}

const EXTRA_LABEL: Record<string, string> = {
  SIDE_STORY: 'Nebengeschichte',
  SPIN_OFF: 'Ableger',
  ALTERNATIVE: 'Andere Fassung',
}
export const MANGA_EXTRA_GROUP = 'Ableger'

const key = (w: Work) => `${w.external.source}:${w.external.id}`
const pause = () => new Promise((r) => setTimeout(r, 220))

export function isMangaSeriesCandidate(work: Work): boolean {
  return (work.type === 'manga' || work.type === 'lightnovel') && !work.isCollection && work.external.source === 'anilist'
}

// Gemeinsamer Anfang der Titel („Tokyo Ghoul“ / „Tokyo Ghoul:re“ → „Tokyo Ghoul“)
function commonName(titles: string[]): string {
  if (titles.length < 2) return titles[0] ?? ''
  let prefix = titles[0]!
  for (const t of titles.slice(1)) {
    let i = 0
    while (i < prefix.length && i < t.length && prefix[i]!.toLowerCase() === t[i]!.toLowerCase()) i++
    prefix = prefix.slice(0, i)
  }
  const cut = prefix.replace(/[\s:–\-,.(]+$/, '').trim()
  return cut.length >= 4 ? cut : titles[0]!
}

// Reihe zu einem Manga bzw. einer Light Novel zusammenstellen: erst zum ersten
// Teil zurück (Vorgänger), dann alle Fortsetzungen; dazu Nebengeschichten und
// Ableger derselben Art (Manga bleibt Manga, Light Novel bleibt Light Novel).
export async function loadMangaSeries(start: Work): Promise<MangaSeriesHit> {
  const type = start.type
  const sameKind = (w: Work) => w.type === type
  const relCache = new Map<string, Awaited<ReturnType<typeof fetchAniListRelations>>>()
  const rels = async (w: Work) => {
    const k = key(w)
    if (!relCache.has(k)) {
      relCache.set(k, await fetchAniListRelations(w).catch(() => []))
      await pause()
    }
    return relCache.get(k)!
  }

  // Zum Anfang der Reihe
  let first = start
  const seenBack = new Set([key(start)])
  for (let i = 0; i < 8; i++) {
    const prev = (await rels(first)).find((r) => r.relation === 'PREQUEL' && sameKind(r.work))
    if (!prev || seenBack.has(key(prev.work))) break
    seenBack.add(key(prev.work))
    first = prev.work
  }
  // Fortsetzungen der Reihe nach
  const main: Work[] = [first]
  for (let i = 0; i < 14; i++) {
    const cur = main[main.length - 1]!
    const next = (await rels(cur)).find(
      (r) => r.relation === 'SEQUEL' && sameKind(r.work) && !main.some((m) => key(m) === key(r.work)),
    )
    if (!next) break
    main.push(next.work)
  }
  if (!main.some((m) => key(m) === key(start))) main.splice(0, 0, start)

  // Ableger & Nebengeschichten der Hauptteile
  const extras: MangaSeriesPart[] = []
  for (const m of main) {
    for (const r of await rels(m)) {
      if (!EXTRA_LABEL[r.relation] || !sameKind(r.work)) continue
      if (main.some((x) => key(x) === key(r.work)) || extras.some((x) => key(x.work) === key(r.work))) continue
      extras.push({ work: r.work, main: false, relation: EXTRA_LABEL[r.relation]!, order: 100 + extras.length })
    }
  }

  const parts: MangaSeriesPart[] = [
    ...main.map((w, i) => ({ work: w, main: true, relation: i === 0 ? 'Erster Teil' : 'Fortsetzung', order: i + 1 })),
    ...extras,
  ]
  return { name: commonName(main.map((w) => w.title)), type, parts }
}

// Teile übernehmen: neue Reihe anlegen (oder in eine vorhandene aufnehmen).
// Was schon in der Bibliothek steht, behält Status, Fortschritt und Bewertung.
export function importMangaSeries(opts: {
  hit: MangaSeriesHit
  selected: MangaSeriesPart[]
  name: string
  status: EntryStatus
  containerId?: string
}): { workId: string; added: number } {
  const { hit, selected, status } = opts
  let containerId = opts.containerId
  if (!containerId) {
    const first = selected.find((p) => p.main) ?? selected[0]
    const container: Work = {
      id: uid('w_'),
      type: hit.type,
      isCollection: true,
      title: opts.name.trim().slice(0, 120) || hit.name,
      titleChosen: true,
      year: selected.map((p) => p.work.year).filter((y): y is number => !!y).sort((a, b) => a - b)[0],
      genres: first?.work.genres.slice(0, 4) ?? [],
      description: first?.work.description,
      image: first?.work.image,
      people: first?.work.people,
      external: {
        source: 'anilist',
        id: `mangaseries_${first?.work.external.id ?? uid('r')}`,
        lastChecked: nowISO(),
      },
      unitLabel: 'Teile',
    }
    containerId = useStore.getState().upsertWork(container)
    useStore.getState().addToLibrary(useStore.getState().works[containerId]!, 'geplant')
  }

  let added = 0
  for (const part of selected) {
    const id = useStore.getState().upsertWork(part.work)
    const s = useStore.getState()
    if (id === containerId || s.entries[id]?.parentWorkId === containerId) continue
    if (!s.entries[id]) s.addToLibrary(s.works[id]!, status)
    useStore.getState().setEntryParent(id, containerId, part.main ? PARTS_GROUP : MANGA_EXTRA_GROUP)
    useStore.getState().updateEntry(id, { subOrder: part.order })
    added++
  }

  const parts = collectionParts(containerId)
  useStore.getState().updateWork(containerId, { totalUnits: parts.length || undefined })
  if (parts.length) useStore.getState().updateEntry(containerId, { status: collectionStatus(parts) })
  return { workId: containerId, added }
}

// AniList-Startwerk einer vorhandenen Reihe (für „Weitere Teile von AniList“)
export function mangaSeriesStart(container: Work): Work | undefined {
  const { entries, works } = useStore.getState()
  const parts = Object.values(entries)
    .filter((e) => e.parentWorkId === container.id && works[e.workId]?.external.source === 'anilist')
    .sort((a, b) => (a.subOrder ?? 0) - (b.subOrder ?? 0))
  return parts[0] ? works[parts[0].workId] : undefined
}
