// Adapter für Quellen hinter der media-proxy Edge Function:
// IGDB (Videospiele), Comic Vine (Comics), AnimeSchedule, Metron.
// Deren Schlüssel liegen als Secrets auf dem Server.

import { invokeFunction } from '../supabase'
import type { Work } from '../types'
import { igdbGenreParams, type Genre } from '../genres'
import { fameTier, nowISO, stripHtml, uid } from '../utils'
import type { YearRange } from '../years'

export const IGDB_ATTRIBUTION = 'Spieledaten von IGDB.com'
export const COMICVINE_ATTRIBUTION = 'Comic-Daten von Comic Vine (nichtkommerziell)'
export const METRON_ATTRIBUTION = 'Comic-Daten von Metron (CC BY-SA 4.0)'
export const ANIMESCHEDULE_ATTRIBUTION = 'Termine von AnimeSchedule.net'

export interface ProxyStatus {
  tmdb: boolean
  googlebooks: boolean
  igdb: boolean
  comicvine: boolean
  animeschedule: boolean
  metron: boolean
  groq: boolean
}

export async function fetchProxyStatus(): Promise<ProxyStatus | null> {
  const { data } = await invokeFunction<ProxyStatus>('media-proxy', { service: 'status' })
  return data ?? null
}

export interface IgdbGame {
  id: number
  name: string
  first_release_date?: number
  genres?: { name: string }[]
  themes?: { name: string }[] // „Action“, „Horror“, „Open world“ … führt IGDB als Themen
  summary?: string
  cover?: { image_id?: string }
  url?: string
  involved_companies?: { company?: { name?: string }; developer?: boolean }[]
  total_rating_count?: number
  alternative_names?: { name: string }[]
}

