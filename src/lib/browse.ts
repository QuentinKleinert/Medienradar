// Stöbern ohne Suchbegriff: lange Listen je Kategorie, seitenweise geladen
// (bis etwa 1000 Titel). Geladene Seiten bleiben für die Sitzung im Speicher,
// damit „Zurück“ wieder an derselben Stelle der Liste landet.

import { browseAniList } from './api/anilist'
import { browseOpenLibrary } from './api/openlibrary'
import { browseIgdb } from './api/proxied'
import { browseTmdbCollections, discoverTmdb, type TmdbCollection } from './api/tmdb'
import { browseVndb } from './api/vndb'
import { genreKey, type Genre } from './genres'
import type { PopularCategory } from './popular'
import type { Work } from './types'
import { hasRange, rangeKey, type YearRange } from './years'

export type BrowseSort = 'beliebt' | 'trend' | 'best' | 'laeuft'

export interface BrowseFilter {
  range?: YearRange
  genres?: Genre[]
}

export const filterKey = (f: BrowseFilter | undefined) => `${rangeKey(f?.range)}|${genreKey(f?.genres)}`

interface BrowseDef {
  title: string
  source: string
  sorts: { key: BrowseSort; label: string }[]
  max: number // höchstens so viele Titel
  load: (page: number, sort: BrowseSort, range?: YearRange, genres?: Genre[]) => Promise<{ works: Work[]; hasMore: boolean }>
}

export const BROWSE: Record<PopularCategory, BrowseDef> = {
  anime: {
    title: 'Anime',
    source: 'AniList',
    sorts: [
      { key: 'beliebt', label: 'Beliebteste' },
      { key: 'trend', label: 'Gerade angesagt' },
      { key: 'best', label: 'Bestbewertet' },
    ],
    max: 1000,
    load: (p, s, r, g) => browseAniList('ANIME', p, s === 'trend' ? 'trend' : s === 'best' ? 'best' : 'beliebt', r, g),
  },
  manga: {
    title: 'Manga & Light Novels',
    source: 'AniList',
    sorts: [
      { key: 'beliebt', label: 'Beliebteste' },
      { key: 'trend', label: 'Gerade angesagt' },
      { key: 'best', label: 'Bestbewertet' },
    ],
    max: 1000,
    load: (p, s, r, g) => browseAniList('MANGA', p, s === 'trend' ? 'trend' : s === 'best' ? 'best' : 'beliebt', r, g),
  },
  serien: {
    title: 'Serien',
    source: 'TMDB',
    sorts: [
      { key: 'beliebt', label: 'Beliebteste' },
      { key: 'laeuft', label: 'Läuft gerade' },
      { key: 'best', label: 'Bestbewertet' },
    ],
    max: 1000,
    load: (p, s, r, g) => discoverTmdb('tv', p, s === 'best' ? 'best' : s === 'laeuft' ? 'laeuft' : 'beliebt', r, g),
  },
  filme: {
    title: 'Filme',
    source: 'TMDB',
    sorts: [
      { key: 'beliebt', label: 'Beliebteste' },
      { key: 'best', label: 'Bestbewertet' },
    ],
    max: 1000,
    load: (p, s, r, g) => discoverTmdb('movie', p, s === 'best' ? 'best' : 'beliebt', r, g),
  },
  spiele: {
    title: 'Videospiele',
    source: 'IGDB',
    sorts: [
      { key: 'beliebt', label: 'Meistgespielt' },
      { key: 'best', label: 'Bestbewertet' },
    ],
    max: 1000,
    load: (p, s, r, g) => browseIgdb(p, s === 'best' ? 'best' : 'beliebt', r, g),
  },
  vn: {
    title: 'Visual Novels',
    source: 'VNDB',
    sorts: [
      { key: 'beliebt', label: 'Beliebteste' },
      { key: 'best', label: 'Bestbewertet' },
    ],
    max: 1000,
    load: (p, s, r, g) => browseVndb(p, s === 'best' ? 'best' : 'beliebt', r, g),
  },
  buecher: {
    title: 'Bücher',
    source: 'Open Library',
    sorts: [
      { key: 'beliebt', label: 'Meistgelesen' },
      { key: 'best', label: 'Bestbewertet' },
    ],
    max: 1000,
    load: (p, s, r, g) => browseOpenLibrary(p, s === 'best' ? 'best' : 'beliebt', r, g),
  },
}

export interface BrowseState {
  works: Work[]
  page: number // zuletzt geladene Seite
  hasMore: boolean
}

