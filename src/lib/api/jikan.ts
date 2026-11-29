// Jikan-Adapter (inoffizielle MyAnimeList-API): Anime, Manga, Charaktere
// und Personen – kostenlos, ohne Schlüssel, mit Bildern.
// Limits: ~3 Anfragen/Sekunde, 60/Minute.

import { invokeFunction } from '../supabase'
import type { CharacterResult, Episode, MediaType, ReleaseStatus, Work } from '../types'
import { nowISO, uid } from '../utils'

const BASE = 'https://api.jikan.moe/v4'
export const JIKAN_ATTRIBUTION = 'Daten von MyAnimeList über die Jikan-API'

interface JikanMedia {
  mal_id: number
  url: string
  images?: { jpg?: { image_url?: string; large_image_url?: string } }
  title: string
  title_english?: string | null
  titles?: { type: string; title: string }[]
  type?: string | null
  episodes?: number | null
  chapters?: number | null
  volumes?: number | null
  status?: string | null
  airing?: boolean
  publishing?: boolean
  synopsis?: string | null
  year?: number | null
  published?: { from?: string | null }
  aired?: { from?: string | null }
  genres?: { name: string }[]
  themes?: { name: string }[]
  studios?: { name: string }[]
  authors?: { name: string }[]
  duration?: string | null
}

function mapStatus(s?: string | null): ReleaseStatus {
  if (!s) return 'unbekannt'
  if (/finished/i.test(s)) return 'erschienen'
  if (/currently|publishing|airing/i.test(s)) return 'laufend'
  if (/not yet/i.test(s)) return 'angekuendigt'
  if (/hiatus/i.test(s)) return 'pausiert'
  if (/discontinued/i.test(s)) return 'eingestellt'
  return 'unbekannt'
}

function mapAnime(m: JikanMedia): Work {
  const isMovie = m.type === 'Movie'
  const runtime = m.duration ? parseInt(m.duration, 10) : NaN
  return {
    id: uid('w_'),
    type: isMovie ? 'film' : 'anime',
    title: m.title_english || m.title,
    altTitles: [m.title, ...(m.titles?.map((t) => t.title) ?? [])].filter(
      (t, i, a) => t && a.indexOf(t) === i,
    ),
    year: m.year ?? (m.aired?.from ? Number(m.aired.from.slice(0, 4)) : undefined),
    genres: [...(m.genres ?? []), ...(m.themes ?? [])].map((g) => g.name).slice(0, 10),
    description: m.synopsis ?? undefined,
    image: m.images?.jpg?.large_image_url ?? m.images?.jpg?.image_url,
    people: (m.studios ?? []).map((s) => ({ name: s.name, role: 'Studio' })),
    external: {
      source: 'jikan',
      id: String(m.mal_id),
      url: m.url,
      attribution: JIKAN_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    releaseStatus: mapStatus(m.status),
    totalUnits: m.episodes ?? undefined,
    unitLabel: isMovie ? undefined : 'Folgen',
    avgRuntime: Number.isFinite(runtime) ? runtime : undefined,
  }
}

function mapManga(m: JikanMedia): Work {
  const type: MediaType =
    m.type === 'Light Novel' || m.type === 'Novel'
      ? 'lightnovel'
      : m.type === 'Manhwa' || m.type === 'Manhua' || m.type === 'Manga' || m.type === 'One-shot'
        ? 'manga'
        : 'manga'
  return {
    id: uid('w_'),
    type,
    title: m.title_english || m.title,
    altTitles: [m.title].filter(Boolean),
    year: m.published?.from ? Number(m.published.from.slice(0, 4)) : undefined,
    genres: [...(m.genres ?? []), ...(m.themes ?? [])].map((g) => g.name).slice(0, 10),
    description: m.synopsis ?? undefined,
    image: m.images?.jpg?.large_image_url ?? m.images?.jpg?.image_url,
    people: (m.authors ?? []).map((a) => ({ name: a.name, role: 'Autor:in' })),
    external: {
      source: 'jikan',
      id: `manga_${m.mal_id}`,
      url: m.url,
      attribution: JIKAN_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    releaseStatus: mapStatus(m.status),
    totalUnits: m.volumes ?? m.chapters ?? undefined,
    unitLabel: m.volumes ? 'Bände' : 'Kapitel',
  }
}

// Direktabruf mit Zeitlimit; scheitert er (Netz, Ausfall, Limit), läuft
// die Anfrage ersatzweise über die media-proxy Edge Function. Scheitert
// auch das, wird Jikan fünf Minuten lang übersprungen, damit die Suche
// nicht auf eine ausgefallene Quelle wartet.
const RETRY_AFTER = 5 * 60 * 1000
let directBroken = 0
let allBroken = 0

function timeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Zeitüberschreitung')), ms)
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

async function get<T>(path: string): Promise<T> {
  if (Date.now() - allBroken < RETRY_AFTER) {
    throw new Error('MyAnimeList (Jikan) ist gerade nicht erreichbar')
  }
  if (Date.now() - directBroken > RETRY_AFTER) {
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 4000)
      const res = await fetch(`${BASE}${path}`, { signal: ctrl.signal })
      clearTimeout(timer)
      if (res.ok) return res.json()
      if (res.status !== 429 && res.status < 500) {
        throw Object.assign(new Error(`Jikan-Fehler (${res.status})`), { final: true })
      }
    } catch (e) {
      if ((e as { final?: boolean }).final) throw e
      directBroken = Date.now()
    }
  }
  try {
    const { data, error } = await timeout(
      invokeFunction<{ data: T }>('media-proxy', { service: 'jikan', path }),
      7000,
    )
    if (error || !data) throw new Error(error ?? 'Jikan nicht erreichbar')
    return data.data
  } catch {
    allBroken = Date.now()
    throw new Error('MyAnimeList (Jikan) ist gerade nicht erreichbar')
  }
}

