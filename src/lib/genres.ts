// Genres für Suche und Stöbern. Jede Quelle nennt sie anders („Comedy“,
// „Komödie“, „Fiction, humorous“) – hier stehen ein deutscher Name, woran man
// das Genre in den Quellen erkennt und wie man bei jeder Quelle danach filtert.

import type { PopularCategory } from './popular'
import type { SearchCategory } from './search'

export interface Genre {
  key: string
  label: string
  names: RegExp // erkennt die Angaben der Quellen (klein geschrieben)
  movie?: number // TMDB-Genre (Filme)
  tv?: number // TMDB-Genre (Serien)
  tvKw?: number[] // TMDB-Schlagworte, wo es kein Serien-Genre gibt
  ani?: string // AniList-Genre
  aniTag?: string // AniList-Schlagwort
  igdb?: number[] // IGDB-Genre
  theme?: number[] // IGDB-Thema
  vndb?: string // VNDB-Schlagwort
  ol?: string // Thema bei Open Library
}

export const GENRES: Genre[] = [
  { key: 'action', label: 'Action', names: /\baction\b/, movie: 28, tv: 10759, ani: 'Action', theme: [1], vndb: 'g12' },
  { key: 'abenteuer', label: 'Abenteuer', names: /\badventure\b|abenteuer/, movie: 12, tv: 10759, ani: 'Adventure', igdb: [31], ol: 'adventure' },
  { key: 'komoedie', label: 'Komödie', names: /\bcomedy\b|komödie|\bhumou?r|\bparody\b/, movie: 35, tv: 35, ani: 'Comedy', theme: [27], vndb: 'g104', ol: 'humor' },
  { key: 'drama', label: 'Drama', names: /^drama$/, movie: 18, tv: 18, ani: 'Drama', theme: [31], vndb: 'g147' },
  { key: 'fantasy', label: 'Fantasy', names: /\bfantasy\b/, movie: 14, tv: 10765, ani: 'Fantasy', theme: [17], vndb: 'g2', ol: 'fantasy' },
  { key: 'scifi', label: 'Science-Fiction', names: /science[ -]fiction|\bsci-?fi\b/, movie: 878, tv: 10765, ani: 'Sci-Fi', theme: [18], vndb: 'g105', ol: 'science fiction' },
  { key: 'horror', label: 'Horror', names: /\bhorror\b/, movie: 27, tvKw: [315058, 12377, 3133], ani: 'Horror', theme: [19], vndb: 'g7', ol: 'horror' },
  { key: 'thriller', label: 'Thriller', names: /\bthrillers?\b|\bsuspense\b/, movie: 53, tvKw: [316362, 12565], ani: 'Thriller', theme: [20], vndb: 'g789', ol: 'thriller' },
  { key: 'krimi', label: 'Krimi', names: /\bcrime\b|krimi|\bdetectives?\b/, movie: 80, tv: 80, aniTag: 'Crime', vndb: 'g322', ol: 'crime' },
  { key: 'mystery', label: 'Mystery', names: /\bmystery\b|\bmysteries\b/, movie: 9648, tv: 9648, ani: 'Mystery', theme: [43], vndb: 'g19', ol: 'mystery' },
  { key: 'romantik', label: 'Romantik', names: /\bromance\b|\bromantic\b|romantik|\blove stories\b/, movie: 10749, tvKw: [9840], ani: 'Romance', theme: [44], vndb: 'g96', ol: 'romance' },
  { key: 'familie', label: 'Familie', names: /^(family|familie)$/, movie: 10751, tv: 10751 },
  { key: 'kinder', label: 'Kinder', names: /^(kids|children)$|\bjuvenile fiction\b|children's (fiction|stories)/, tv: 10762, theme: [35], ol: 'juvenile fiction' },
  { key: 'animation', label: 'Animation', names: /^(animation|anime)$/, movie: 16, tv: 16 },
  { key: 'historie', label: 'Historisch', names: /^(history|historie|historical)$|historical fiction|fiction, historical/, movie: 36, tvKw: [192772, 15060], aniTag: 'Historical', theme: [22], ol: 'historical fiction' },
  { key: 'krieg', label: 'Krieg', names: /\bwar\b|^krieg|\bwarfare\b|\bmilitary\b/, movie: 10752, tv: 10768, aniTag: 'War', theme: [39], ol: 'war' },
  { key: 'western', label: 'Western', names: /^westerns?$|western stories|fiction, westerns/, movie: 37, tv: 37, ol: 'western stories' },
  { key: 'musik', label: 'Musik', names: /^(music|musik|musical)$/, movie: 10402, ani: 'Music', igdb: [7] },
  { key: 'doku', label: 'Dokumentation', names: /^(documentary|dokumentation|dokumentarfilm)$/, movie: 99, tv: 99 },
  { key: 'reality', label: 'Reality', names: /^reality/, tv: 10764 },
  { key: 'sport', label: 'Sport', names: /^sports?$/, tvKw: [6075], ani: 'Sports', igdb: [14] },
  { key: 'uebernatuerlich', label: 'Übernatürlich', names: /\bsupernatural\b|\bparanormal\b/, tvKw: [6152], ani: 'Supernatural' },
  { key: 'psycho', label: 'Psychologisch', names: /\bpsychological\b/, ani: 'Psychological' },
  // Anime & Manga
  { key: 'slice', label: 'Slice of Life', names: /slice of life/, ani: 'Slice of Life', vndb: 'g454' },
  { key: 'isekai', label: 'Isekai', names: /\bisekai\b/, aniTag: 'Isekai' },
  { key: 'mecha', label: 'Mecha', names: /\bmecha\b/, ani: 'Mecha' },
  { key: 'magicalgirl', label: 'Magical Girl', names: /mahou shoujo|magical girl/, ani: 'Mahou Shoujo' },
  { key: 'ecchi', label: 'Ecchi', names: /\becchi\b/, ani: 'Ecchi' },
  { key: 'shounen', label: 'Shounen', names: /^sh(ou|o|ō)nen$/, aniTag: 'Shounen' },
  { key: 'shoujo', label: 'Shoujo', names: /^sh(ou|o|ō)jo$/, aniTag: 'Shoujo' },
  { key: 'seinen', label: 'Seinen', names: /^seinen$/, aniTag: 'Seinen' },
  { key: 'josei', label: 'Josei', names: /^josei$/, aniTag: 'Josei' },
  // Spiele
  { key: 'rpg', label: 'Rollenspiel (RPG)', names: /role-playing|\brpg\b/, igdb: [12] },
  { key: 'shooter', label: 'Shooter', names: /\bshooter\b/, igdb: [5] },
  { key: 'openworld', label: 'Open World', names: /open world/, theme: [38] },
  { key: 'strategie', label: 'Strategie', names: /\bstrategy\b|\btactical\b|strategie/, igdb: [11, 15, 16, 24] },
  { key: 'simulation', label: 'Simulation', names: /\bsimulat(or|ion)\b/, igdb: [13] },
  { key: 'rennspiel', label: 'Rennspiel', names: /^racing$/, igdb: [10] },
  { key: 'plattform', label: 'Jump ’n’ Run', names: /^platform(er)?$/, igdb: [8] },
  { key: 'kampf', label: 'Kampfspiel', names: /^fighting$/, igdb: [4] },
  { key: 'hack', label: 'Hack & Slay', names: /hack and slash/, igdb: [25] },
  { key: 'raetsel', label: 'Rätsel', names: /^puzzle$/, igdb: [9] },
  { key: 'survival', label: 'Survival', names: /^survival$/, theme: [21] },
  { key: 'stealth', label: 'Schleichen', names: /^stealth$/, theme: [23] },
  { key: 'sandbox', label: 'Sandbox', names: /^sandbox$/, theme: [33] },
  { key: 'pointclick', label: 'Point & Click', names: /point-and-click/, igdb: [2] },
  { key: 'karten', label: 'Karten & Brett', names: /card & board/, igdb: [35] },
  { key: 'party', label: 'Party', names: /^party$/, theme: [40] },
  { key: 'moba', label: 'MOBA', names: /^moba$/, igdb: [36] },
  { key: 'arcade', label: 'Arcade', names: /^arcade$/, igdb: [33] },
  { key: 'indie', label: 'Indie', names: /^indie$/, igdb: [32] },
  // Bücher
  { key: 'jugend', label: 'Jugendbuch', names: /young adult/, ol: 'young adult fiction' },
  { key: 'dystopie', label: 'Dystopie', names: /dystop/, ol: 'dystopias' },
  { key: 'klassiker', label: 'Klassiker', names: /^classics?\b|classic literature/, ol: 'classic literature' },
]

const BY_KEY = new Map(GENRES.map((g) => [g.key, g]))

// Wo lässt sich nach dem Genre filtern?
function supports(g: Genre, cat: PopularCategory): boolean {
  switch (cat) {
    case 'filme':
      return !!g.movie
    case 'serien':
      return !!(g.tv || g.tvKw)
    case 'anime':
    case 'manga':
      return !!(g.ani || g.aniTag)
    case 'spiele':
      return !!(g.igdb || g.theme)
    case 'vn':
      return !!g.vndb
    case 'buecher':
      return !!g.ol
  }
}

const CATS: PopularCategory[] = ['serien', 'filme', 'anime', 'manga', 'spiele', 'vn', 'buecher']

// Genres zur Auswahl. „Alle“: die Filmgenres und was es in mehreren Kategorien
// gibt (Comics und Wikidata liefern keine Genres).
export function genresFor(category: SearchCategory): Genre[] {
  if (category === 'alle') return GENRES.filter((g) => g.movie || CATS.filter((c) => supports(g, c)).length >= 3)
  if (category === 'comics' || category === 'andere') return []
  return GENRES.filter((g) => supports(g, category))
}

export const supportsAll = (gs: Genre[], cat: PopularCategory) => gs.every((g) => supports(g, cat))

// Adresse (?genre=action,komoedie) ↔ Liste
export function parseGenres(s: string | null | undefined): string[] {
  return [...new Set((s ?? '').split(',').filter((k) => BY_KEY.has(k)))]
}
export const genreById = (key: string) => BY_KEY.get(key)
export const genreKey = (gs: Genre[] | undefined) => (gs ?? []).map((g) => g.key).sort().join('+')
export const genrePhrase = (gs: Genre[]) => gs.map((g) => g.label).join(' + ')

// ─── Erkennen ─────────────────────────────────────────────────────────────

// Sammelgenres der TMDB-Serien: zählen nur, wenn keine andere Quelle es genauer
// weiß (TVmaze sagt „Fantasy“ → dann nicht auch Science-Fiction)
const COMBINED: Record<string, string[]> = {
  'action & adventure': ['action', 'abenteuer'],
  'sci-fi & fantasy': ['scifi', 'fantasy'],
  'war & politics': ['krieg'],
}

const keyCache = new Map<string, string[]>()
function keysOfName(name: string): string[] {
  let k = keyCache.get(name)
  if (!k) {
    // auch den eigenen deutschen Namen erkennen (Bücher, Visual Novels)
    k = GENRES.filter((g) => g.names.test(name) || g.label.toLowerCase() === name).map((g) => g.key)
    if (keyCache.size < 4000) keyCache.set(name, k)
  }
  return k
}

export function genreKeysOf(names: string[]): Set<string> {
  const out = new Set<string>()
  const lower = names.map((n) => n.toLowerCase().trim())
  for (const n of lower) if (!COMBINED[n]) for (const k of keysOfName(n)) out.add(k)
  for (const n of lower) {
    const c = COMBINED[n]
    if (c && !c.some((k) => out.has(k))) c.forEach((k) => out.add(k))
  }
  return out
}

// Hat das Werk alle gewählten Genres?
export function genresFit(names: string[], wanted: Genre[]): boolean {
  if (!wanted.length) return true
  const has = genreKeysOf(names)
  return wanted.every((g) => has.has(g.key))
}

// Reihe: mindestens die Hälfte der Teile passt (nicht nur ein Ausreißer)
export function seriesFits(parts: { genres: string[] }[], wanted: Genre[]): boolean {
  if (!wanted.length) return true
  const known = parts.filter((p) => p.genres.length)
  return known.length > 0 && known.filter((p) => genresFit(p.genres, wanted)).length * 2 >= known.length
}

// Einheitlicher deutscher Name für die Anzeige („Comedy“ → „Komödie“)
export function genreLabel(name: string): string {
  const n = name.toLowerCase().trim()
  if (COMBINED[n]) return name
  const k = keysOfName(n)
  return k.length === 1 ? BY_KEY.get(k[0]!)!.label : name
}

// Die Themen der Open Library sind lang und bunt („Fiction, fantasy, general“,
// „Magic“, „nyt:…“) → die meistgenannten Genres, sonst die ersten drei Themen
export function bookGenres(subjects: string[]): string[] {
  const count = new Map<string, number>()
  for (const s of subjects) for (const k of keysOfName(s.toLowerCase().trim())) count.set(k, (count.get(k) ?? 0) + 1)
  const labels = [...count.entries()]
    .filter(([k]) => BY_KEY.get(k)!.ol)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => BY_KEY.get(k)!.label)
  return labels.length ? labels.slice(0, 10) : subjects.slice(0, 3)
}

