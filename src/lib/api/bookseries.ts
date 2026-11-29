// Buchreihen (z. B. Harry Potter, Percy Jackson): Wikidata kennt Reihe und
// Bandnummer („Teil der Serie“ + „Ordnungszahl“), Open Library liefert Cover
// und die Werk-ID – so passen die Bände zu den Büchern aus der normalen Suche.

import type { Work } from '../types'
import { nowISO, uid } from '../utils'
import { OPENLIBRARY_ATTRIBUTION } from './openlibrary'

export interface BookPart {
  qid: string
  titleDe?: string
  titleEn?: string
  order?: number // Bandnummer (z. B. 3; 0.5 = Vorgeschichte)
  year?: number
  author?: string
  olid?: string // Open-Library-Werk (z. B. OL82586W)
}

export interface BookSeriesHit {
  qid: string
  labelDe?: string
  labelEn?: string
  description?: string
  books: BookPart[] // nach Bandnummer, Bände ohne Nummer am Ende
}

async function getJson<T>(url: string, ms = 15000): Promise<T> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } })
    if (!res.ok) throw new Error(`Fehler ${res.status}`)
    return (await res.json()) as T
  } finally {
    clearTimeout(t)
  }
}

// Keine Bücher: Filme, Serien, Spiele …
const NOT_BOOK = /film|television|video game|episode|season|anime|series of|comic strip|audio/i

export async function searchBookSeries(q: string): Promise<BookSeriesHit[]> {
  const found = await getJson<{ search?: { id: string; label?: string; description?: string }[] }>(
    `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(q)}&language=de&uselang=de&limit=12&format=json&origin=*`,
  )
  const ids = (found.search ?? []).map((s) => s.id).filter((id) => /^Q\d+$/.test(id))
  if (!ids.length) return []
  const desc = new Map((found.search ?? []).map((s) => [s.id, s.description]))
  const label = new Map((found.search ?? []).map((s) => [s.id, s.label]))
  return loadBookSeries(ids, label, desc)
}

// Eine bekannte Reihe direkt laden (z. B. zum Nachwählen auf der Seite der Reihe)
export async function fetchBookSeries(qid: string): Promise<BookSeriesHit | null> {
  if (!/^Q\d+$/.test(qid)) return null
  return (await loadBookSeries([qid], new Map(), new Map()))[0] ?? null
}

