// Gemeinsame Logik für die Bibliothek und die Kategorie-Seiten
// (/bibliothek/anime, /bibliothek/filme …): Filtern, Sortieren, Kennzahlen.

import type { SearchCategory } from './search'
import type { EntryStatus, LibraryEntry, LibrarySort, MediaType, Universe, Work } from './types'
import {
  approxText,
  approxUnit,
  announcedSeasons,
  announcementLabel,
  excludedBadge,
  excludedText,
  extraBadge,
  extrasSummary,
  extraText,
  isSubEntry,
  normTitle,
  pendingBadge,
  pendingExtras,
  pendingText,
  plannedParts,
  scopeInfo,
  shelfType,
  subBadges,
  waitText,
  waitingReason,
  detailRatingsText,
  formatRating,
  seasonAverage,
  subEntriesOf,
} from './utils'
import { anyYearFits, hasRange, type YearRange } from './years'

export const SORT_LABEL: Record<LibrarySort, string> = {
  aktiv: 'Zuletzt aktiv',
  bewertung: 'Beste Bewertung',
  az: 'A–Z',
  jahr: 'Erscheinungsjahr',
  neu: 'Zuletzt hinzugefügt',
}

export const STATUS_CLS: Record<EntryStatus, string> = {
  aktiv: 'accent',
  pausiert: 'amber',
  geplant: 'neutral',
  abgeschlossen: 'green',
  gelegentlich: 'violet',
  abgebrochen: 'red',
}

// Alle Kategorien – immer anzeigen, auch wenn noch nichts drin ist
export const CATEGORY_ORDER: MediaType[] = [
  'anime', 'serie', 'film', 'spiel', 'visualnovel',
  'manga', 'lightnovel', 'webnovel', 'buch', 'comic',
]

// Adresse der Kategorie-Seite: /bibliothek/<slug>
export const TYPE_SLUG: Record<MediaType, string> = {
  anime: 'anime',
  serie: 'serien',
  film: 'filme',
  spiel: 'spiele',
  visualnovel: 'visual-novels',
  manga: 'manga',
  lightnovel: 'light-novels',
  webnovel: 'web-novels',
  buch: 'buecher',
  comic: 'comics',
}

export function typeFromSlug(slug?: string): MediaType | undefined {
  return (Object.keys(TYPE_SLUG) as MediaType[]).find((t) => TYPE_SLUG[t] === slug)
}

// Passende Suchkategorie („Werk hinzufügen“ auf der Kategorie-Seite)
export const TYPE_SEARCH: Record<MediaType, SearchCategory> = {
  anime: 'anime',
  serie: 'serien',
  film: 'filme',
  spiel: 'spiele',
  visualnovel: 'vn',
  manga: 'manga',
  lightnovel: 'manga',
  webnovel: 'manga',
  buch: 'buecher',
  comic: 'comics',
}

export interface Row {
  entry: LibraryEntry
  work: Work
  // Über ein verknüpftes Werk gefunden (Suche „Neagley“ → Reacher)
  via?: LinkedHit
}

// Etwas, das an einem Bibliothekseintrag hängt: Ableger/Teil einer Reihe,
// angehängtes Extra (Film, OVA, eingehängte Serie) oder per „Verknüpfen“
// im selben Universum
export interface LinkedHit {
  title: string
  kind: 'teil' | 'extra' | 'universum'
}

export function viaText(v: LinkedHit): string {
  return v.kind === 'universum' ? `Verknüpft mit „${v.title}“` : `Enthält „${v.title}“`
}

// Größere Universen (z. B. von der KI) nicht durchsuchen – sonst taucht bei
// „Thor“ jeder MCU-Film aus der Bibliothek auf
const UNIVERSE_SEARCH_MAX = 15

function titleKeys(w: Work | undefined, ...more: (string | undefined)[]): string[] {
  return [w?.title, w?.titleDe, w?.titleEn, ...(w?.altTitles ?? []), ...more].filter((t): t is string => !!t)
}

