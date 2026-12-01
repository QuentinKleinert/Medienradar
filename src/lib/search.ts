// Vereinheitlichte Live-Suche über alle angebundenen Quellen.
// Jede Quelle meldet ihren Zustand einzeln (lädt / Treffer / Fehler /
// nicht konfiguriert), damit ein Ausfall einer Quelle nichts blockiert.

import {
  searchAniList,
  searchAniListCharacters,
  searchAniListStaff,
  searchPopularPrefix,
} from './api/anilist'
import { searchFigures, searchGameCharacters, searchTmdbPeople } from './api/figures'
import { searchBooks } from './api/googlebooks'
import {
  fetchJikanEpisodes,
  searchJikanAnime,
  searchJikanCharacters,
  searchJikanManga,
  searchJikanPeople,
} from './api/jikan'
import { searchMangaUpdates } from './api/mangaupdates'
import { searchOpenLibrary } from './api/openlibrary'
import {
  searchAnimeSchedule,
  searchComicVine,
  searchIgdb,
  searchMetron,
} from './api/proxied'
import { searchTmdb, searchTmdbWide } from './api/tmdb'
import { fetchShowWithEpisodes, searchShows } from './api/tvmaze'
import { searchVndb, searchVndbCharacters } from './api/vndb'
import { searchWikidata } from './api/wikidata'
import type { Genre } from './genres'
import { useStore } from './store'
import type { CharacterResult, Work } from './types'
import { normTitle } from './utils'
import { hasRange, type YearRange } from './years'

export type SearchCategory =
  | 'alle'
  | 'serien'
  | 'filme'
  | 'anime'
  | 'manga'
  | 'spiele'
  | 'vn'
  | 'buecher'
  | 'comics'
  | 'andere'

export const CATEGORY_LABEL: Record<SearchCategory, string> = {
  alle: 'Alle',
  serien: 'Serien',
  filme: 'Filme',
  anime: 'Anime',
  manga: 'Manga & LN',
  spiele: 'Spiele',
  vn: 'Visual Novels',
  buecher: 'Bücher',
  comics: 'Comics',
  andere: 'Andere (Wikidata)',
}

export interface SearchFilter {
  range?: YearRange
  genres?: Genre[]
}

export interface SourceDef {
  key: string
  label: string
  proxied?: boolean
  // Erscheinungsjahr und Genres: Quellen, die selbst danach filtern können, nutzen
  // es; alle anderen Treffer filtert die Suchseite selbst
  run: (q: string, f: SearchFilter) => Promise<Work[]>
}

const popularRun = (types: Work['type'][]) => async (q: string) => {
  const hits = await searchPopularPrefix(q)
  return hits.filter((w) => types.includes(w.type))
}

const SOURCES: Record<string, SourceDef> = {
  // Lokaler Präfix-Abgleich gegen die beliebtesten Titel – sofort da
  popularAll: {
    key: 'popularAll',
    label: 'Beliebt',
    run: popularRun(['anime', 'film', 'manga', 'lightnovel']),
  },
  popularAnime: { key: 'popularAnime', label: 'Beliebt', run: popularRun(['anime', 'film']) },
  popularManga: { key: 'popularManga', label: 'Beliebt', run: popularRun(['manga', 'lightnovel']) },
  tvmaze: { key: 'tvmaze', label: 'TVmaze', run: (q) => searchShows(q) },
  tmdb: { key: 'tmdb', label: 'TMDB', proxied: true, run: (q, f) => (f.genres?.length ? searchTmdbWide(q) : searchTmdb(q)) },
  jikanAnime: { key: 'jikanAnime', label: 'MyAnimeList Anime', run: (q) => searchJikanAnime(q) },
  jikanManga: { key: 'jikanManga', label: 'MyAnimeList Manga', run: (q) => searchJikanManga(q) },
  anilistAnime: { key: 'anilistAnime', label: 'AniList Anime', run: (q, f) => searchAniList(q, 'ANIME', f.range, f.genres) },
  anilistManga: { key: 'anilistManga', label: 'AniList Manga', run: (q, f) => searchAniList(q, 'MANGA', f.range, f.genres) },
  mangaupdates: { key: 'mangaupdates', label: 'MangaUpdates', run: (q) => searchMangaUpdates(q) },
  googlebooks: {
    key: 'googlebooks',
    label: 'Google Books',
    run: (q) => searchBooks(q),
  },
  openlibrary: { key: 'openlibrary', label: 'Open Library', run: (q, f) => searchOpenLibrary(q, f.genres) },
  vndb: { key: 'vndb', label: 'VNDB', run: (q, f) => searchVndb(q, f.genres) },
  igdb: { key: 'igdb', label: 'IGDB', proxied: true, run: (q, f) => searchIgdb(q, f.range, f.genres) },
  comicvine: { key: 'comicvine', label: 'Comic Vine', proxied: true, run: (q) => searchComicVine(q) },
  metron: { key: 'metron', label: 'Metron', proxied: true, run: (q) => searchMetron(q) },
  animeschedule: { key: 'animeschedule', label: 'AnimeSchedule', proxied: true, run: (q) => searchAnimeSchedule(q) },
  wikidata: { key: 'wikidata', label: 'Wikidata', run: (q) => searchWikidata(q) },
}