export function mapGame(g: IgdbGame): Work {
  return {
    id: uid('w_'),
    type: 'spiel' as const,
    title: g.name,
    altTitles: g.alternative_names?.length ? g.alternative_names.map((a) => a.name).slice(0, 6) : undefined,
    year: g.first_release_date
      ? new Date(g.first_release_date * 1000).getFullYear()
      : undefined,
    genres: [...(g.genres ?? []), ...(g.themes ?? [])].map((x) => x.name),
    description: g.summary,
    image: g.cover?.image_id
      ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${g.cover.image_id}.jpg`
      : undefined,
    people: (g.involved_companies ?? [])
      .filter((c) => c.developer && c.company?.name)
      .slice(0, 3)
      .map((c) => ({ name: c.company!.name!, role: 'Entwickler' })),
    external: {
      source: 'igdb' as const,
      id: String(g.id),
      url: g.url,
      attribution: IGDB_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    // Bewertungen bei IGDB (The Witcher 3: mehrere Tausend)
    fame: fameTier(g.total_rating_count, [15, 100, 500, 2000, 4000]),
  }
}

export async function searchIgdb(q: string, range?: YearRange, genres?: Genre[]): Promise<Work[]> {
  const { data, error, missingSecret } = await invokeFunction<{ data: IgdbGame[] }>(
    'media-proxy',
    { service: 'igdb', query: q, from: range?.from, to: range?.to, ...igdbGenreParams(genres) },
  )
  if (error) throw Object.assign(new Error(error), { missingSecret })
  return (data?.data ?? []).map(mapGame)
}

// Original ↔ Remake/Remaster (IGDB). Sondereditionen („Firefly Edition“) fliegen raus.
export interface IgdbRelated {
  originals: { work: Work; kind: 'Remake' | 'Remaster' }[] // dieses Spiel ist ein Remake/Remaster davon
  remakes: Work[]
  remasters: Work[]
}

export async function fetchIgdbRelated(gameId: number): Promise<IgdbRelated> {
  const { data, error } = await invokeFunction<{
    data: { remakes: IgdbGame[]; remasters: IgdbGame[]; remakeOf: IgdbGame[]; remasterOf: IgdbGame[] }
  }>('media-proxy', { service: 'igdb_related', id: gameId })
  if (error) throw new Error(error)
  const d = data?.data
  const keep = (g: IgdbGame) => !/\bedition\b/i.test(g.name)
  return {
    originals: [
      ...(d?.remakeOf ?? []).filter(keep).map((g) => ({ work: mapGame(g), kind: 'Remake' as const })),
      ...(d?.remasterOf ?? []).filter(keep).map((g) => ({ work: mapGame(g), kind: 'Remaster' as const })),
    ],
    remakes: (d?.remakes ?? []).filter(keep).map(mapGame),
    remasters: (d?.remasters ?? []).filter(keep).map(mapGame),
  }
}

// ─── Schwester-Editionen (Pokémon Schwarz ↔ Weiß) ─────────────────────────

interface IgdbAltName {
  name: string
  comment?: string
}

function germanName(alts?: IgdbAltName[]): string | undefined {
  return alts?.find((a) => /german/i.test(a.comment ?? ''))?.name
}

// Ähnlich benannt? (gleicher Wortanfang wie „Inazuma Eleven 3: …“ oder
// überwiegend gleiche Wörter wie „Pokémon Black/White Version“)
function similarTitles(a: string, b: string): boolean {
  const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean)
  const x = words(a)
  const y = words(b)
  if (!x.length || !y.length) return false
  let prefix = 0
  while (prefix < Math.min(x.length, y.length) && x[prefix] === y[prefix]) prefix++
  const inter = x.filter((w) => y.includes(w)).length
  const union = new Set([...x, ...y]).size
  return prefix / Math.min(x.length, y.length) >= 0.5 || inter / union >= 0.5
}

export interface IgdbEditions {
  selfDe?: string // deutscher Titel dieses Spiels („Pokémon Schwarz“)
  siblings: { work: Work; de?: string }[]
}

export async function fetchIgdbEditions(gameId: number): Promise<IgdbEditions> {
  const { data, error } = await invokeFunction<{
    data: {
      self: { name?: string; alternative_names?: IgdbAltName[] } | null
      siblings: (IgdbGame & { game_type?: number; alternative_names?: IgdbAltName[] })[]
    }
  }>('media-proxy', { service: 'igdb_editions', id: gameId })
  if (error) throw new Error(error)
  const self = data?.data?.self
  const selfName = self?.name ?? ''
  return {
    selfDe: germanName(self?.alternative_names),
    siblings: (data?.data?.siblings ?? [])
      .filter((g) => (g.game_type == null || g.game_type === 0) && similarTitles(selfName, g.name))
      .map((g) => ({ work: mapGame(g), de: germanName(g.alternative_names) })),
  }
}

// ─── Spielereihen (IGDB „Collections“ / „Franchises“, z. B. FIFA) ─────────

export interface IgdbSeriesHit {
  key: string // „c91“ (Collection) bzw. „f1110“ (Franchise)
  kind: 'collection' | 'franchise'
  id: number
  name: string
  count: number // Einträge bei IGDB (inkl. Ports – nur grob)
}

export async function searchIgdbSeries(q: string): Promise<IgdbSeriesHit[]> {
  const { data, error } = await invokeFunction<{
    data: { collections: { id: number; name: string; games?: number[] }[]; franchises: { id: number; name: string; games?: number[] }[] }
  }>('media-proxy', { service: 'igdb_series', query: q })
  if (error) throw new Error(error)
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const coll = (data?.data?.collections ?? []).map((c) => ({ key: `c${c.id}`, kind: 'collection' as const, id: c.id, name: c.name, count: c.games?.length ?? 0 }))
  // Franchise nur, wenn es keine gleichnamige Collection gibt
  const fr = (data?.data?.franchises ?? [])
    .filter((f) => !coll.some((c) => norm(c.name) === norm(f.name)))
    .map((f) => ({ key: `f${f.id}`, kind: 'franchise' as const, id: f.id, name: f.name, count: f.games?.length ?? 0 }))
  const nq = norm(q)
  return [...coll, ...fr]
    .filter((h) => h.count >= 2)
    .sort((a, b) => Number(norm(b.name) === nq) - Number(norm(a.name) === nq) || b.count - a.count)
}

// Hauptspiele einer Reihe (ohne Ports, DLCs, Bundles), nach Erscheinungsjahr
export async function fetchIgdbSeriesGames(hit: { kind: 'collection' | 'franchise'; id: number }): Promise<Work[]> {
  const { data, error } = await invokeFunction<{ data: (IgdbGame & { game_type?: number })[] }>('media-proxy', {
    service: 'igdb_series',
    id: hit.id,
    kind: hit.kind,
  })
  if (error) throw new Error(error)
  // 0 = Hauptspiel, 8 = Remake, 9 = Remaster
  return (data?.data ?? []).filter((g) => g.game_type == null || [0, 8, 9].includes(g.game_type)).map(mapGame)
}

// Stöbern: Spiele seitenweise (50 je Seite) – meistbewertet oder bestbewertet
export async function browseIgdb(
  page: number,
  sort: 'beliebt' | 'best',
  range?: YearRange,
  genres?: Genre[],
): Promise<{ works: Work[]; hasMore: boolean }> {
  const { data, error, missingSecret } = await invokeFunction<{ data: IgdbGame[] }>('media-proxy', {
    service: 'igdb_browse',
    page,
    sort,
    from: range?.from,
    to: range?.to,
    ...igdbGenreParams(genres),
  })
  if (error) throw Object.assign(new Error(error), { missingSecret })
  const list = data?.data ?? []
  return { works: list.map(mapGame), hasMore: list.length === 50 && page < 60 }
}

// Spiele, die gerade am meisten Aufmerksamkeit bekommen
export async function popularIgdb(limit = 18): Promise<Work[]> {
  const { data, error, missingSecret } = await invokeFunction<{ data: IgdbGame[] }>(
    'media-proxy',
    { service: 'igdb_popular' },
  )
  if (error) throw Object.assign(new Error(error), { missingSecret })
  return (data?.data ?? []).map(mapGame).filter((w) => w.image).slice(0, limit)
}

interface CvVolume {
  id: number
  name: string
  start_year?: string
  deck?: string | null
  description?: string | null
  image?: { medium_url?: string }
  site_detail_url?: string
  publisher?: { name?: string } | null
  count_of_issues?: number
}

export async function searchComicVine(q: string): Promise<Work[]> {
  const { data, error, missingSecret } = await invokeFunction<{ data: CvVolume[] }>(
    'media-proxy',
    { service: 'comicvine', query: q },
  )
  if (error) throw Object.assign(new Error(error), { missingSecret })
  return (data?.data ?? []).map((v) => ({
    id: uid('w_'),
    type: 'comic' as const,
    title: v.name,
    year: v.start_year ? Number(v.start_year) : undefined,
    genres: [],
    description: v.deck ?? (v.description ? stripHtml(v.description).slice(0, 400) : undefined),
    image: v.image?.medium_url,
    people: v.publisher?.name ? [{ name: v.publisher.name, role: 'Verlag' }] : undefined,
    external: {
      source: 'comicvine' as const,
      id: String(v.id),
      url: v.site_detail_url,
      attribution: COMICVINE_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    totalUnits: v.count_of_issues,
    unitLabel: 'Hefte',
  } satisfies Work))
}

interface MetronSeries {
  id: number
  series?: string
  name?: string
  __str__?: string
  year_began?: number
  issue_count?: number
}

export async function searchMetron(q: string): Promise<Work[]> {
  const { data, error, missingSecret } = await invokeFunction<{
    data: { results?: MetronSeries[] }
  }>('media-proxy', { service: 'metron', query: q })
  if (error) throw Object.assign(new Error(error), { missingSecret })
  return (data?.data?.results ?? []).map((s) => ({
    id: uid('w_'),
    type: 'comic' as const,
    title: s.__str__ ?? s.series ?? s.name ?? 'Unbekannt',
    year: s.year_began,
    genres: [],
    external: {
      source: 'metron' as const,
      id: String(s.id),
      url: `https://metron.cloud/series/${s.id}`,
      attribution: METRON_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    totalUnits: s.issue_count,
    unitLabel: 'Hefte',
  } satisfies Work))
}

