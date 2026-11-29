// MangaUpdates-Adapter: Manga-Suche. Die API erlaubt keine direkten
// Browser-Anfragen (CORS), deshalb läuft der Abruf über die
// media-proxy Edge Function. Quellenangabe beachten.

import { invokeFunction } from '../supabase'
import type { MediaType, Work } from '../types'
import { nowISO, stripHtml, uid } from '../utils'

export const MANGAUPDATES_ATTRIBUTION = 'Daten von MangaUpdates.com'

interface MUResult {
  record: {
    series_id: number
    title: string
    url?: string
    description?: string
    image?: { url?: { original?: string; thumb?: string } }
    type?: string
    year?: string
    genres?: { genre: string }[]
  }
}

export async function searchMangaUpdates(q: string): Promise<Work[]> {
  const { data, error } = await invokeFunction<{ data: { results?: MUResult[] } }>(
    'media-proxy',
    { service: 'mangaupdates', query: q },
  )
  if (error) throw new Error(error)
  return (data?.data?.results ?? []).slice(0, 10).map(({ record: r }) => {
    const type: MediaType =
      r.type === 'Novel'
        ? 'lightnovel'
        : /manhwa|manhua|manga|doujinshi/i.test(r.type ?? '')
          ? 'manga'
          : 'webnovel'
    return {
      id: uid('w_'),
      type,
      title: stripHtml(r.title),
      year: r.year ? Number(r.year.slice(0, 4)) : undefined,
      genres: (r.genres ?? []).map((g) => g.genre).slice(0, 10),
      description: r.description ? stripHtml(r.description) : undefined,
      image: r.image?.url?.original ?? r.image?.url?.thumb,
      external: {
        source: 'mangaupdates',
        id: String(r.series_id),
        url: r.url,
        attribution: MANGAUPDATES_ATTRIBUTION,
        lastChecked: nowISO(),
      },
      unitLabel: 'Kapitel',
    } satisfies Work
  })
}
