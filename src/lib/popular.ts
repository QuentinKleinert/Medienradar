// „Gerade beliebt“ je Kategorie für die Suchseite.
// Woher die Listen kommen:
//   Anime, Manga   → Beliebtheits-Index von AniList
//   Serien         → Sendeplan der letzten Tage bei TVmaze (was gerade läuft)
//   Filme          → Wochen-Trends von TMDB (über den Server)
//   Spiele         → IGDB: gerade gespielt + Steam-Spielerzahlen + Vorfreude
//   Visual Novels  → meistbewertete Titel bei VNDB
//   Bücher         → meistgelesene Romane bei Open Library
// Fällt eine Trend-Quelle aus, springt bei Filmen und Spielen eine feste
// Auswahl bekannter Titel ein.

import { getPopularIndex } from './api/anilist'
import { popularOpenLibrary } from './api/openlibrary'
import { popularIgdb, searchIgdb } from './api/proxied'
import { discoverTmdb, searchTmdb, trendingTmdb } from './api/tmdb'
import { trendingShows } from './api/tvmaze'
import { popularVndb } from './api/vndb'
import type { SearchCategory } from './search'
import type { Work } from './types'
import { normTitle } from './utils'

export type PopularCategory = Exclude<SearchCategory, 'alle' | 'comics' | 'andere'>

export const POPULAR_LABEL: Record<PopularCategory, string> = {
  anime: 'Beliebte Anime',
  serien: 'Serien, die gerade laufen',
  filme: 'Filme im Trend',
  spiele: 'Spiele im Trend',
  manga: 'Beliebte Manga & Light Novels',
  vn: 'Meistbewertete Visual Novels',
  buecher: 'Meistgelesene Romane',
}

const FILMS = [
  'Dune: Part Two', 'Oppenheimer', 'Spider-Man: Across the Spider-Verse', 'Interstellar',
  'The Dark Knight', 'Inception', 'Everything Everywhere All at Once', 'Parasite',
  'The Lord of the Rings: The Fellowship of the Ring', 'Mad Max: Fury Road',
  'Blade Runner 2049', 'Spirited Away',
]

const GAMES = [
  'The Legend of Zelda: Tears of the Kingdom', 'Elden Ring', "Baldur's Gate 3",
  'The Witcher 3: Wild Hunt', 'Red Dead Redemption 2', 'Hollow Knight', 'Persona 5 Royal',
  'Minecraft', 'Hades', 'Cyberpunk 2077', 'Stardew Valley', 'God of War Ragnarök',
]

// Feste Titelliste in einer Quelle nachschlagen (nacheinander, um Limits zu schonen)
async function resolveTitles(
  titles: string[],
  search: (q: string) => Promise<Work[]>,
  type: Work['type'],
): Promise<Work[]> {
  const out: Work[] = []
  for (const title of titles) {
    try {
      const hits = (await search(title)).filter((w) => w.type === type && w.image)
      const want = normTitle(title)
      const hit = hits.find((w) => normTitle(w.title) === want) ?? hits[0]
      if (hit && !out.some((w) => w.external.id === hit.external.id)) out.push(hit)
    } catch (e) {
      // Quelle nicht eingerichtet → ganze Liste abbrechen statt zwölfmal zu scheitern
      if ((e as { missingSecret?: boolean }).missingSecret) throw e
    }
    await new Promise((r) => setTimeout(r, 260))
  }
  return out
}

// So viele Titel je Reihe, dass sie auch auf großen Monitoren (bis 4K)
// bis zum Rand reicht – die Reihe zeigt nur, was in eine Zeile passt
export const POPULAR_ROW = 34

// Doppelte (gleiche Quelle + ID) entfernen
function uniq(list: Work[]): Work[] {
  const seen = new Set<string>()
  return list.filter((w) => {
    const k = `${w.external.source}:${w.external.id}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

const LOADERS: Record<PopularCategory, { ttlHours: number; load: () => Promise<Work[]> }> = {
  anime: {
    ttlHours: 0, // der Index hat seinen eigenen Zwischenspeicher
    load: async () => (await getPopularIndex()).filter((w) => w.type === 'anime').slice(0, POPULAR_ROW),
  },
  manga: {
    ttlHours: 0,
    load: async () =>
      (await getPopularIndex())
        .filter((w) => w.type === 'manga' || w.type === 'lightnovel')
        .slice(0, POPULAR_ROW),
  },
  serien: { ttlHours: 6, load: () => trendingShows(POPULAR_ROW) },
  vn: { ttlHours: 72, load: () => popularVndb(POPULAR_ROW) },
  buecher: { ttlHours: 72, load: () => popularOpenLibrary(POPULAR_ROW) },
  filme: {
    ttlHours: 12,
    load: async () => {
      try {
        // Wochen-Trends (TMDB liefert 20) – aufgefüllt mit gerade beliebten Filmen
        const works = await trendingTmdb('movie', POPULAR_ROW)
        if (works.length >= 6) {
          const more = await discoverTmdb('movie', 1, 'beliebt').catch(() => ({ works: [] as Work[] }))
          return uniq([...works, ...more.works.filter((w) => w.image)]).slice(0, POPULAR_ROW)
        }
      } catch (e) {
        if ((e as { missingSecret?: boolean }).missingSecret) throw e
      }
      return resolveTitles(FILMS, searchTmdb, 'film')
    },
  },
  spiele: {
    ttlHours: 12,
    load: async () => {
      try {
        const works = await popularIgdb(POPULAR_ROW)
        if (works.length >= 6) return works
      } catch (e) {
        if ((e as { missingSecret?: boolean }).missingSecret) throw e
      }
      return resolveTitles(GAMES, searchIgdb, 'spiel')
    },
  },
}

// v4: längere Listen (34 statt 18) – alte, kurze Zwischenspeicher verwerfen
const CACHE_KEY = 'medienradar-popular-cats-v4'

type Cache = Partial<Record<PopularCategory, { at: number; works: Work[] }>>

function readCache(): Cache {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Cache
  } catch {
    return {}
  }
}

const inFlight = new Map<PopularCategory, Promise<Work[]>>()

export function getPopular(cat: PopularCategory): Promise<Work[]> {
  const { ttlHours, load } = LOADERS[cat]
  if (ttlHours > 0) {
    const hit = readCache()[cat]
    if (hit && hit.works.length && Date.now() - hit.at < ttlHours * 3600_000) {
      return Promise.resolve(hit.works)
    }
  }
  const running = inFlight.get(cat)
  if (running) return running
  const p = load()
    .then((works) => {
      if (ttlHours > 0 && works.length) {
        try {
          // Beschreibungen kürzen, damit der Zwischenspeicher klein bleibt
          const slim = works.map((w) => ({ ...w, description: w.description?.slice(0, 400) }))
          localStorage.setItem(CACHE_KEY, JSON.stringify({ ...readCache(), [cat]: { at: Date.now(), works: slim } }))
        } catch {
          /* Speicher voll → nur für diese Sitzung */
        }
      }
      return works
    })
    .finally(() => inFlight.delete(cat))
  inFlight.set(cat, p)
  return p
}

// Welche Abschnitte die Suchseite ohne Eingabe zeigt
// (einzelne Kategorien zeigen stattdessen die lange Stöber-Liste)
export function popularSections(category: SearchCategory): PopularCategory[] {
  if (category === 'alle') return ['anime', 'serien', 'filme', 'spiele', 'manga', 'buecher']
  return []
}
