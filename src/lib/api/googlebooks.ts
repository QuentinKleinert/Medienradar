// Google-Books-Adapter (Konzept S. 10): Suche nach Büchern und Ausgaben.
// Zuerst der öffentliche Endpunkt ohne Schlüssel; ist dessen geteiltes
// Tageskontingent erschöpft, läuft die Anfrage über den Server-Proxy
// (falls dort ein eigener Schlüssel hinterlegt ist). Open Library springt
// in der Suche ohnehin als zweite Buchquelle ein.

import { invokeFunction } from '../supabase'
import type { Work } from '../types'
import { nowISO, uid } from '../utils'

const BASE = 'https://www.googleapis.com/books/v1/volumes'
export const GBOOKS_ATTRIBUTION = 'Buchdaten über die Google Books API'

interface GBVolume {
  id: string
  volumeInfo: {
    title: string
    subtitle?: string
    authors?: string[]
    publishedDate?: string
    description?: string
    pageCount?: number
    categories?: string[]
    imageLinks?: { thumbnail?: string; smallThumbnail?: string }
    infoLink?: string
    language?: string
  }
}

function mapVolume(v: GBVolume): Work {
  const info = v.volumeInfo
  return {
    id: uid('w_'),
    type: 'buch',
    title: info.title + (info.subtitle ? `: ${info.subtitle}` : ''),
    year: info.publishedDate ? Number(info.publishedDate.slice(0, 4)) : undefined,
    genres: info.categories?.slice(0, 3) ?? [],
    description: info.description,
    image: info.imageLinks?.thumbnail?.replace('http://', 'https://'),
    people: (info.authors ?? []).map((a) => ({ name: a, role: 'Autor:in' })),
    external: {
      source: 'googlebooks',
      id: v.id,
      url: info.infoLink,
      attribution: GBOOKS_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    totalUnits: info.pageCount,
    unitLabel: 'Seiten',
  }
}

let publicQuotaExhausted = 0 // Zeitstempel: geteiltes Kontingent leer
let proxyUnavailable = false // auf dem Server ist kein eigener Schlüssel hinterlegt

export async function searchBooks(query: string): Promise<Work[]> {
  const skipPublic = Date.now() - publicQuotaExhausted < 60 * 60 * 1000
  if (!skipPublic) {
    const res = await fetch(
      `${BASE}?q=${encodeURIComponent(query)}&maxResults=10&printType=books`,
    )
    if (res.ok) {
      const data: { items?: GBVolume[] } = await res.json()
      return (data.items ?? []).map(mapVolume)
    }
    if (res.status !== 429) throw new Error(`Google-Books-Suche fehlgeschlagen (${res.status})`)
    publicQuotaExhausted = Date.now()
  }
  if (proxyUnavailable) {
    throw Object.assign(
      new Error('Google Books: geteiltes Tageskontingent erschöpft (Open Library übernimmt)'),
      { missingSecret: true },
    )
  }
  // Ausweichroute über den Server (eigener Schlüssel, falls hinterlegt)
  const { data, error, missingSecret } = await invokeFunction<{ data: GBVolume[] }>(
    'media-proxy',
    { service: 'googlebooks', query },
  )
  if (error) {
    if (missingSecret) proxyUnavailable = true
    throw Object.assign(
      new Error(
        missingSecret
          ? 'Google Books: geteiltes Tageskontingent erschöpft (Open Library übernimmt)'
          : error,
      ),
      { missingSecret },
    )
  }
  return (data?.data ?? []).map(mapVolume)
}
