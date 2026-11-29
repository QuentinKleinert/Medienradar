// Open-Library-Adapter: ergänzende Buchsuche (Werke & Ausgaben).
// Für gezielte, nutzerveranlasste Abfragen geeignet – kein Massenabruf.

import type { Work } from '../types'
import { bookGenres, olGenreQuery, type Genre } from '../genres'
import { nowISO, uid } from '../utils'
import { hasRange, type YearRange } from '../years'

export const OPENLIBRARY_ATTRIBUTION = 'Buchdaten von Open Library (openlibrary.org)'

interface OLDoc {
  key: string
  title: string
  first_publish_year?: number
  author_name?: string[]
  cover_i?: number
  subject?: string[]
}

export async function searchOpenLibrary(q: string, genres?: Genre[]): Promise<Work[]> {
  const res = await fetch(
    `https://openlibrary.org/search.json?q=${encodeURIComponent(q + olGenreQuery(genres))}&limit=${genres?.length ? 20 : 8}&fields=key,title,first_publish_year,author_name,cover_i,subject`,
  )
  if (!res.ok) throw new Error(`Open-Library-Fehler (${res.status})`)
  const data: { docs?: OLDoc[] } = await res.json()
  return (data.docs ?? []).map(mapDoc)
}

// Meistgelesene Romane (Fantasy/Fiction) nach den Leselisten der Open Library.
// Der allgemeine „Trending“-Feed besteht überwiegend aus Ratgebern.
export async function popularOpenLibrary(limit = 18): Promise<Work[]> {
  const params = new URLSearchParams({
    q: 'subject:fantasy',
    sort: 'readinglog',
    limit: String(limit),
    fields: 'key,title,first_publish_year,author_name,cover_i,subject',
  })
  const res = await fetch(`https://openlibrary.org/search.json?${params}`)
  if (!res.ok) throw new Error(`Open-Library-Fehler (${res.status})`)
  const data: { docs?: OLDoc[] } = await res.json()
  return (data.docs ?? []).filter((d) => d.cover_i).map(mapDoc)
}

function mapDoc(d: OLDoc): Work {
  return {
    id: uid('w_'),
    type: 'buch' as const,
    title: d.title,
    year: d.first_publish_year,
    genres: bookGenres(d.subject ?? []),
    image: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : undefined,
    people: (d.author_name ?? []).slice(0, 3).map((a) => ({ name: a, role: 'Autor:in' })),
    external: {
      source: 'openlibrary' as const,
      id: d.key,
      url: `https://openlibrary.org${d.key}`,
      attribution: OPENLIBRARY_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    unitLabel: 'Seiten',
  }
}

// Stöbern: Romane seitenweise (50 je Seite) – meistgelesen oder bestbewertet
export async function browseOpenLibrary(
  page: number,
  sort: 'beliebt' | 'best',
  range?: YearRange,
  genres?: Genre[],
): Promise<{ works: Work[]; hasMore: boolean }> {
  const years = hasRange(range) ? ` first_publish_year:[${range.from ?? '*'} TO ${range.to ?? '*'}]` : ''
  const params = new URLSearchParams({
    q: `subject:fiction${olGenreQuery(genres)}${years}`,
    sort: sort === 'best' ? 'rating' : 'readinglog',
    limit: '50',
    page: String(page),
    fields: 'key,title,first_publish_year,author_name,cover_i,subject',
  })
  const res = await fetch(`https://openlibrary.org/search.json?${params}`)
  if (!res.ok) throw new Error(`Open-Library-Fehler (${res.status})`)
  const data: { docs?: OLDoc[]; numFound?: number } = await res.json()
  const docs = data.docs ?? []
  return { works: docs.filter((d) => d.cover_i).map(mapDoc), hasMore: docs.length === 50 && page * 50 < (data.numFound ?? 0) }
}