export const CATEGORY_SOURCES: Record<SearchCategory, string[]> = {
  alle: ['popularAll', 'tvmaze', 'anilistAnime', 'tmdb', 'anilistManga', 'igdb', 'openlibrary', 'googlebooks', 'vndb'],
  serien: ['tvmaze', 'tmdb'],
  filme: ['tmdb', 'wikidata'],
  anime: ['popularAnime', 'anilistAnime', 'jikanAnime', 'tvmaze', 'animeschedule'],
  manga: ['popularManga', 'anilistManga', 'jikanManga', 'mangaupdates'],
  spiele: ['igdb', 'wikidata'],
  vn: ['vndb'],
  buecher: ['googlebooks', 'openlibrary'],
  comics: ['comicvine', 'metron'],
  andere: ['wikidata'],
}

// Quellen, die erst ab einer Mindestlänge sinnvoll antworten
const MIN_LENGTH: Record<string, number> = {
  anilistAnime: 3,
  anilistManga: 3,
  googlebooks: 2,
  openlibrary: 3,
  wikidata: 2,
  vndb: 2,
  mangaupdates: 2,
  igdb: 2,
  comicvine: 2,
  metron: 2,
  animeschedule: 2,
  tmdb: 2,
}

const SOURCE_TIMEOUT = 12000

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Zeitüberschreitung – Quelle antwortet nicht')),
      SOURCE_TIMEOUT,
    )
    p.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (e) => {
        clearTimeout(timer)
        reject(e)
      },
    )
  })
}

export interface SourceState {
  key: string
  label: string
  loading: boolean
  error?: string
  notConfigured?: boolean
  works: Work[]
}

export function getSource(key: string): SourceDef {
  return SOURCES[key]!
}

// Startet die Suche für eine Kategorie; onUpdate wird je Quelle aufgerufen.
// Rückgabe: Abbruchfunktion (bei neuer Eingabe aufrufen).
export function runSearch(
  query: string,
  category: SearchCategory,
  onUpdate: (state: SourceState) => void,
  filter: SearchFilter = {},
): () => void {
  const f: SearchFilter = { range: hasRange(filter.range) ? filter.range : undefined, genres: filter.genres?.length ? filter.genres : undefined }
  let cancelled = false
  const keys = CATEGORY_SOURCES[category]
  for (const key of keys) {
    const src = SOURCES[key]!
    if (query.trim().length < (MIN_LENGTH[key] ?? 1)) {
      onUpdate({ key, label: src.label, loading: false, works: [] })
      continue
    }
    onUpdate({ key, label: src.label, loading: true, works: [] })
    withTimeout(src.run(query, f))
      .then((works) => {
        if (cancelled) return
        onUpdate({ key, label: src.label, loading: false, works })
      })
      .catch((e: Error & { notConfigured?: boolean; missingSecret?: boolean }) => {
        if (cancelled) return
        onUpdate({
          key,
          label: src.label,
          loading: false,
          works: [],
          error: e.message,
          notConfigured: e.notConfigured || e.missingSecret,
        })
      })
  }
  return () => {
    cancelled = true
  }
}

