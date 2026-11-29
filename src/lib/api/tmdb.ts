// TMDB-Adapter: Filme und Serien. Der API-Schlüssel liegt als Secret auf
// dem Server (media-proxy) – Nutzer der App müssen nichts eintragen.
// Pflicht-Attribution siehe TMDB_ATTRIBUTION.

import { invokeFunction } from '../supabase'
import type { Work } from '../types'
import { tmdbGenreParams, type Genre } from '../genres'
import { fameTier, nowISO, uid } from '../utils'
import type { YearRange } from '../years'

export const TMDB_ATTRIBUTION =
  'Diese App verwendet die TMDB-API, wird aber von TMDB weder unterstützt noch zertifiziert.'

const IMG = 'https://image.tmdb.org/t/p/w342'

// Offizielle TMDB-Genre-IDs (Filme + Serien)
const GENRES: Record<number, string> = {
  28: 'Action', 12: 'Abenteuer', 16: 'Animation', 35: 'Komödie', 80: 'Krimi',
  99: 'Dokumentation', 18: 'Drama', 10751: 'Familie', 14: 'Fantasy', 36: 'Historie',
  27: 'Horror', 10402: 'Musik', 9648: 'Mystery', 10749: 'Romantik',
  878: 'Science-Fiction', 10770: 'TV-Film', 53: 'Thriller', 10752: 'Kriegsfilm',
  37: 'Western', 10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News',
  10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk',
  10768: 'War & Politics',
}

export interface TmdbResult {
  id: number
  media_type: 'movie' | 'tv' | 'person'
  title?: string
  name?: string
  original_title?: string
  original_name?: string
  original_language?: string
  release_date?: string
  first_air_date?: string
  overview?: string
  poster_path?: string | null
  genre_ids?: number[]
  vote_count?: number
}

export function mapResults(results: TmdbResult[], limit: number): Work[] {
  return results
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, limit)
    .map((r) => {
      const isMovie = r.media_type === 'movie'
      const title = (isMovie ? r.title : r.name) ?? 'Unbekannt'
      const orig = isMovie ? r.original_title : r.original_name
      const date = isMovie ? r.release_date : r.first_air_date
      return {
        id: uid('w_'),
        type: isMovie ? ('film' as const) : ('serie' as const),
        title,
        altTitles: orig && orig !== title ? [orig] : undefined,
        // Abfrage läuft auf Deutsch; bei englischsprachigen Filmen ist der
        // Originaltitel zugleich der englische („The Proposal“)
        titleDe: title,
        titleEn: r.original_language === 'en' && orig ? orig : undefined,
        year: date ? Number(date.slice(0, 4)) : undefined,
        genres: (r.genre_ids ?? []).map((g) => GENRES[g]).filter((g): g is string => !!g),
        description: r.overview || undefined,
        image: r.poster_path ? `${IMG}${r.poster_path}` : undefined,
        // Stimmen bei TMDB (Breaking Bad: rund 15 000)
        fame: fameTier(r.vote_count, [50, 500, 3000, 10000, 20000]),
        external: {
          source: 'tmdb' as const,
          id: `${r.media_type}_${r.id}`,
          url: `https://www.themoviedb.org/${r.media_type}/${r.id}`,
          attribution: TMDB_ATTRIBUTION,
          lastChecked: nowISO(),
        },
      } satisfies Work
    })
}

export async function searchTmdb(q: string, limit = 8, page = 1): Promise<Work[]> {
  const { data, error, missingSecret } = await invokeFunction<{ data: TmdbResult[] }>(
    'media-proxy',
    { service: 'tmdb', query: q, page },
  )
  if (error) throw Object.assign(new Error(error), { missingSecret })
  return mapResults(data?.data ?? [], limit)
}

// Mit Genre-Filter mehr Treffer holen (gefiltert wird auf der Suchseite)
export async function searchTmdbWide(q: string): Promise<Work[]> {
  const first = await searchTmdb(q, 20)
  if (first.length < 12) return first
  const more = await Promise.all([2, 3].map((p) => searchTmdb(q, 20, p).catch(() => [])))
  return [...first, ...more.flat()]
}