// Kurze Eingaben nach Beliebtheit, längere nach Relevanz sortieren
function order(q: string): string {
  return q.trim().length <= 4 ? '&order_by=members&sort=desc' : ''
}

export async function searchJikanAnime(q: string): Promise<Work[]> {
  const data = await get<{ data: JikanMedia[] }>(
    `/anime?q=${encodeURIComponent(q)}&limit=8&sfw=true${order(q)}`,
  )
  return data.data.map(mapAnime)
}

export async function searchJikanManga(q: string): Promise<Work[]> {
  const data = await get<{ data: JikanMedia[] }>(
    `/manga?q=${encodeURIComponent(q)}&limit=8&sfw=true${order(q)}`,
  )
  return data.data.map(mapManga)
}

interface JikanCharacter {
  mal_id: number
  url: string
  images?: { jpg?: { image_url?: string } }
  name: string
  name_kanji?: string | null
  favorites?: number
}

export async function searchJikanCharacters(q: string): Promise<CharacterResult[]> {
  const data = await get<{ data: JikanCharacter[] }>(
    `/characters?q=${encodeURIComponent(q)}&limit=10&order_by=favorites&sort=desc`,
  )
  return data.data.map((c) => ({
    source: 'jikan',
    sourceId: String(c.mal_id),
    name: c.name,
    image: c.images?.jpg?.image_url,
    about: c.name_kanji ?? undefined,
    url: c.url,
  }))
}

interface JikanPerson {
  mal_id: number
  url: string
  images?: { jpg?: { image_url?: string } }
  name: string
}

export async function searchJikanPeople(q: string): Promise<CharacterResult[]> {
  const data = await get<{ data: JikanPerson[] }>(
    `/people?q=${encodeURIComponent(q)}&limit=10&order_by=favorites&sort=desc`,
  )
  return data.data.map((p) => ({
    source: 'jikan',
    sourceId: `person_${p.mal_id}`,
    name: p.name,
    image: p.images?.jpg?.image_url,
    url: p.url,
  }))
}

// Episodenliste eines Anime nachladen (max. 3 Seiten à 100 Folgen)
export async function fetchJikanEpisodes(malId: string): Promise<Episode[]> {
  const episodes: Episode[] = []
  for (let page = 1; page <= 3; page++) {
    const data = await get<{
      data: { mal_id: number; title: string; aired?: string | null }[]
      pagination?: { has_next_page?: boolean }
    }>(`/anime/${malId}/episodes?page=${page}`)
    for (const e of data.data) {
      episodes.push({
        id: `jikan_ep_${malId}_${e.mal_id}`,
        season: 1,
        number: e.mal_id,
        name: e.title,
        airdate: e.aired ? e.aired.slice(0, 10) : undefined,
      })
    }
    if (!data.pagination?.has_next_page) break
    // Jikan-Limit respektieren
    await new Promise((r) => setTimeout(r, 450))
  }
  return episodes
}
