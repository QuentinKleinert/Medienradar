// Import: zu jedem erkannten Eintrag das passende Werk finden – möglichst viele
// auf einmal (Nummern der Anbieter, Sammelabfragen), damit auch tausend Titel
// in wenigen Minuten durch sind. Anime-Staffeln werden zu einer Serie gebündelt.

import { fetchAniListBatch, searchAniListMany, searchPopularPrefix, type AniNode } from './api/anilist'
import { byImdb, byTitle, byTmdb, gamesByName } from './api/importLookup'
import { booksByIsbn, searchBookBy } from './api/openlibrary'
import { searchIgdb } from './api/proxied'
import { lookupShow, searchShows } from './api/tvmaze'
import { searchVndb } from './api/vndb'
import { findInLibrary } from './assistant'
import type { ImportItem } from './importParse'
import { inLine, judge, titleKey } from './lookup'
import { groupSeries, hasSeasonMarker } from './series'
import { useStore } from './store'
import type { Episode, MediaType, Work } from './types'
import { normTitle } from './utils'

export interface AnimeSeason {
  node: AniNode
  item?: ImportItem // der eigene Eintrag zu dieser Staffel (fehlt = nicht in der Liste)
}

export interface Found {
  key: string
  item: ImportItem
  work?: Work
  workId?: string // schon in der Bibliothek
  sure: boolean
  why?: string
  options?: Work[]
  seasons?: AnimeSeason[] // Anime mit (mehreren) Staffeln
  missing?: boolean
  offline?: boolean
  skip?: string
  ai?: boolean // von der KI zugeordnet – zum Gegenprüfen eigens gezeigt
}

export interface Progress {
  done: number
  total: number
  note?: string
}

interface Job {
  items: ImportItem[]
  set: (item: ImportItem, f: Partial<Found>) => void
  tick: (n?: number) => void
  note: (t?: string) => void
  stop: () => boolean
}

const chunk = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
// Mehrere Sammelabfragen gleichzeitig
async function pool<T>(parts: T[], n: number, run: (part: T) => Promise<void>) {
  let at = 0
  await Promise.all(Array.from({ length: Math.min(n, parts.length) }, async () => {
    while (at < parts.length) await run(parts[at++]!)
  }))
}

function take(item: ImportItem, list: Work[], job: Job, partial = false): boolean {
  const j = judge(list, item.title, item.year, partial) ?? null
  // Nur unter dem Originaltitel oder der kurzen Fassung bekannt?
  const k = item.alt && !(j?.r.sure) ? judge(list, item.alt, item.year, partial) : null
  const best = k?.r.sure || (k && !j) ? k : j
  if (!best) return false
  job.set(item, { work: best.r.work, sure: best.r.sure, why: best.r.sure ? undefined : best.r.why, options: best.r.options.length > 1 ? best.r.options : undefined })
  return best.r.sure
}

// ─── Filme ────────────────────────────────────────────────────────────────