// Sortierungen einer Kategorie – mit Jahresfilter ohne „Läuft gerade“
// (Serien eines bestimmten Jahrgangs, die gerade laufen, sind kaum welche)
export function browseSorts(cat: PopularCategory, f?: BrowseFilter): BrowseDef['sorts'] {
  const all = BROWSE[cat].sorts
  return hasRange(f?.range) ? all.filter((s) => s.key !== 'laeuft') : all
}

// Sitzungsspeicher je Kategorie + Sortierung + Filter
const store = new Map<string, BrowseState>()
const stateKey = (cat: PopularCategory, sort: BrowseSort, f?: BrowseFilter) => `${cat}:${sort}:${filterKey(f)}`

export function browseState(cat: PopularCategory, sort: BrowseSort, f?: BrowseFilter): BrowseState {
  return store.get(stateKey(cat, sort, f)) ?? { works: [], page: 0, hasMore: true }
}

const running = new Map<string, Promise<BrowseState>>()

// Nächste Seite laden (Doppelte heraus, Obergrenze beachten)
export function loadNextPage(cat: PopularCategory, sort: BrowseSort, f?: BrowseFilter): Promise<BrowseState> {
  const key = stateKey(cat, sort, f)
  const busy = running.get(key)
  if (busy) return busy
  const def = BROWSE[cat]
  const cur = browseState(cat, sort, f)
  if (!cur.hasMore || cur.works.length >= def.max) return Promise.resolve(cur)
  const p = def
    .load(cur.page + 1, sort, hasRange(f?.range) ? f.range : undefined, f?.genres?.length ? f.genres : undefined)
    .then(({ works, hasMore }) => {
      const seen = new Set(cur.works.map((w) => `${w.external.source}:${w.external.id}`))
      const fresh = works.filter((w) => {
        const k = `${w.external.source}:${w.external.id}`
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      const all = [...cur.works, ...fresh].slice(0, def.max)
      const next: BrowseState = { works: all, page: cur.page + 1, hasMore: hasMore && all.length < def.max && works.length > 0 }
      store.set(key, next)
      return next
    })
    .finally(() => running.delete(key))
  running.set(key, p)
  return p
}

// ─── Filmreihen ───────────────────────────────────────────────────────────
// Eine Seite = 20 bekannte Filme → deren Reihen. Je weiter hinten, desto mehr
// sind schon da; deshalb werden bei wenig Neuem gleich weitere Seiten geholt.

export type SeriesSort = 'beliebt' | 'trend' | 'best'
export const SERIES_SORTS: { key: SeriesSort; label: string }[] = [
  { key: 'beliebt', label: 'Bekannteste' },
  { key: 'trend', label: 'Gerade angesagt' },
  { key: 'best', label: 'Mit bestbewerteten Filmen' },
]

export interface SeriesState {
  list: TmdbCollection[]
  page: number
  hasMore: boolean
}

const SERIES_MAX = 600
const seriesStore = new Map<string, SeriesState>()
const seriesKey = (sort: SeriesSort, f?: BrowseFilter) => `${sort}:${filterKey(f)}`
const seriesRunning = new Map<string, Promise<SeriesState>>()

export function seriesState(sort: SeriesSort, f?: BrowseFilter): SeriesState {
  return seriesStore.get(seriesKey(sort, f)) ?? { list: [], page: 0, hasMore: true }
}

export function loadMoreSeries(sort: SeriesSort, f?: BrowseFilter): Promise<SeriesState> {
  const key = seriesKey(sort, f)
  const busy = seriesRunning.get(key)
  if (busy) return busy
  const run = async () => {
    let st = seriesState(sort, f)
    const start = st.list.length
    for (let i = 0; i < 4 && st.hasMore && st.list.length - start < 8; i++) {
      const r = await browseTmdbCollections(
        st.page + 1,
        sort,
        st.list.map((c) => c.id),
        hasRange(f?.range) ? f.range : undefined,
        f?.genres,
      )
      const have = new Set(st.list.map((c) => c.id))
      const list = [...st.list, ...r.list.filter((c) => !have.has(c.id))].slice(0, SERIES_MAX)
      st = { list, page: st.page + 1, hasMore: r.hasMore && list.length < SERIES_MAX }
      seriesStore.set(key, st)
    }
    return st
  }
  const p = run().finally(() => seriesRunning.delete(key))
  seriesRunning.set(key, p)
  return p
}