// Filme (oder Serien), die diese Woche gefragt sind
export async function trendingTmdb(kind: 'movie' | 'tv', limit = 18): Promise<Work[]> {
  const { data, error, missingSecret } = await invokeFunction<{ data: TmdbResult[] }>(
    'media-proxy',
    { service: 'tmdb_trending', kind },
  )
  if (error) throw Object.assign(new Error(error), { missingSecret })
  return mapResults(data?.data ?? [], limit).filter((w) => w.image)
}

// ─── Filmreihen (TMDB „Collections“) ─────────────────────────────────────

export interface TmdbCollection {
  id: number
  name: string // z. B. „John Wick Filmreihe“
  overview?: string
  image?: string
  parts: Work[] // Filme der Reihe, nach Erscheinungsdatum
  dates: Record<string, string | undefined> // external.id → Erscheinungsdatum
  directors?: string[] // Regie der ersten Filme (zum Unterscheiden ähnlicher Reihen)
}

interface RawCollection {
  id: number
  name: string
  overview?: string
  poster_path?: string | null
  parts?: TmdbResult[]
  directors?: string[]
}

function toCollection(c: RawCollection): TmdbCollection {
  const raw = [...(c.parts ?? [])]
    .map((p) => ({ ...p, media_type: 'movie' as const }))
    .sort((a, b) => (a.release_date || '9999').localeCompare(b.release_date || '9999'))
  const parts = mapResults(raw, 50)
  const dates: Record<string, string | undefined> = {}
  raw.forEach((p) => (dates[`movie_${p.id}`] = p.release_date || undefined))
  return {
    id: c.id,
    name: c.name,
    overview: c.overview || undefined,
    image: c.poster_path ? `${IMG}${c.poster_path}` : parts[0]?.image,
    parts,
    dates,
    directors: c.directors?.length ? c.directors : undefined,
  }
}

export interface TmdbCollectionHit {
  id: number
  name: string
  image?: string
  overview?: string
}

export async function searchTmdbCollections(q: string): Promise<TmdbCollectionHit[]> {
  const { data, error, missingSecret } = await invokeFunction<{
    data: { id: number; name: string; poster_path?: string | null; overview?: string }[]
  }>('media-proxy', { service: 'tmdb_collection_search', query: q })
  if (error) throw Object.assign(new Error(error), { missingSecret })
  return (data?.data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    image: c.poster_path ? `${IMG}${c.poster_path}` : undefined,
    overview: c.overview || undefined,
  }))
}

export async function fetchTmdbCollection(id: number): Promise<TmdbCollection> {
  const { data, error, missingSecret } = await invokeFunction<{ data: RawCollection }>('media-proxy', {
    service: 'tmdb_collection',
    id,
  })
  if (error || !data?.data) throw Object.assign(new Error(error ?? 'Filmreihe nicht gefunden'), { missingSecret })
  return toCollection(data.data)
}

// Filmreihen zu gefundenen Filmen (Batman Begins → „The Dark Knight
// Filmreihe“) plus per Name gefundene Reihen – mit Regie. Reihenfolge: erst
// die Reihen der Film-Treffer, dann die Namens-Treffer.
// many („Nur Reihen“): viel mehr Reihen, dafür ohne Regie
export async function collectionsForSearch(movieIds: number[], collectionIds: number[], many = false): Promise<TmdbCollection[]> {
  if (!movieIds.length && !collectionIds.length) return []
  const { data, error } = await invokeFunction<{ data: RawCollection[] }>('media-proxy', {
    service: 'tmdb_collections_for_movies',
    ids: movieIds,
    collectionIds,
    many,
  })
  if (error) throw new Error(error)
  return (data?.data ?? []).map(toCollection)
}

// Zu welcher Filmreihe gehört ein Film? (TMDB-ID ohne „movie_“)
export async function tmdbMovieCollection(movieId: number): Promise<{ id: number; name: string } | null> {
  const { data } = await invokeFunction<{ data: { belongs_to_collection?: { id: number; name: string } | null } }>(
    'media-proxy',
    { service: 'tmdb_movie', id: movieId },
  )
  return data?.data?.belongs_to_collection ?? null
}