// ─── Filter je Quelle ─────────────────────────────────────────────────────

const uniq = (ns: number[]) => [...new Set(ns)]

export function tmdbGenreParams(gs: Genre[] | undefined, kind: 'movie' | 'tv'): { genres?: number[][]; keywords?: number[][] } {
  if (!gs?.length) return {}
  const ids = uniq(gs.map((g) => (kind === 'movie' ? g.movie : g.tv)).filter((n): n is number => !!n))
  const kw = kind === 'tv' ? gs.filter((g) => !g.tv && g.tvKw).map((g) => g.tvKw!) : []
  return { genres: ids.map((n) => [n]), keywords: kw }
}

export function aniGenreParams(gs: Genre[] | undefined): { genres?: string[]; tags?: string[]; tagRank?: number } {
  const genres = (gs ?? []).map((g) => g.ani).filter((x): x is string => !!x)
  const tags = (gs ?? []).filter((g) => !g.ani && g.aniTag).map((g) => g.aniTag!)
  return {
    genres: genres.length ? genres : undefined,
    tags: tags.length ? tags : undefined,
    tagRank: tags.length ? 60 : undefined,
  }
}

export function igdbGenreParams(gs: Genre[] | undefined): { genres?: number[][]; themes?: number[][] } {
  if (!gs?.length) return {}
  return {
    genres: gs.filter((g) => g.igdb).map((g) => g.igdb!),
    themes: gs.filter((g) => !g.igdb && g.theme).map((g) => g.theme!),
  }
}

// Mindestgewicht 2 (von 3) und ohne Spoiler-Schlagworte
export function vndbGenreFilters(gs: Genre[] | undefined): unknown[] {
  return (gs ?? []).filter((g) => g.vndb).map((g) => ['tag', '=', [g.vndb, 0, 2]])
}

export function olGenreQuery(gs: Genre[] | undefined): string {
  return (gs ?? []).filter((g) => g.ol).map((g) => ` subject:"${g.ol}"`).join('')
}
