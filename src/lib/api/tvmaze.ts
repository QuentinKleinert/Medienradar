// TVmaze-Adapter (Konzept S. 9: empfohlener erster Datenversuch).
// Kostenlose öffentliche API, Daten unter CC BY-SA – Attribution wird in
// der App angezeigt. Jeder Anbieter bekommt ein eigenes kleines Modul,
// das seine Daten in unser Format übersetzt (Konzept S. 10).

import type { Episode, ReleaseStatus, Work } from '../types'
import { fameTier, nowISO, stripHtml, uid } from '../utils'

const BASE = 'https://api.tvmaze.com'
export const TVMAZE_ATTRIBUTION =
  'Seriendaten von TVmaze.com (CC BY-SA)'

export interface TvmazeShow {
  weight?: number
  id: number
  name: string
  type?: string
  language?: string
  genres?: string[]
  status?: string
  premiered?: string
  averageRuntime?: number
  image?: { medium?: string; original?: string }
  summary?: string
  url?: string
  network?: { name?: string } | null
  webChannel?: { name?: string } | null
}

interface TvmazeEpisode {
  id: number
  season: number
  number: number | null
  name: string
  airdate?: string
  runtime?: number
  type?: string
}

function mapStatus(s?: string): ReleaseStatus {
  switch (s) {
    case 'Running':
      return 'laufend'
    case 'Ended':
      return 'erschienen'
    case 'To Be Determined':
      return 'pausiert'
    case 'In Development':
      return 'produktion'
    default:
      return 'unbekannt'
  }
}

export function mapShow(show: TvmazeShow): Work {
  const isAnime =
    show.type === 'Animation' &&
    (show.language === 'Japanese' || show.genres?.includes('Anime'))
  return {
    id: uid('w_'),
    type: isAnime ? 'anime' : 'serie',
    title: show.name,
    year: show.premiered ? Number(show.premiered.slice(0, 4)) : undefined,
    genres: show.genres?.length ? show.genres : [],
    description: stripHtml(show.summary),
    image: show.image?.medium ?? show.image?.original,
    people: [
      ...(show.network?.name ? [{ name: show.network.name, role: 'Sender' }] : []),
      ...(show.webChannel?.name ? [{ name: show.webChannel.name, role: 'Plattform' }] : []),
    ],
    external: {
      source: 'tvmaze',
      id: String(show.id),
      url: show.url,
      attribution: TVMAZE_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    releaseStatus: mapStatus(show.status),
    avgRuntime: show.averageRuntime ?? undefined,
    // TVmaze-„weight“ (0–100): wie gefragt die Serie ist
    fame: fameTier(show.weight, [60, 85, 95]),
  }
}

function mapEpisodes(eps: TvmazeEpisode[]): Episode[] {
  return eps
    .filter((e) => e.type !== 'insignificant_special')
    .map((e) => ({
      id: `tvmaze_ep_${e.id}`,
      season: e.season,
      number: e.number,
      name: e.name,
      airdate: e.airdate || undefined,
      runtime: e.runtime ?? undefined,
    }))
}

export async function searchShows(query: string): Promise<Work[]> {
  const res = await fetch(`${BASE}/search/shows?q=${encodeURIComponent(query)}`)
  if (!res.ok) throw new Error(`TVmaze-Suche fehlgeschlagen (${res.status})`)
  const data: { show: TvmazeShow }[] = await res.json()
  return data.map((d) => mapShow(d.show))
}

// Serie mit allen Folgen – inklusive bedeutender Specials (bei Anime oft die
// OVAs); unbedeutende Specials wie Rückblicke werden beim Abbilden aussortiert.
export async function fetchShowWithEpisodes(
  tvmazeId: string,
): Promise<{ work: Work; episodes: Episode[] }> {
  const [showRes, epRes] = await Promise.all([
    fetch(`${BASE}/shows/${tvmazeId}`),
    fetch(`${BASE}/shows/${tvmazeId}/episodes?specials=1`),
  ])
  if (!showRes.ok) throw new Error(`TVmaze-Abruf fehlgeschlagen (${showRes.status})`)
  if (!epRes.ok) throw new Error(`TVmaze-Folgen fehlgeschlagen (${epRes.status})`)
  const work = mapShow((await showRes.json()) as TvmazeShow)
  const episodes = mapEpisodes((await epRes.json()) as TvmazeEpisode[])
  return { work, episodes }
}

// Was läuft gerade? Aus dem Sendeplan der letzten Tage die gefragtesten
// Serien (TVmaze-„weight“) – ohne Nachrichten, Talk- und Realityformate.
export async function trendingShows(limit = 18): Promise<Work[]> {
  const day = (offset: number) =>
    new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10)
  const urls = [
    `${BASE}/schedule/web?date=${day(0)}`,
    `${BASE}/schedule/web?date=${day(1)}`,
    `${BASE}/schedule?country=US&date=${day(0)}`,
    `${BASE}/schedule?country=US&date=${day(1)}`,
  ]
  const lists = await Promise.allSettled(
    urls.map((u) => fetch(u).then((r) => (r.ok ? r.json() : []))),
  )
  const shows = new Map<number, TvmazeShow>()
  for (const l of lists) {
    if (l.status !== 'fulfilled' || !Array.isArray(l.value)) continue
    for (const ep of l.value as { show?: TvmazeShow; _embedded?: { show?: TvmazeShow } }[]) {
      const show = ep.show ?? ep._embedded?.show
      if (!show?.id || !show.image) continue
      if (show.type !== 'Scripted' && show.type !== 'Animation') continue
      shows.set(show.id, show)
    }
  }
  return [...shows.values()]
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))
    .slice(0, limit)
    .map(mapShow)
}

// Serie über die IMDb- oder TVDB-Nummer (Import)
export async function lookupShow(ids: { imdb?: string; tvdb?: string }): Promise<Work | null> {
  const q = ids.imdb ? `imdb=${ids.imdb}` : ids.tvdb ? `thetvdb=${ids.tvdb}` : ''
  if (!q) return null
  const res = await fetch(`${BASE}/lookup/shows?${q}`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`TVmaze-Fehler (${res.status})`)
  return mapShow((await res.json()) as TvmazeShow)
}