// Verknüpfte Titel je Bibliothekseintrag (nur für die Suche)
function linkedTitles(
  entries: Record<string, LibraryEntry>,
  works: Record<string, Work>,
  universes: Universe[],
): Map<string, (LinkedHit & { keys: string[] })[]> {
  const out = new Map<string, (LinkedHit & { keys: string[] })[]>()
  const add = (id: string, hit: LinkedHit & { keys: string[] }) => {
    const list = out.get(id) ?? []
    if (!list.some((x) => x.title === hit.title)) list.push(hit)
    out.set(id, list)
  }
  for (const e of Object.values(entries)) {
    // Ableger, Filme einer Filmreihe, Bände einer Buchreihe …
    if (isSubEntry(e, entries)) {
      const w = works[e.workId]
      if (w) add(e.parentWorkId!, { title: w.title, kind: 'teil', keys: titleKeys(w) })
      continue
    }
    // Angehängte Extras (z. B. Neagley unter Reacher, El Camino unter Breaking Bad)
    const w = works[e.workId]
    for (const ep of w?.episodes ?? []) {
      if (!ep.extraWorkId) continue
      const x = works[ep.extraWorkId]
      const title = x?.title ?? ep.extraTitle ?? ep.name
      add(e.workId, { title, kind: 'extra', keys: titleKeys(x, title, ep.name, ...(ep.extraAltTitles ?? [])) })
    }
  }
  // Selbst verknüpft („Verknüpfen“): Werke ohne eigenen Eintrag im selben Universum
  for (const u of universes) {
    if (u.workIds.length > UNIVERSE_SEARCH_MAX) continue
    const own = u.workIds.filter((id) => entries[id] && !isSubEntry(entries[id]!, entries))
    if (!own.length) continue
    for (const id of u.workIds) {
      const w = works[id]
      if (!w || entries[id]) continue
      for (const o of own) add(o, { title: w.title, kind: 'universum', keys: titleKeys(w) })
    }
  }
  return out
}

export interface RowFilter {
  q?: string
  types?: MediaType[] // leer = alle
  status?: EntryStatus | null
  genre?: string | null
  fav?: boolean
  warten?: boolean
  minRating?: string | null // '9' … '6' oder '0' = unbewertet
  // Bei „Geplant“ auch Werke zeigen, in denen nur ein Teil geplant ist
  plannedParts?: boolean
  // Erscheinungsjahr – bei Reihen zählt jeder Teil (Harry Potter 2001–2011 passt zu 2005)
  years?: YearRange
}

// Steht ein Werk (auch) unter „Geplant“? Ganz geplant – oder mit geplanter
// Staffel, geplantem Film/Buch der Reihe oder eigenem Vorhaben
export function isPlannedRow(
  r: Row,
  entries: Record<string, LibraryEntry>,
  works: Record<string, Work>,
  withParts: boolean,
): boolean {
  return r.entry.status === 'geplant' || (withParts && plannedParts(r.work, r.entry, entries, works).length > 0)
}