async function films(job: Job) {
  let rest: ImportItem[] = []
  const imdb = job.items.filter((i) => i.ids?.imdb)
  const tmdb = job.items.filter((i) => !i.ids?.imdb && i.ids?.tmdb)
  rest = job.items.filter((i) => !i.ids?.imdb && !i.ids?.tmdb)
  for (const [list, get] of [
    [imdb, (i: ImportItem) => i.ids!.imdb!],
    [tmdb, (i: ImportItem) => i.ids!.tmdb!],
  ] as const) {
    await pool(chunk(list, 20), 3, async (part) => {
      if (job.stop()) return
      try {
        const r = await (get(part[0]!).startsWith('tt') ? byImdb(part.map(get)) : byTmdb(part.map(get)))
        for (const i of part) {
          const w = r[get(i)]
          if (w && (w.type === 'film' || i.type !== 'film')) {
            job.set(i, { work: w, sure: true })
            job.tick()
          } else rest.push(i)
        }
      } catch {
        rest.push(...part)
      }
    })
  }
  await pool(chunk(rest, 20), 3, async (part) => {
    if (job.stop()) return
    try {
      const lists = await byTitle(part.map((i) => ({ q: i.title, year: i.year, kind: 'movie' as const })))
      const again: ImportItem[] = []
      const english: number[] = []
      part.forEach((i, n) => {
        if (take(i, lists[n]!, job)) return
        if (i.alt) again.push(i)
        else if (lists[n]!.length) english.push(n)
      })
      // „Crouching Tiger, Hidden Dragon“ heißt auf Deutsch anders und im Original
      // chinesisch → mit englischen Titeln vergleichen, deutsches Werk übernehmen
      if (english.length) {
        const en = await byTitle(english.map((n) => ({ q: part[n]!.title, year: part[n]!.year, kind: 'movie' as const })), 'en').catch(() => [])
        english.forEach((n, k) => {
          const j = judge(en[k] ?? [], part[n]!.title, part[n]!.year)
          const de = j?.r.sure ? lists[n]!.find((w) => w.external.id === j.r.work.external.id) : undefined
          if (de) job.set(part[n]!, { work: { ...de, titleEn: j!.r.work.title }, sure: true, why: undefined, options: undefined })
        })
      }
      if (again.length) {
        const more = await byTitle(again.map((i) => ({ q: i.alt!, year: i.year, kind: 'movie' as const })))
        again.forEach((i, n) => take({ ...i, title: i.alt!, alt: i.title }, more[n]!, { ...job, set: (_, f) => f.sure && job.set(i, f) }))
      }
      part.forEach((i, n) => lists[n]!.length || again.includes(i) || job.set(i, { missing: true }))
    } catch {
      part.forEach((i) => job.set(i, { missing: true, offline: true }))
    }
    job.tick(part.length)
  })
}

// ─── Serien (TVmaze: rund zwei Anfragen je Sekunde) ───────────────────────

async function series(job: Job) {
  const later: ImportItem[] = []
  for (const i of job.items) {
    if (job.stop()) return
    const t0 = Date.now()
    let ok = false
    for (let n = 0; n < 3 && !ok; n++) {
      try {
        const w = i.ids?.imdb || i.ids?.tvdb ? await lookupShow({ imdb: i.ids.imdb, tvdb: i.ids.tvdb }) : null
        if (w) job.set(i, { work: w, sure: true })
        else {
          let list = await searchShows(i.title)
          if (!list.length && i.alt) list = await searchShows(i.alt)
          if (!take(i, list, job)) later.push(i)
        }
        ok = true
      } catch {
        await wait(4000 * (n + 1))
      }
    }
    if (!ok) later.push(i)
    job.tick()
    await wait(Math.max(0, 520 - (Date.now() - t0)))
  }
  // Nicht (sicher) bei TVmaze → TMDB
  for (const part of chunk(later, 20)) {
    if (job.stop()) return
    try {
      const lists = await byTitle(part.map((i) => ({ q: i.title, year: i.year, kind: 'tv' as const })))
      part.forEach((i, n) => {
        const j = judge(lists[n]!, i.title, i.year)
        if (j?.r.sure) job.set(i, { work: j.r.work, sure: true, options: undefined, why: undefined })
        else if (j && !job.items.some((x) => x === i && hasWork.get(i.key))) job.set(i, { work: j.r.work, sure: false, why: j.r.why, options: j.r.options.length > 1 ? j.r.options : undefined })
      })
    } catch {
      /* dann bleibt der TVmaze-Treffer */
    }
    part.forEach((i) => hasWork.get(i.key) || job.set(i, { missing: true }))
  }
}
const hasWork = new Map<string, boolean>()

// ─── Anime ────────────────────────────────────────────────────────────────

const SEASON = new Set(['TV', 'TV_SHORT', 'ONA'])

