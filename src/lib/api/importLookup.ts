// Sammelabfragen für den Import (Server-Funktion `import-lookup`): viele Titel
// oder Nummern je Anfrage statt einer nach der anderen.

import { invokeFunction } from '../supabase'
import type { Work } from '../types'
import { mapGame, type IgdbGame } from './proxied'
import { mapResults, type TmdbResult } from './tmdb'

async function ask<T>(body: Record<string, unknown>): Promise<T> {
  for (let i = 0; ; i++) {
    const { data, error } = await invokeFunction<{ data: T }>('import-lookup', body)
    if (data) return data.data
    if (i >= 2) throw new Error(error ?? 'Server nicht erreichbar')
    await new Promise((r) => setTimeout(r, 2500 * (i + 1)))
  }
}

const one = (r: TmdbResult | null) => (r ? (mapResults([r], 1)[0] ?? null) : null)

// je bis zu 20
export async function byImdb(ids: string[]): Promise<Record<string, Work | null>> {
  const d = await ask<Record<string, TmdbResult | null>>({ service: 'imdb', ids })
  return Object.fromEntries(ids.map((i) => [i, one(d[i] ?? null)]))
}

export async function byTmdb(keys: string[]): Promise<Record<string, Work | null>> {
  const d = await ask<Record<string, TmdbResult | null>>({ service: 'tmdb', keys })
  return Object.fromEntries(keys.map((k) => [k, one(d[k] ?? null)]))
}

export async function byTitle(items: { q: string; year?: number; kind?: 'movie' | 'tv' }[], lang: 'de' | 'en' = 'de'): Promise<Work[][]> {
  const d = await ask<TmdbResult[][]>({ service: 'titel', items, lang })
  return items.map((_, i) => mapResults(d[i] ?? [], 12))
}

// Spiele, die (fast) genau so heißen – bis 10 Namen
export async function gamesByName(names: string[]): Promise<Work[]> {
  return (await ask<IgdbGame[]>({ service: 'spiele', names })).map(mapGame)
}
