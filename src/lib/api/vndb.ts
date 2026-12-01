// VNDB-Adapter (Kana-API): Visual Novels und Charaktere mit Bildern.
// Kostenlos für nichtkommerzielle Nutzung; ~200 Anfragen je 5 Minuten.

import type { CharacterResult, ReleaseStatus, Work } from '../types'
import { genreKeysOf, genreById, vndbGenreFilters, type Genre } from '../genres'
import { nowISO, uid } from '../utils'
import { hasRange, type YearRange } from '../years'

const BASE = 'https://api.vndb.org/kana'
export const VNDB_ATTRIBUTION = 'Visual-Novel-Daten von VNDB.org'

interface VNDBVn {
  id: string
  title: string
  alttitle?: string | null
  released?: string | null
  description?: string | null
  image?: { url?: string; sexual?: number } | null
  devstatus?: number
  tags?: { name: string; rating: number; spoiler: number; category: string }[]
}

function mapDevStatus(s?: number): ReleaseStatus {
  if (s === 0) return 'erschienen'
  if (s === 1) return 'produktion'
  if (s === 2) return 'eingestellt'
  return 'unbekannt'
}

// Genres aus den Schlagworten (deutlich vergeben, ohne Spoiler)
function tagGenres(v: VNDBVn): string[] {
  const names = (v.tags ?? []).filter((t) => t.category === 'cont' && t.rating >= 2 && !t.spoiler).map((t) => t.name)
  return [...genreKeysOf(names)].map((k) => genreById(k)!).filter((g) => g.vndb).map((g) => g.label)
}

export async function searchVndb(q: string, genres?: Genre[]): Promise<Work[]> {
  const cond = vndbGenreFilters(genres)
  const res = await fetch(`${BASE}/vn`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filters: cond.length ? ['and', ['search', '=', q], ...cond] : ['search', '=', q],
      fields: 'title, alttitle, released, description, image.url, image.sexual, devstatus, tags.name, tags.rating, tags.spoiler, tags.category',
      results: cond.length ? 20 : 8,
    }),
  })
  if (!res.ok) throw new Error(`VNDB-Fehler (${res.status})`)
  const data: { results?: VNDBVn[] } = await res.json()
  return (data.results ?? []).map((v) => withGenres(mapVn(v), genres))
}

// Nach Genre gefiltert → das Genre steht auf jeden Fall dabei
const withGenres = (w: Work, genres?: Genre[]): Work =>
  genres?.length ? { ...w, genres: [...new Set([...genres.map((g) => g.label), ...w.genres])] } : w

// Meistbewertete Visual Novels
export async function popularVndb(limit = 18): Promise<Work[]> {
  const res = await fetch(`${BASE}/vn`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sort: 'votecount',
      reverse: true,
      fields: 'title, alttitle, released, description, image.url, image.sexual, devstatus',
      results: limit,
    }),
  })
  if (!res.ok) throw new Error(`VNDB-Fehler (${res.status})`)
  const data: { results?: VNDBVn[] } = await res.json()
  return (data.results ?? []).map(mapVn)
}

function mapVn(v: VNDBVn): Work {
  return {
    id: uid('w_'),
    type: 'visualnovel' as const,
    title: v.title,
    altTitles: v.alttitle ? [v.alttitle] : undefined,
    year: v.released ? Number(v.released.slice(0, 4)) : undefined,
    genres: tagGenres(v),
    description: v.description?.replace(/\[[^\]]*\]/g, '').trim() || undefined,
    image: v.image && (v.image.sexual ?? 0) <= 0.5 ? v.image.url : undefined,
    external: {
      source: 'vndb' as const,
      id: v.id,
      url: `https://vndb.org/${v.id}`,
      attribution: VNDB_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    releaseStatus: mapDevStatus(v.devstatus),
    unitLabel: 'Routen',
  }
}

interface VNDBChar {
  id: string
  name: string
  original?: string | null
  image?: { url?: string; sexual?: number } | null
  vns?: { title?: string }[]
}

export async function searchVndbCharacters(q: string): Promise<CharacterResult[]> {
  const res = await fetch(`${BASE}/character`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filters: ['search', '=', q],
      fields: 'name, original, image.url, image.sexual, vns.title',
      results: 10,
    }),
  })
  if (!res.ok) throw new Error(`VNDB-Fehler (${res.status})`)
  const data: { results?: VNDBChar[] } = await res.json()
  return (data.results ?? []).map((c) => ({
    source: 'vndb',
    sourceId: c.id,
    name: c.name,
    image: c.image && (c.image.sexual ?? 0) <= 0.5 ? c.image.url : undefined,
    about: c.vns?.[0]?.title,
    url: `https://vndb.org/${c.id}`,
  }))
}

// Stöbern: Visual Novels seitenweise (50 je Seite)
export async function browseVndb(
  page: number,
  sort: 'beliebt' | 'best',
  range?: YearRange,
  genres?: Genre[],
): Promise<{ works: Work[]; hasMore: boolean }> {
  // Bestbewertet nur mit genug Stimmen (mit Jahres- oder Genrefilter weniger)
  const conds: unknown[] = vndbGenreFilters(genres)
  if (sort === 'best') conds.push(['votecount', '>=', hasRange(range) || genres?.length ? 100 : 500])
  if (range?.from) conds.push(['released', '>=', `${range.from}-01-01`])
  if (range?.to) conds.push(['released', '<=', `${range.to}-12-31`])
  const filters = conds.length === 0 ? undefined : conds.length === 1 ? conds[0] : ['and', ...conds]
  const res = await fetch(`${BASE}/vn`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sort: sort === 'best' ? 'rating' : 'votecount',
      reverse: true,
      fields: 'title, alttitle, released, description, image.url, image.sexual, devstatus',
      results: 50,
      page,
      ...(filters ? { filters } : {}),
    }),
  })
  if (!res.ok) throw new Error(`VNDB-Fehler (${res.status})`)
  const data: { results?: VNDBVn[]; more?: boolean } = await res.json()
  return { works: (data.results ?? []).map((v) => withGenres(mapVn(v), genres)), hasMore: !!data.more }
}

// Figuren einer Visual Novel (Sammlungen)
export async function vndbCast(vnId: string, title: string): Promise<CharacterResult[]> {
  const res = await fetch(`${BASE}/character`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filters: ['vn', '=', ['id', '=', vnId]], fields: 'name, image.url, image.sexual, vns.id, vns.role', results: 100 }),
  })
  if (!res.ok) throw new Error(`VNDB-Fehler (${res.status})`)
  const data: { results?: (VNDBChar & { vns?: { id: string; role: string }[] })[] } = await res.json()
  const RANK = ['main', 'primary', 'side', 'appears']
  const role = (c: { vns?: { id: string; role: string }[] }) => RANK.indexOf(c.vns?.find((v) => v.id === vnId)?.role ?? 'appears')
  return (data.results ?? [])
    .sort((a, b) => role(a) - role(b))
    .map((c) => ({ source: 'vndb' as const, sourceId: c.id, name: c.name, image: c.image && (c.image.sexual ?? 0) <= 0.5 ? c.image.url : undefined, about: title, url: `https://vndb.org/${c.id}` }))
}