// Werke über Nummern laden: Anime und Manga getrennt
async function aniByIds(job: Job, type: 'ANIME' | 'MANGA'): Promise<{ nodes: Map<ImportItem, AniNode>; rest: ImportItem[] }> {
  const nodes = new Map<ImportItem, AniNode>()
  const rest: ImportItem[] = []
  const byAni = job.items.filter((i) => i.ids?.anilist)
  const byMal = job.items.filter((i) => !i.ids?.anilist && i.ids?.mal)
  rest.push(...job.items.filter((i) => !i.ids?.anilist && !i.ids?.mal))
  for (const [list, field] of [[byAni, 'anilist'], [byMal, 'mal']] as const) {
    for (const part of chunk(list, 50)) {
      if (job.stop()) return { nodes, rest: [] }
      try {
        const ids = part.map((i) => i.ids![field] as number)
        const got = await fetchAniListBatch(field === 'mal' ? { mal: ids } : { ids }, type, () => job.note('AniList bremst kurz – geht gleich weiter …'))
        job.note()
        for (const i of part) {
          const n = got.find((x) => (field === 'mal' ? x.idMal : x.id) === i.ids![field])
          if (n) nodes.set(i, n)
          else rest.push(i)
        }
        job.tick(part.length)
      } catch {
        part.forEach((i) => job.set(i, { missing: true, offline: true }))
        job.tick(part.length)
      }
      await wait(1200)
    }
  }
  return { nodes, rest }
}

// Titel ohne Nummer: erst die Beliebtheitsliste (sofort), dann fünf je Anfrage
async function aniByTitle(job: Job, items: ImportItem[], type: 'ANIME' | 'MANGA') {
  const open: ImportItem[] = []
  for (const i of items) {
    const local = (await searchPopularPrefix(i.title).catch(() => [])).filter((w) => (type === 'ANIME' ? w.type === 'anime' || w.type === 'film' : w.type === 'manga' || w.type === 'lightnovel'))
    if (!take(i, local, job, true)) open.push(i)
    else job.tick()
  }
  for (const part of chunk(open, 5)) {
    if (job.stop()) return
    const t0 = Date.now()
    try {
      const lists = await searchAniListMany(part.map((i) => i.title), type, () => job.note('AniList bremst kurz – geht gleich weiter …'))
      job.note()
      part.forEach((i, n) => {
        const fits = lists[n]!.filter((w) => (type === 'ANIME' ? w.type === 'anime' || w.type === 'film' : i.type === 'lightnovel' ? w.type === 'lightnovel' : w.type === 'manga' || w.type === 'lightnovel'))
        if (!take(i, fits, job) && !fits.length) job.set(i, { missing: true })
      })
    } catch {
      part.forEach((i) => job.set(i, { missing: true, offline: true }))
    }
    job.tick(part.length)
    await wait(Math.max(0, 2100 - (Date.now() - t0)))
  }
}

async function manga(job: Job) {
  const { nodes, rest } = await aniByIds(job, 'MANGA')
  for (const [i, n] of nodes) job.set(i, { work: n.work, sure: true })
  await aniByTitle(job, rest, 'MANGA')
}

// Staffeln derselben Reihe bündeln: gleicher Grundtitel (wie in der Suche) und
// über Vorgänger/Fortsetzung verbunden (auch über Film oder Special dazwischen)
async function bundleAnime(entries: { item: ImportItem; node: AniNode }[], job: Job): Promise<AnimeSeason[][]> {
  const known = new Map<number, AniNode>(entries.map((e) => [e.node.id, e.node]))
  for (let round = 0; round < 5; round++) {
    const missing = new Set<number>()
    for (const n of known.values()) for (const l of n.links) if (!known.has(l.id) && l.format !== 'MUSIC') missing.add(l.id)
    if (!missing.size || known.size > 2500) break
    for (const part of chunk([...missing], 50)) {
      if (job.stop()) break
      const got = await fetchAniListBatch({ ids: part }, 'ANIME', () => job.note('AniList bremst kurz – geht gleich weiter …')).catch(() => [])
      job.note('Staffeln werden zusammengefasst …')
      for (const n of got) known.set(n.id, n)
      await wait(1200)
    }
  }
  job.note()
  // Verbundene Nummern
  const root = new Map<number, number>()
  const find = (x: number): number => {
    let r = x
    while (root.get(r) !== undefined && root.get(r) !== r) r = root.get(r)!
    return r
  }
  for (const n of known.values()) for (const l of n.links) if (known.has(l.id)) root.set(find(n.id), find(l.id))
  // Gleicher Grundtitel
  const seasons = [...known.values()].filter((n) => SEASON.has(n.format ?? ''))
  const byWork = new Map(seasons.map((n) => [n.work, n]))
  const title = new Map<number, string>()
  for (const r of groupSeries(seasons.map((n) => n.work))) {
    const list = r.kind === 'series' ? r.group.parts : [r.work]
    for (const w of list) title.set(byWork.get(w)!.id, r.kind === 'series' ? r.group.key : `#${byWork.get(w)!.id}`)
  }
  const groups = new Map<string, AniNode[]>()
  for (const n of seasons) {
    const k = `${find(n.id)}|${title.get(n.id)}`
    groups.set(k, [...(groups.get(k) ?? []), n])
  }
  const mine = new Map(entries.map((e) => [e.node.id, e.item]))
  const out: AnimeSeason[][] = []
  for (const g of groups.values()) {
    if (!g.some((n) => mine.has(n.id))) continue
    const aired = g.filter((n) => mine.has(n.id) || (n.status !== 'NOT_YET_RELEASED' && n.status !== 'CANCELLED' && (n.episodes ?? 0) > 1))
    aired.sort((a, b) => a.start.localeCompare(b.start))
    out.push(aired.map((node) => ({ node, item: mine.get(node.id) })))
  }
  return out
}