// Werk in den Katalog übernehmen und Detailinformationen (Episoden)
// asynchron nachladen.
export function importWork(work: Work): string {
  const store = useStore.getState()
  const workId = store.upsertWork(work)

  const needsEpisodes =
    (work.type === 'serie' || work.type === 'anime') &&
    !store.works[workId]?.episodes?.length

  if (needsEpisodes && work.external.source === 'tvmaze' && work.external.id) {
    fetchShowWithEpisodes(work.external.id)
      .then(({ episodes }) => useStore.getState().updateWork(workId, { episodes }))
      .catch(() => undefined)
  } else if (
    needsEpisodes &&
    work.external.source === 'jikan' &&
    work.external.id &&
    !work.external.id.startsWith('manga_')
  ) {
    fetchJikanEpisodes(work.external.id)
      .then((episodes) => {
        if (episodes.length) useStore.getState().updateWork(workId, { episodes })
      })
      .catch(() => undefined)
  }
  return workId
}

// ─── Charakter- und Personensuche (für Sammlungen) ────────────────────────

// Wie gut passt der Name? Genau, beginnt so, enthält alle Wörter
function nameRank(name: string, q: string): number {
  const n = normTitle(name.replace(/\s*\([^)]*\)$/, ''))
  const w = normTitle(q)
  if (n === w) return 3
  if (n.startsWith(`${w} `) || n.endsWith(` ${w}`)) return 2
  return w.split(' ').every((x) => n.includes(x)) ? 1 : 0
}

function mergeCharacters(lists: CharacterResult[][], q: string): CharacterResult[] {
  // Doppelte Namen zusammenfassen: AniList und MyAnimeList kennen dieselben Figuren.
  // Aus verschiedenen Bereichen bleiben gleichnamige nebeneinander (Kratos aus God of
  // War ↔ ein Anime-Kratos), sofern sie ein Bild haben
  const family = (c: CharacterResult) => (c.source === 'jikan' ? 'anilist' : c.source)
  const byName = new Map<string, CharacterResult>()
  for (const c of lists.flat()) {
    const key = `${family(c)}|${c.name.toLowerCase()}`
    const existing = byName.get(key)
    if (!existing || (!existing.image && c.image)) byName.set(key, c)
  }
  const pictured = new Set([...byName.values()].filter((c) => c.image).map((c) => c.name.toLowerCase()))
  const plain = new Set<string>()
  for (const [k, c] of [...byName]) {
    const n = c.name.toLowerCase()
    if (!c.image && (pictured.has(n) || plain.has(n))) byName.delete(k)
    else if (!c.image) plain.add(n)
  }
  // Passende Namen zuerst (sonst stehen bei „Walter White“ lauter andere Walter oben)
  return [...byName.values()].map((c, i) => ({ c, i, r: nameRank(c.name, q) })).sort((a, b) => b.r - a.r || Number(!!b.c.image) - Number(!!a.c.image) || a.i - b.i).map((x) => x.c).slice(0, 36)
}

// Ruft onUpdate auf, sobald eine Quelle geantwortet hat – eine langsame
// oder ausgefallene Quelle hält die anderen nicht auf.
function progressive(
  q: string,
  runs: Promise<CharacterResult[]>[],
  onUpdate: (results: CharacterResult[], done: boolean) => void,
): void {
  const lists: CharacterResult[][] = runs.map(() => [])
  let open = runs.length
  runs.forEach((run, i) => {
    // Eine hängende Quelle soll die Suche nicht endlos drehen lassen
    withTimeout(run)
      .then((res) => {
        lists[i] = res
      })
      .catch(() => undefined)
      .finally(() => {
        open--
        onUpdate(mergeCharacters(lists, q), open === 0)
      })
  })
}

export function searchCharacters(
  q: string,
  onUpdate: (results: CharacterResult[], done: boolean) => void,
): void {
  // Bei gleichem Namen gewinnt der erste Eintrag mit Bild
  progressive(q, [searchFigures(q), searchAniListCharacters(q), searchJikanCharacters(q), searchGameCharacters(q), searchVndbCharacters(q)], onUpdate)
}

export function searchPeople(
  q: string,
  onUpdate: (results: CharacterResult[], done: boolean) => void,
): void {
  progressive(q, [searchTmdbPeople(q), searchJikanPeople(q), searchAniListStaff(q)], onUpdate)
}