// Einträge der Bibliothek (ohne untergeordnete Ableger) nach Filtern.
// Die Suche findet auch Verknüpftes: „Neagley“ → Reacher (mit Hinweis `via`)
export function filterRows(
  entries: Record<string, LibraryEntry>,
  works: Record<string, Work>,
  f: RowFilter,
  universes: Universe[] = [],
): Row[] {
  const nq = f.q ? normTitle(f.q) : ''
  const linked = nq ? linkedTitles(entries, works, universes) : new Map<string, (LinkedHit & { keys: string[] })[]>()
  return Object.values(entries)
    .filter((e) => !isSubEntry(e, entries))
    .map((e): Row => ({ entry: e, work: works[e.workId]! }))
    .filter(({ work }) => work)
    .filter((row) => {
      const { entry, work } = row
      if (f.types?.length && !f.types.includes(shelfType(work, entry))) return false
      if (f.status === 'geplant') {
        if (!isPlannedRow({ entry, work }, entries, works, !!f.plannedParts)) return false
      } else if (f.status && entry.status !== f.status) return false
      if (f.genre && !work.genres.includes(f.genre)) return false
      if (f.fav && !entry.favorite) return false
      if (f.warten && !waitingReason(work, entry)) return false
      if (f.minRating === '0' && entry.rating != null) return false
      if (f.minRating && f.minRating !== '0' && (entry.rating ?? 0) < Number(f.minRating)) return false
      if (hasRange(f.years)) {
        const ys = [work.year, ...subEntriesOf(work.id, entries).map((x) => works[x.workId]?.year)]
        if (!anyYearFits(ys, f.years)) return false
      }
      if (nq) {
        const hay = [
          ...titleKeys(work),
          ...(work.editions?.map((x) => x.title) ?? []),
          work.seriesName ?? '',
          ...(work.people?.map((p) => p.name) ?? []),
          ...entry.tags,
        ]
          .map(normTitle)
          .join(' ')
        if (!hay.includes(nq)) {
          const hit = linked.get(work.id)?.find((x) => x.keys.some((k) => normTitle(k).includes(nq)))
          if (!hit) return false
          row.via = { title: hit.title, kind: hit.kind }
        }
      }
      return true
    })
}

export function sortRows(rows: Row[], sort: LibrarySort): Row[] {
  const byTitle = (a: Row, b: Row) => a.work.title.localeCompare(b.work.title, 'de')
  const out = [...rows]
  switch (sort) {
    case 'bewertung':
      // Unbewertetes ans Ende, bei Gleichstand alphabetisch
      return out.sort((a, b) => (b.entry.rating ?? -1) - (a.entry.rating ?? -1) || byTitle(a, b))
    case 'az':
      return out.sort(byTitle)
    case 'jahr':
      return out.sort((a, b) => (b.work.year ?? 0) - (a.work.year ?? 0) || byTitle(a, b))
    case 'neu':
      return out.sort((a, b) => b.entry.addedAt.localeCompare(a.entry.addedAt) || byTitle(a, b))
    default:
      return out.sort((a, b) =>
        (b.entry.lastActivity ?? b.entry.addedAt).localeCompare(a.entry.lastActivity ?? a.entry.addedAt),
      )
  }
}

// Genres nach Häufigkeit (optional nur für bestimmte Kategorien)
export function genresByCount(rows: Row[]): string[] {
  const count = new Map<string, number>()
  for (const r of rows) for (const g of r.work.genres) count.set(g, (count.get(g) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g)
}

// Anzahl je Kategorie (ohne untergeordnete Ableger)
export function countByType(entries: Record<string, LibraryEntry>, works: Record<string, Work>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const e of Object.values(entries)) {
    if (isSubEntry(e, entries)) continue
    const w = works[e.workId]
    if (w) out[shelfType(w, e)] = (out[shelfType(w, e)] ?? 0) + 1
  }
  return out
}

export interface CategoryStats {
  total: number
  avgRating?: number
  rated: number
  byStatus: Record<EntryStatus, number>
  favorites: number
}

export function categoryStats(rows: Row[]): CategoryStats {
  const byStatus: Record<EntryStatus, number> = { aktiv: 0, pausiert: 0, geplant: 0, abgeschlossen: 0, gelegentlich: 0, abgebrochen: 0 }
  let sum = 0
  let rated = 0
  let favorites = 0
  for (const { entry } of rows) {
    byStatus[entry.status]++
    if (entry.rating != null) {
      sum += entry.rating
      rated++
    }
    if (entry.favorite) favorites++
  }
  return { total: rows.length, avgRating: rated ? sum / rated : undefined, rated, byStatus, favorites }
}