// Folgenliste aus den Staffeln (wie beim Hinzufügen über AniList)
export function seasonEpisodes(seasons: AnimeSeason[]): Episode[] {
  const total = seasons.reduce((n, s) => n + (s.node.episodes ?? 0), 0)
  if (!total || total > 700) return []
  return seasons.flatMap((s, i) =>
    Array.from({ length: s.node.episodes ?? 0 }, (_, k) => ({ id: `al_${s.node.id}_${k + 1}`, season: i + 1, number: k + 1, name: `Folge ${k + 1}` })),
  )
}

async function anime(job: Job, opts: ResolveOptions): Promise<{ groups: AnimeSeason[][] }> {
  const { nodes, rest } = await aniByIds(job, 'ANIME')
  const picked = new Map<ImportItem, Work>()
  await aniByTitle({ ...job, set: (i, f) => (f.work && f.sure ? picked.set(i, f.work) : null, job.set(i, f)) }, rest, 'ANIME')
  // Sichere Titel-Treffer ebenfalls laden (für die Staffeln)
  const byId = new Map<number, ImportItem[]>()
  for (const [i, w] of picked) {
    const m = w.external.id?.match(/^ANIME_(\d+)$/)
    if (m && w.type === 'anime') byId.set(Number(m[1]), [...(byId.get(Number(m[1])) ?? []), i])
  }
  for (const part of chunk([...byId.keys()], 50)) {
    if (job.stop()) break
    const got = await fetchAniListBatch({ ids: part }, 'ANIME', () => job.note('AniList bremst kurz – geht gleich weiter …')).catch(() => [])
    job.note()
    for (const n of got) for (const i of byId.get(n.id) ?? []) nodes.set(i, n)
    await wait(1200)
  }
  const tv: { item: ImportItem; node: AniNode }[] = []
  // Dasselbe zweimal (z. B. in zwei Listen) → der Eintrag mit Nummer gilt
  const taken = new Map<number, ImportItem>()
  for (const [item, node] of [...nodes].sort((a, b) => Number(!!a[0].whole) - Number(!!b[0].whole))) {
    if (taken.has(node.id)) {
      job.set(item, { skip: 'doppelt in der Liste' })
      continue
    }
    taken.set(node.id, item)
    if (SEASON.has(node.format ?? '')) tv.push({ item, node })
    else if (node.format === 'MOVIE') job.set(item, { work: node.work, sure: true })
    else if (opts.extras) job.set(item, { work: node.work, sure: true })
    else job.set(item, { skip: node.format === 'MUSIC' ? 'Musikvideo' : 'OVA/Special' })
  }
  return { groups: await bundleAnime(tv, job) }
}

// ─── Spiele, Bücher, Visual Novels, Comics ────────────────────────────────