// Hauptdarsteller je Film einer Reihe (external.id „movie_…“ → Namen)
export async function fetchCollectionCast(id: number): Promise<Record<string, string[]>> {
  const { data, error } = await invokeFunction<{ data: Record<string, string[]> }>('media-proxy', {
    service: 'tmdb_collection_cast',
    id,
  })
  if (error) throw new Error(error)
  return data?.data ?? {}
}

// ─── Titel in Deutsch und Englisch ───────────────────────────────────────

export interface TmdbTitles {
  en?: string
  de?: string
  original?: string
  lang?: string // Originalsprache, z. B. „en“, „es“
}

// Schlüssel wie „movie_18240“, „tv_71446“, „collection_263“ (je Abruf 40)
export async function fetchTmdbTitles(keys: string[]): Promise<Record<string, TmdbTitles>> {
  const out: Record<string, TmdbTitles> = {}
  for (let i = 0; i < keys.length; i += 40) {
    const { data, error } = await invokeFunction<{ data: Record<string, TmdbTitles> }>('media-proxy', {
      service: 'tmdb_titles',
      keys: keys.slice(i, i + 40),
    })
    if (error) throw new Error(error)
    Object.assign(out, data?.data ?? {})
  }
  return out
}

// ─── Filme zu einem Schlagwort (Franchises wie das MCU) ──────────────────

export interface KeywordMovies {
  parts: Work[] // nach Erscheinungsdatum
  dates: Record<string, string | undefined> // external.id → Datum
  votes: Record<string, number> // external.id → Anzahl Bewertungen (trennt Kinofilme von Kurzfilmen)
}

export async function fetchKeywordMovies(keywordId: number): Promise<KeywordMovies> {
  const { data, error, missingSecret } = await invokeFunction<{
    data: { movies: (TmdbResult & { vote_count?: number })[] }
  }>('media-proxy', { service: 'tmdb_keyword_movies', id: keywordId })
  if (error) throw Object.assign(new Error(error), { missingSecret })
  const raw = (data?.data?.movies ?? []).map((m) => ({ ...m, media_type: 'movie' as const }))
  const dates: Record<string, string | undefined> = {}
  const votes: Record<string, number> = {}
  raw.forEach((m) => {
    dates[`movie_${m.id}`] = m.release_date || undefined
    votes[`movie_${m.id}`] = m.vote_count ?? 0
  })
  return { parts: mapResults(raw, 200), dates, votes }
}

// Stöbern: Filme/Serien seitenweise (20 je Seite) – beliebt, bestbewertet, läuft gerade
export async function discoverTmdb(
  kind: 'movie' | 'tv',
  page: number,
  sort: 'beliebt' | 'best' | 'laeuft',
  range?: YearRange,
  genres?: Genre[],
): Promise<{ works: Work[]; hasMore: boolean }> {
  const { data, error, missingSecret } = await invokeFunction<{ data: TmdbResult[]; totalPages?: number }>(
    'media-proxy',
    { service: 'tmdb_discover', kind, page, sort, from: range?.from, to: range?.to, ...tmdbGenreParams(genres, kind) },
  )
  if (error) throw Object.assign(new Error(error), { missingSecret })
  return { works: mapResults(data?.data ?? [], 50), hasMore: page < (data?.totalPages ?? 1) }
}

// Filmreihen stöbern: Reihen der bekanntesten (bzw. angesagten) Filme, mit Jahr
// und Genre der Filme. `known`: schon geladene Reihen, werden übersprungen.
export async function browseTmdbCollections(
  page: number,
  sort: 'beliebt' | 'trend' | 'best',
  known: number[],
  range?: YearRange,
  genres?: Genre[],
): Promise<{ list: TmdbCollection[]; hasMore: boolean }> {
  const { data, error, missingSecret } = await invokeFunction<{ data: RawCollection[]; totalPages?: number }>('media-proxy', {
    service: 'tmdb_collection_browse',
    page,
    sort,
    collectionIds: known,
    from: range?.from,
    to: range?.to,
    ...tmdbGenreParams(genres, 'movie'),
  })
  if (error) throw Object.assign(new Error(error), { missingSecret })
  return {
    list: (data?.data ?? []).map(toCollection).filter((c) => c.parts.length > 1),
    hasMore: page < (data?.totalPages ?? 1),
  }
}