// Kleine Hinweise für Kacheln (Umfang, Extras, Ableger, Ankündigungen …)
export interface TileBadge {
  text: string
  cls: string
  title?: string
}

export function tileBadges(
  work: Work,
  entry: LibraryEntry,
  entries: Record<string, LibraryEntry>,
  works: Record<string, Work>,
): TileBadge[] {
  const out: TileBadge[] = []
  // Eigenes Vorhaben zuerst – das hast du selbst geschrieben –, dann geplante
  // Staffeln und geplante Filme/Bücher der Reihe (der Rest außerhalb des
  // Umfangs steht beim Umfang)
  for (const p of plannedParts(work, entry, entries, works)) {
    if (p.kind === 'vorhaben') out.push({ text: p.badge, cls: 'accent', title: p.text })
    if (p.kind === 'staffel' || p.kind === 'extra') out.push({ text: p.badge, cls: 'accent', title: p.text })
    if (p.kind === 'teil' && entry.status !== 'geplant') out.push({ text: p.badge, cls: 'accent', title: p.text })
  }
  if (entry.status === 'gelegentlich' && entry.approxSeen) out.push({ text: approxText(work, entry)!, cls: 'outline', title: `Ungefähr ${entry.approxSeen} ${approxUnit(work.type)}` })
  const scope = scopeInfo(work, entry)
  if (scope) out.push({ text: scope.badge, cls: 'outline', title: scope.text })
  if (scope?.restBadge) out.push({ text: scope.restBadge, cls: 'accent', title: scope.text })
  const pending = pendingExtras(work, entry)
  if (pending.length) out.push({ text: pendingBadge(pending)!, cls: 'amber', title: pendingText(pending) })
  if (entry.status !== 'abgebrochen' && entry.status !== 'gelegentlich' && !(entry.seasonScope?.length && entry.scopeRest === 'ausgelassen')) {
    const ann = announcementLabel(announcedSeasons(work))
    if (ann) out.push({ text: ann, cls: 'amber', title: 'Noch nicht erschienen' })
  }
  for (const x of extrasSummary(work, entry)) out.push({ text: extraBadge(x), cls: 'violet', title: extraText(x) })
  const subs = Object.values(entries).filter((e) => e.parentWorkId === work.id)
  for (const g of subBadges(subs, works)) out.push({ text: g.badge, cls: 'violet', title: g.text })
  const ex = excludedBadge(entry.excludedParts)
  if (ex) out.push({ text: ex, cls: 'outline', title: excludedText(entry.excludedParts) })
  return out
}

// Alle Hinweise eines Eintrags – auch Wartegrund und „Optional“, die auf der
// Kachel im Status-Bereich stehen – für „+n“ und „Auf einen Blick“
export function allHints(
  work: Work,
  entry: LibraryEntry,
  entries: Record<string, LibraryEntry>,
  works: Record<string, Work>,
): TileBadge[] {
  const out: TileBadge[] = []
  if (entry.waitReason) out.push({ text: entry.waitReason, cls: 'amber', title: waitText(entry) })
  if (entry.priority === 'optional') out.push({ text: 'Optional', cls: 'outline', title: 'Unverbindliches Interesse' })
  // Einzelbewertungen (Staffeln, OVAs, Filme) – nur hier, nicht auf der Kachel
  const detail = detailRatingsText(work, entry)
  if (detail) {
    const avg = seasonAverage(entry)
    out.push({ text: avg != null ? `Ø Staffeln ${formatRating(avg)}` : 'Einzeln bewertet', cls: 'amber', title: detail })
  }
  // Ungekürzt: im Fenster ist Platz für das ganze Vorhaben
  const tiles = tileBadges(work, entry, entries, works).map((b) =>
    entry.planNote && b.title === entry.planNote ? { ...b, text: `Vorhaben: ${entry.planNote}`, title: undefined } : b,
  )
  return [...out, ...tiles]
}