async function games(job: Job) {
  const open: ImportItem[] = []
  for (const part of chunk(job.items, 10)) {
    if (job.stop()) return
    try {
      const list = await gamesByName([...new Set(part.flatMap((i) => [i.title, i.alt].filter((x): x is string => !!x)))].slice(0, 10))
      for (const i of part) {
        const same = list.filter((w) => [w.title, ...(w.altTitles ?? [])].some((t) => titleKey(t) === titleKey(i.title) || (i.alt && titleKey(t) === titleKey(i.alt))))
        if (same.length && take(i, same, job)) job.tick()
        else open.push(i)
      }
    } catch {
      open.push(...part)
    }
    await wait(350)
  }
  for (const i of open) {
    if (job.stop()) return
    try {
      const list = (await inLine(() => searchIgdb(i.title))).filter((w) => w.type === 'spiel')
      if (!take(i, list, job) && !list.length) {
        const short = i.alt ? (await inLine(() => searchIgdb(i.alt!))).filter((w) => w.type === 'spiel') : []
        if (!short.length || !take({ ...i, title: i.alt! }, short, { ...job, set: (_, f) => job.set(i, f) })) if (!short.length) job.set(i, { missing: true })
      }
    } catch {
      job.set(i, { missing: true, offline: true })
    }
    job.tick()
  }
}