interface AsAnime {
  route?: string
  title?: string
  english?: string
  year?: number
  season?: string
  genres?: { name?: string }[] | string[]
  description?: string
  imageVersionRoute?: string
  websites?: { official?: string }
}

export async function searchAnimeSchedule(q: string): Promise<Work[]> {
  const { data, error, missingSecret } = await invokeFunction<{
    data: { anime?: AsAnime[] } | AsAnime[]
  }>('media-proxy', { service: 'animeschedule', query: q })
  if (error) throw Object.assign(new Error(error), { missingSecret })
  const list = Array.isArray(data?.data) ? data!.data : (data?.data?.anime ?? [])
  return list.slice(0, 8).map((a) => ({
    id: uid('w_'),
    type: 'anime' as const,
    title: a.english || a.title || 'Unbekannt',
    altTitles: a.title && a.english && a.title !== a.english ? [a.title] : undefined,
    year: a.year,
    genres: (a.genres ?? [])
      .map((g) => (typeof g === 'string' ? g : (g.name ?? '')))
      .filter(Boolean)
      .slice(0, 4),
    description: a.description ? stripHtml(a.description).slice(0, 500) : undefined,
    image: a.imageVersionRoute
      ? `https://img.animeschedule.net/production/assets/public/img/${a.imageVersionRoute}`
      : undefined,
    external: {
      source: 'animeschedule' as const,
      id: a.route,
      url: a.route ? `https://animeschedule.net/anime/${a.route}` : undefined,
      attribution: ANIMESCHEDULE_ATTRIBUTION,
      lastChecked: nowISO(),
    },
  } satisfies Work))
}
