// Reihenfolge der Suchtreffer: „Bester Treffer“ ganz oben, gleiche Werke aus
// mehreren Quellen gebündelt (Attack on Titan als Anime bei TVmaze/AniList und
// als Serie bei TMDB = ein Treffer) und Fortsetzungen erkannt (für den
// Spoilerschutz in der Trefferliste).

import type { ResultItem } from './series'
import type { Work } from './types'
import { normTitle } from './utils'

// Titel in allen bekannten Schreibweisen (normalisiert)
export function titleKeys(w: Pick<Work, 'title' | 'titleDe' | 'titleEn' | 'altTitles'>): string[] {
  return [...new Set([w.title, w.titleDe, w.titleEn, ...(w.altTitles ?? [])].filter((t): t is string => !!t).map(normTitle))]
}

// „John Wick Filmreihe“ / „Harry Potter Collection“ → „john wick“ / „harry potter“
export function seriesNameKey(name: string): string {
  return normTitle(name.replace(/\b(filmreihe|collection|reihe|saga|series)\b/gi, ''))
}

// Wie gut passt ein Titel zur Eingabe? 3 = genau, 2 = beginnt damit,
// 1 = enthält alle Wörter, 0 = sonst
export function titleMatch(query: string, keys: string[]): number {
  const q = normTitle(query)
  if (!q) return 0
  const words = q.split(' ').filter(Boolean)
  let best = 0
  for (const raw of keys) {
    const k = raw.replace(/^(the|der|die|das) /, '')
    const qq = q.replace(/^(the|der|die|das) /, '')
    if (k === qq || raw === q) return 3
    if (k.startsWith(`${qq} `) || raw.startsWith(`${q} `)) best = Math.max(best, 2)
    else if (words.every((w) => raw.includes(w))) best = Math.max(best, 1)
  }
  return best
}

// Welche Werkarten gelten als „dasselbe“? Anime und Serie ja (TVmaze nennt
// Attack on Titan „Anime“, TMDB „Serie“), Manga und Light Novel nicht.
function kindOf(t: Work['type']): string {
  return t === 'anime' || t === 'serie' ? 'show' : t
}

// genreNames: Genres aller Quellen zusammen (für den Genrefilter)
export type Bundled = ResultItem & { alsoIn?: string[]; genreNames: string[] }

const near = (a?: number, b?: number) => !a || !b || Math.abs(a - b) <= 1

// Gleiche Werke aus mehreren Quellen zu einem Treffer zusammenfassen. Die
// zuerst gelistete Quelle bleibt (TVmaze/AniList vor TMDB), die anderen
// stehen als „auch bei …“ daneben; fehlendes Bild/Beschreibung wird ergänzt.
export function bundleItems(items: ResultItem[]): Bundled[] {
  const out: Bundled[] = []
  for (const item of items) {
    if (item.kind === 'series') {
      out.push({ ...item, genreNames: [...item.group.genres, ...item.group.parts.flatMap((p) => p.genres), ...(item.group.tvmaze?.genres ?? [])] })
      continue
    }
    const w = item.work
    const keys = titleKeys(w)
    const twin = out.find((o) => {
      if (o.kind === 'series') {
        if (kindOf(w.type) !== 'show') return false
        const g = o.group
        const gKeys = new Set([normTitle(g.title), ...titleKeys(g.root)])
        return keys.some((k) => gKeys.has(k)) && near(w.year, g.year)
      }
      const x = o.work
      return (
        kindOf(x.type) === kindOf(w.type) &&
        x.external.source !== w.external.source &&
        near(x.year, w.year) &&
        titleKeys(x).some((k) => keys.includes(k))
      )
    })
    if (!twin) {
      out.push({ ...item, genreNames: w.genres })
      continue
    }
    twin.genreNames = [...twin.genreNames, ...w.genres]
    twin.alsoIn = [...new Set([...(twin.alsoIn ?? []), w.external.source])]
    if (twin.kind === 'work') {
      const x = twin.work
      twin.work = {
        ...x,
        image: x.image ?? w.image,
        description: x.description ?? w.description,
        fame: Math.max(x.fame ?? 0, w.fame ?? 0),
        genres: x.genres.length ? x.genres : w.genres,
      }
    }
  }
  return out
}

// Rangfolge der Arten bei gleich gutem Titel: Serie/Anime vor Filmreihe vor
// Film vor Manga … (bei „Attack on Titan“ zuerst der Anime)
export const TYPE_RANK: Record<string, number> = {
  animeSeries: 7,
  anime: 6,
  serie: 6,
  filmSeries: 5,
  franchise: 5,
  film: 4,
  manga: 3,
  lightnovel: 3,
  bookSeries: 3,
  buch: 2,
  webnovel: 2,
  gameSeries: 2,
  spiel: 2,
  visualnovel: 2,
  comic: 1,
}

export interface RankInfo {
  match: number
  fame: number
  rank: number
  year?: number
}

// Punkte: Titel (genau 6, beginnt damit 4, enthält alle Wörter 2) plus
// Bekanntheit (0–5) – so schlägt „The Legend of Zelda“ (sehr bekannt) einen
// unbekannten Film, der genau „Zelda“ heißt
export const rankScore = (r: RankInfo) => r.match * 2 + r.fame

// Bester Treffer: Punkte, dann Bekanntheit, dann Art, zuletzt das ältere Werk (das Original vor
// späteren Fassungen)
export function compareRank(a: RankInfo, b: RankInfo): number {
  return rankScore(b) - rankScore(a) || b.fame - a.fame || b.rank - a.rank || (a.year ?? 9999) - (b.year ?? 9999)
}

// Taugt der Spitzenreiter als „Bester Treffer“? Titel passt (genau oder
// „beginnt mit“) – oder enthält alle Wörter und ist sehr bekannt
export const isBestCandidate = (r: RankInfo) => r.match >= 2 || (r.match >= 1 && r.fame >= 4)

// ─── Fortsetzungen (Spoilerschutz) ────────────────────────────────────────

// Eindeutige Zeichen für einen späteren Teil: „Season 2“, „Staffel 3“, „Part 2“,
// „2nd Season“, „Final Season“, „Teil 2“, „II“, „Dune: Part Two“ …
const SEQUEL_MARK =
  /\b(season|staffel|part|teil|chapter|kapitel)\s*(0?[2-9]|1\d|ii|iii|iv|v|two|three|four|zwei|drei|vier)\b|\b(2nd|3rd|[4-9]th|second|third|final|zweite|dritte|finale)\s+(season|staffel|chapters?|part)\b|\b(ii|iii|iv)\b|\s(0?[2-9])$/i

// Ist der Treffer eine Fortsetzung? Entweder eindeutig benannt (s. o.) oder ein
// späteres Werk, dessen Titel mit dem Titel eines früheren Treffers beginnt
// („Attack on Titan: The Last Attack“ 2024 nach „Attack on Titan“ 2013).
export function isContinuation(w: Work, all: Work[]): boolean {
  if (SEQUEL_MARK.test(w.title) || (w.titleEn && SEQUEL_MARK.test(w.titleEn))) return true
  const year = w.year
  if (!year) return false
  const mine = titleKeys(w)
  return all.some((o) => {
    if (o === w || !o.year || o.year >= year) return false
    const base = titleKeys(o).filter((k) => k.length >= 4)
    return mine.some((m) => base.some((b) => m !== b && m.startsWith(`${b} `)))
  })
}