async function books(job: Job) {
  const open = job.items.filter((i) => !i.ids?.isbn)
  for (const part of chunk(job.items.filter((i) => i.ids?.isbn), 20)) {
    if (job.stop()) return
    try {
      const got = await booksByIsbn(part.map((i) => i.ids!.isbn!))
      for (const i of part) {
        const w = got.get(i.ids!.isbn!)
        if (w) {
          job.set(i, { work: w, sure: true })
          job.tick()
        } else open.push(i)
      }
    } catch {
      open.push(...part)
    }
    await wait(700)
  }
  for (const i of open) {
    if (job.stop()) return
    const t0 = Date.now()
    try {
      const a = i.author?.split(/[,;]/)[0]?.trim()
      let list = await searchBookBy(i.title, a)
      if (!list.length && /[:(]/.test(i.title)) list = await searchBookBy(i.title.split(/[:(]/)[0]!.trim(), a)
      // Mit passendem Autor ist der erste Treffer verlässlich
      if (a && list[0] && normTitle(list[0].title).includes(normTitle(i.title.split(/[:(]/)[0]!))) job.set(i, { work: list[0], sure: true })
      else if (!list.length) job.set(i, { missing: true })
      else take(i, list, job)
    } catch {
      job.set(i, { missing: true, offline: true })
    }
    job.tick()
    await wait(Math.max(0, 650 - (Date.now() - t0)))
  }
}

async function novels(job: Job) {
  for (const i of job.items) {
    if (job.stop()) return
    try {
      const list = await searchVndb(i.title)
      if (!list.length) job.set(i, { missing: true })
      else take(i, list, job)
    } catch {
      job.set(i, { missing: true, offline: true })
    }
    job.tick()
    await wait(1600)
  }
}

// ─── Art unbekannt: überall nachsehen ─────────────────────────────────────

const RANK: Partial<Record<MediaType, number>> = { anime: 4, film: 3, serie: 3, spiel: 2 }

async function unknown(job: Job): Promise<{ animeItems: ImportItem[]; again: ImportItem[] }> {
  const animeItems: ImportItem[] = []
  const again: ImportItem[] = []
  for (const part of chunk(job.items, 20)) {
    if (job.stop()) return { animeItems, again }
    const [tmdb, g1, g2] = await Promise.all([
      byTitle(part.map((i) => ({ q: i.title, year: i.year }))).catch(() => null),
      gamesByName(part.slice(0, 10).map((i) => i.title)).catch(() => [] as Work[]),
      part.length > 10 ? wait(400).then(() => gamesByName(part.slice(10).map((i) => i.title)).catch(() => [] as Work[])) : Promise.resolve([] as Work[]),
    ])
    for (const [n, i] of part.entries()) {
      const pop = (await searchPopularPrefix(i.title).catch(() => [])).filter((w) => titleKeysOf(w).includes(titleKey(i.title)))
      const spiele = [...g1, ...g2].filter((w) => titleKeysOf(w).includes(titleKey(i.title)) && (w.fame ?? 0) >= 1)
      let list: Work[] = [...(tmdb?.[n] ?? []), ...pop.filter((w) => w.type === 'anime'), ...spiele]
      // Derselbe Anime steht bei TMDB als Serie → nur den Anime behalten
      list = list.filter((w) => !(w.type === 'serie' && list.some((x) => x.type === 'anime' && near(x, w))))
      list.sort((a, b) => (b.fame ?? 0) - (a.fame ?? 0) || (RANK[b.type] ?? 0) - (RANK[a.type] ?? 0))
      if (!list.length) job.set(i, { missing: true, offline: !tmdb })
      else {
        take(i, list, { ...job, set: (it, f) => {
          // Sicherer Anime → später mit den Staffeln laden; Serien von TVmaze (Folgen)
          if (f.sure && f.work?.type === 'anime') {
            it.type = 'anime'
            animeItems.push(it)
          } else if (f.sure && f.work?.type === 'serie') {
            it.type = 'serie'
            it.year ??= f.work.year
            it.alt ??= f.work.titleEn
            again.push(it)
          }
          job.set(it, f)
        } })
      }
    }
    job.tick(part.length)
  }
  return { animeItems, again }
}
const titleKeysOf = (w: Work) => [w.title, w.titleDe, w.titleEn, ...(w.altTitles ?? [])].filter((t): t is string => !!t).map(titleKey)
const near = (a: Work, b: Work) => titleKeysOf(a).some((k) => titleKeysOf(b).includes(k)) && (!a.year || !b.year || Math.abs(a.year - b.year) <= 1)

// ─── Alles zusammen ───────────────────────────────────────────────────────

export interface ResolveOptions {
  extras?: boolean // OVAs und Specials auch eintragen
}

export async function resolveAll(items: ImportItem[], opts: ResolveOptions, onProgress: (p: Progress) => void, stop: () => boolean): Promise<Found[]> {
  const out = new Map<string, Found>(items.map((i) => [i.key, { key: i.key, item: i, sure: false, skip: i.skip }]))
  hasWork.clear()
  const p: Progress = { done: 0, total: items.length }
  const tell = () => onProgress({ ...p, done: Math.min(p.done, p.total) })
  const set = (i: ImportItem, f: Partial<Found>) => {
    const cur = out.get(i.key)!
    out.set(i.key, { ...cur, ...f, missing: f.work ? undefined : f.missing ?? cur.missing })
    if (f.work) hasWork.set(i.key, true)
  }
  const tick = (n = 1) => {
    p.done += n
    tell()
  }
  const note = (t?: string) => {
    p.note = t
    tell()
  }
  // Nur Anbieter-Listen führen Staffeln einzeln; „Attack on Titan – gesehen“ in einer
  // Notiz meint die ganze Serie
  items = items.map((i) => ({ ...i, whole: !i.ids?.mal && !i.ids?.anilist && !hasSeasonMarker(i.title) }))
  for (const i of items) out.get(i.key)!.item = i
  const todo: ImportItem[] = []
  for (const i of items) {
    if (i.skip) {
      tick()
      continue
    }
    // Schon in der Bibliothek? (gleicher Titel, gleiche Art) – spart Abfragen
    const own = i.type && i.type !== 'anime' ? findInLibrary(i.title, i.type, i.year) : undefined
    if (own?.exact) {
      set(i, { workId: own.id, work: useStore.getState().works[own.id], sure: true })
      tick()
    } else todo.push(i)
  }
  const of = (...types: MediaType[]) => todo.filter((i) => i.type && types.includes(i.type))
  const job = (list: ImportItem[]): Job => ({ items: list, set, tick, note, stop })

  const extraAnime: ImportItem[] = []
  const none = todo.filter((i) => !i.type)
  if (none.length) {
    const r = await unknown(job(none))
    extraAnime.push(...r.animeItems)
    p.total += r.again.length
  }
  // Als „Film“ geführte Anime-Filme mit MAL-/AniList-Nummer laufen über AniList
  const aniFilms = of('film').filter((i) => i.ids?.mal || i.ids?.anilist)
  let groups: AnimeSeason[][] = []
  await Promise.all([
    films(job(of('film').filter((i) => !aniFilms.includes(i)))),
    series(job(of('serie'))),
    (async () => {
      const list = [...of('anime').filter((i) => !extraAnime.includes(i)), ...aniFilms]
      // schon gefundene Anime (Art war unbekannt) über ihre AniList-Nummer dazunehmen
      for (const i of extraAnime) {
        const m = out.get(i.key)?.work?.external.id?.match(/^ANIME_(\d+)$/)
        if (m) list.push(Object.assign(i, { ids: { ...i.ids, anilist: Number(m[1]) } }))
      }
      p.total += extraAnime.length
      if (list.length) groups = (await anime(job(list), opts)).groups
      await manga(job(of('manga', 'lightnovel', 'webnovel')))
    })(),
    games(job(of('spiel'))),
    books(job(of('buch'))),
    novels(job(of('visualnovel'))),
  ])
  for (const i of of('comic')) set(i, { missing: true })

  // Anime-Gruppen: ein Eintrag je Reihe, die übrigen Zeilen verschwinden
  for (const g of groups) {
    const mine = g.filter((s) => s.item)
    const first = g[0]!
    const main = mine[0]!.item!
    for (const s of mine.slice(1)) if (s.item!.key !== main.key) out.delete(s.item!.key)
    const w = first.node.work
    const episodes = seasonEpisodes(g)
    const title = g.length > 1 ? groupSeries(g.map((s) => s.node.work)).find((x) => x.kind === 'series') : undefined
    const work: Work = {
      ...w,
      title: title?.kind === 'series' ? title.group.title : w.title,
      image: w.image ?? g.find((s) => s.node.work.image)?.node.work.image,
      external: g.length > 1 ? { ...w.external, id: `SERIES_${first.node.id}` } : w.external,
      releaseStatus: g[g.length - 1]!.node.work.releaseStatus,
      episodes: episodes.length ? episodes : undefined,
      totalUnits: episodes.length || w.totalUnits,
      unitLabel: 'Folgen',
      seasonNames: g.length > 1 ? Object.fromEntries(g.map((s, i) => [String(i + 1), s.node.title])) : undefined,
    }
    const cur = out.get(main.key)
    if (cur) out.set(main.key, { ...cur, work, seasons: g, sure: true, missing: undefined, options: undefined, why: undefined })
  }

  // Unter anderem Titel oder anderer Quelle schon da?
  const { works, entries } = useStore.getState()
  const owned = Object.values(works).filter((w) => entries[w.id])
  const ext = new Map(owned.map((w) => [`${w.external.source}:${w.external.id}`, w.id]))
  for (const f of out.values()) {
    if (f.workId || !f.work) continue
    const ids = [`${f.work.external.source}:${f.work.external.id}`, ...(f.seasons ?? []).flatMap((s) => [`anilist:ANIME_${s.node.id}`, `anilist:SERIES_${s.node.id}`])]
    const hit = ids.map((x) => ext.get(x)).find(Boolean)
    if (hit) Object.assign(f, { workId: hit, sure: true })
    else if (f.sure) {
      const own = findInLibrary(f.work.title, f.work.type, f.work.year) ?? (f.seasons ? findInLibrary(f.item.title, 'anime', f.seasons[0]?.node.work.year) : undefined)
      if (own?.exact) Object.assign(f, { workId: own.id })
    }
  }
  // Zwei Zeilen führen zum selben Werk → einmal eintragen
  const seen = new Map<string, Found>()
  for (const f of [...out.values()]) {
    if (!f.work || !f.sure || f.workId) continue
    const k = `${f.work.external.source}:${f.work.external.id}`
    const x = seen.get(k)
    if (!x) seen.set(k, f)
    else {
      x.item = { ...f.item, ...Object.fromEntries(Object.entries(x.item).filter(([, v]) => v !== undefined)) } as ImportItem
      out.delete(f.key)
    }
  }
  return [...out.values()]
}