async function loadBookSeries(
  ids: string[],
  label: Map<string, string | undefined>,
  desc: Map<string, string | undefined>,
): Promise<BookSeriesHit[]> {
  const sparql = `SELECT ?series ?sDe ?sEn ?book ?de ?en ?ord ?date ?authorLabel ?olid (GROUP_CONCAT(DISTINCT ?typeLabel; separator="/") AS ?types) WHERE {
  VALUES ?series { ${ids.map((i) => `wd:${i}`).join(' ')} }
  ?book p:P179 ?st . ?st ps:P179 ?series .
  OPTIONAL { ?st pq:P1545 ?ord }
  OPTIONAL { ?book wdt:P577 ?date }
  OPTIONAL { ?book wdt:P648 ?olid }
  OPTIONAL { ?book wdt:P50 ?author . ?author rdfs:label ?authorLabel FILTER(LANG(?authorLabel) = "en") }
  OPTIONAL { ?book rdfs:label ?de FILTER(LANG(?de) = "de") }
  OPTIONAL { ?book rdfs:label ?en FILTER(LANG(?en) = "en") }
  OPTIONAL { ?series rdfs:label ?sDe FILTER(LANG(?sDe) = "de") }
  OPTIONAL { ?series rdfs:label ?sEn FILTER(LANG(?sEn) = "en") }
  OPTIONAL { ?book wdt:P31 ?type . ?type rdfs:label ?typeLabel FILTER(LANG(?typeLabel) = "en") }
} GROUP BY ?series ?sDe ?sEn ?book ?de ?en ?ord ?date ?authorLabel ?olid LIMIT 600`
  const data = await getJson<{ results: { bindings: Record<string, { value: string } | undefined>[] } }>(
    `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
  )
  const bySeries = new Map<string, BookSeriesHit>()
  const seen = new Map<string, BookPart>()
  for (const b of data.results.bindings) {
    const sid = b.series?.value.split('/').pop() ?? ''
    const bid = b.book?.value.split('/').pop() ?? ''
    const types = b.types?.value ?? ''
    if (!sid || !bid || (types && NOT_BOOK.test(types) && !/literary|novel|book|written/i.test(types))) continue
    const de = b.de?.value
    const en = b.en?.value
    if (!de && !en) continue // ohne Titel (z. B. unbenannte Comic-Ausgaben)
    let hit = bySeries.get(sid)
    if (!hit) {
      hit = {
        qid: sid,
        labelDe: b.sDe?.value ?? label.get(sid),
        labelEn: b.sEn?.value,
        description: desc.get(sid),
        books: [],
      }
      bySeries.set(sid, hit)
    }
    const key = `${sid}:${bid}`
    const prev = seen.get(key)
    const ord = b.ord?.value ? Number(b.ord.value) : undefined
    const year = b.date?.value ? Number(b.date.value.slice(0, 4)) : undefined
    const olid = b.olid?.value?.match(/^OL\d+W$/) ? b.olid.value : undefined
    if (prev) {
      // Mehrere Zeilen je Buch (Autor, Datum, Typ) → Lücken füllen
      if (prev.order == null && ord != null && Number.isFinite(ord)) prev.order = ord
      if (!prev.year || (year && year < prev.year)) prev.year = year ?? prev.year
      prev.olid ??= olid
      continue
    }
    const part: BookPart = {
      qid: bid,
      titleDe: de,
      titleEn: en,
      order: ord != null && Number.isFinite(ord) ? ord : undefined,
      year,
      author: b.authorLabel?.value,
      olid,
    }
    seen.set(key, part)
    hit.books.push(part)
  }
  // Gleicher Titel doppelt (z. B. Theaterstück und Buchausgabe) → einmal, mit Open-Library-ID
  const norm = (t?: string) => (t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  for (const s of bySeries.values()) {
    const keep = new Map<string, BookPart>()
    for (const b of s.books) {
      const k = norm(b.titleEn ?? b.titleDe)
      const prev = keep.get(k)
      if (!prev) keep.set(k, b)
      else {
        prev.olid ??= b.olid
        prev.order ??= b.order
        prev.year ??= b.year
      }
    }
    s.books = [...keep.values()]
  }
  return [...bySeries.values()]
    .filter((s) => s.books.length >= 2)
    .map((s) => ({
      ...s,
      books: [...s.books].sort(
        (a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.year ?? 9999) - (b.year ?? 9999),
      ),
    }))
    // Reihen mit nummerierten Bänden zuerst, dann nach Größe
    .sort((a, b) => b.books.filter((x) => x.order != null).length - a.books.filter((x) => x.order != null).length)
}

// Cover & Open-Library-Werk je Band (über die Werk-ID aus Wikidata, sonst Titel + Autor)
const coverCache = new Map<string, { key?: string; image?: string; pages?: number; year?: number }>()

export async function resolveBook(part: BookPart): Promise<{ key?: string; image?: string; pages?: number; year?: number }> {
  const hit = coverCache.get(part.qid)
  if (hit) return hit
  let out: { key?: string; image?: string; pages?: number; year?: number } = {}
  try {
    if (part.olid) {
      const w = await getJson<{ covers?: number[] }>(`https://openlibrary.org/works/${part.olid}.json`, 9000)
      const cover = w.covers?.find((c) => c > 0)
      out = { key: `/works/${part.olid}`, image: cover ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : undefined }
    }
    // Kein Cover über die Werk-ID – oder Jahr fehlt: über Titel + Autor nachschlagen
    if (!out.image || !part.year) {
      const params = new URLSearchParams({
        title: part.titleEn ?? part.titleDe ?? '',
        limit: '1',
        fields: 'key,cover_i,number_of_pages_median,first_publish_year',
      })
      if (part.author) params.set('author', part.author)
      const s = await getJson<{ docs?: { key: string; cover_i?: number; number_of_pages_median?: number; first_publish_year?: number }[] }>(
        `https://openlibrary.org/search.json?${params}`,
        9000,
      )
      const d = s.docs?.[0]
      if (d) {
        out = {
          key: out.key ?? d.key,
          image: out.image ?? (d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : undefined),
          pages: d.number_of_pages_median,
          year: d.first_publish_year,
        }
      }
    }
  } catch {
    /* ohne Cover weiter */
  }
  coverCache.set(part.qid, out)
  return out
}

// Band → Werk (wie ein Buch aus der normalen Suche: Open-Library-ID)
export function bookPartToWork(part: BookPart, info: { key?: string; image?: string; pages?: number; year?: number }, lang: 'de' | 'en'): Work {
  const title = (lang === 'en' ? part.titleEn ?? part.titleDe : part.titleDe ?? part.titleEn) ?? 'Unbekannt'
  return {
    id: uid('w_'),
    type: 'buch',
    title,
    titleDe: part.titleDe,
    titleEn: part.titleEn,
    altTitles: [part.titleDe, part.titleEn].filter((t): t is string => !!t && t !== title),
    year: part.year ?? info.year,
    genres: [],
    image: info.image,
    people: part.author ? [{ name: part.author, role: 'Autor:in' }] : undefined,
    external: info.key
      ? { source: 'openlibrary', id: info.key, url: `https://openlibrary.org${info.key}`, attribution: OPENLIBRARY_ATTRIBUTION, lastChecked: nowISO() }
      : { source: 'wikidata', id: part.qid, url: `https://www.wikidata.org/wiki/${part.qid}`, lastChecked: nowISO() },
    totalUnits: info.pages,
    unitLabel: 'Seiten',
  }
}
