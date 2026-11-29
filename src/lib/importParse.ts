// Import: aus Dateien und Listen einheitliche Einträge machen. Erkennt die
// Exporte der großen Anbieter (IMDb, Letterboxd, MyAnimeList, AniList, Trakt,
// Goodreads …), beliebige Tabellen und einfache Listen aus Notizen – ohne KI.

import type { Doc } from './importFiles'
import { titleKey } from './lookup'
import type { EntryStatus, MediaType } from './types'

export interface ImportItem {
  key: string
  raw: string
  title: string
  alt?: string // Originaltitel oder kürzere Fassung
  type?: MediaType
  year?: number
  status?: EntryStatus
  rating?: number // 1–10 in halben Schritten
  startDate?: string
  endDate?: string
  review?: string
  notes?: string
  favorite?: boolean
  tags?: string[]
  author?: string
  units?: number // Seite / Kapitel
  volumes?: number // Band
  episodes?: number // so viele Folgen gesehen
  seenSeasons?: number[]
  seasonRatings?: Record<string, number>
  seenEps?: string[] // „2x5“
  ids?: { imdb?: string; tmdb?: string; tvdb?: string; mal?: number; anilist?: number; isbn?: string; manga?: boolean }
  skip?: string // bewusst ausgelassen, mit Grund
  whole?: boolean // meint die ganze Reihe (Titel ohne Staffel), nicht nur Staffel 1
}

export interface ParseResult {
  source: string
  items: ImportItem[]
  ignored: { text: string; why: string }[]
  prose?: boolean // eher Fließtext → KI lesen lassen
  scaleGuess?: number // Bewertungsskala geraten (5, 10, 100)
  rawRatings?: boolean // Skala unsicher – der Nutzer kann sie ändern
}

type Raw = Partial<ImportItem> & { title: string; ratingRaw?: number; scale?: number }

// ─── Wörter erkennen ──────────────────────────────────────────────────────

const TYPE_WORDS: [RegExp, MediaType][] = [
  [/\b(light ?novels?|\bLNs?\b)\b/i, 'lightnovel'],
  [/\bweb ?novels?\b/i, 'webnovel'],
  [/\b(visual ?novels?|VNs?)\b/i, 'visualnovel'],
  [/\b(mangas?|manhwas?|manhuas?|webtoons?)\b/i, 'manga'],
  [/\b(animes?|donghua)\b/i, 'anime'],
  [/\b(comics?|graphic novels?)\b/i, 'comic'],
  [/\b(video ?spiele?n?|spiele?n?|games?|video ?games?|videogames?|gaming)\b/i, 'spiel'],
  [/\b(b(ü|ue)cher|buch|books?|romane?|h(ö|oe)rb(ü|u)ch(er)?|audiobooks?|novels?)\b/i, 'buch'],
  [/\b(tv[- ]?(mini[- ]?)?series|tvseries|tvminiseries|tv[- ]?shows?|(mini)?serien?|series|shows?)\b/i, 'serie'],
  [/\b(filme?n?|movies?|spielfilme?|kinofilme?|tvmovie)\b/i, 'film'],
]
export function typeOf(s: string | undefined): MediaType | undefined {
  if (!s) return undefined
  return TYPE_WORDS.find(([re]) => re.test(s))?.[1] ?? (/^\s*tv\s*$/i.test(s) ? 'serie' : undefined)
}

const STATUS_WORDS: [RegExp, EntryStatus][] = [
  [/\b(gelegentlich|ab und zu|immer mal( wieder)?|teilweise( (gesehen|geschaut|gespielt|gelesen))?|querbeet|reingeschaut|einzelne folgen|paar folgen|partially( watched)?|occasional(ly)?)\b/i, 'gelegentlich'],
  [/\b(plan(ned|ning)?( to (watch|read|play))?|plantowatch|ptw|ptr|to[- ]?(watch|read|play)( later)?|watch ?list|wish ?list|wunschliste|back ?log|merkliste|geplant|vorgemerkt|will ich( noch)?|m(ö|oe)chte ich|want( to)?( (watch|read|play))?|to ?do|noch (zu )?(schauen|sehen|gucken|lesen|spielen)|geplante[nrs]?|ungelesen|ungesehen|nicht begonnen|not started|sp(ä|ae)ter|in (backlog|wishlist)|unplayed|unread)\b/i, 'geplant'],
  [/\b(dropped|abandoned|abgebrochen|dnf|did[- ]not[- ]finish|retired|abgebrochene[nrs]?|aufgeh(ö|oe)rt|stopped|nicht zu ende)\b/i, 'abgebrochen'],
  [/\b(on[- ]?hold|paused|pausiert|pausierte[nrs]?|pause|stalled|shelved|unterbrochen|hold)\b/i, 'pausiert'],
  [/\b(currently[- ]?(watching|reading|playing)?|watching|reading|playing|current|aktiv|l(ä|ae)uft|aktuell|schaue (ich )?(gerade)?|lese (ich )?(gerade)?|spiele (ich )?(gerade)|am (schauen|lesen|spielen|gucken)|gerade (am )?(schauen|lesen|spielen|dabei)|in progress|in arbeit|laufende[nrs]?|aktuelle[nrs]?|angefangene?[nrs]?|begonnene?|started|repeating|rewatching)\b/i, 'aktiv'],
  [/\b(completed?|finished|fertige?|abgeschlossene?[nrs]?|beendete?[nrs]?|gesehene?[nrs]?|geschaute?|geguckte?|watched|seen|read|gelesene?[nrs]?|gespielte?[nrs]?|played|durchgespielte?[nrs]?|durch|done|mastered|erledigt|complete)\b/i, 'abgeschlossen'],
]
export function statusOf(s: string | undefined): EntryStatus | undefined {
  if (!s) return undefined
  return STATUS_WORDS.find(([re]) => re.test(s))?.[1]
}

// Besteht der Text nur aus Art-/Statuswörtern und Füllwörtern? („Filme (gesehen) 2024“)
const FILLER = /\b(meine?|my|alle|all|die|der|das|ich|habe|hab|bisher|schon|bereits|noch|zu|und|and|oder|gerade|liste|listen?|list|in|the|von|aus|f(ü|ue)r|auf|jahr|schauen|sehen|gucken|lesen|spielen|anschauen|watch|favou?riten?|top|\d{1,4})\b/gi
function onlyMeta(s: string): boolean {
  let t = s
  for (const [re] of [...TYPE_WORDS, ...STATUS_WORDS]) t = t.replace(new RegExp(re.source, 'gi'), ' ')
  return !t.replace(FILLER, ' ').replace(/[^\p{L}\p{N}]+/gu, '')
}

const num = (s: string) => Number(s.replace(',', '.'))
const half = (n: number) => Math.min(10, Math.max(1, Math.round(n * 2) / 2))
const scaled = (n: number | undefined, scale: number) => (n == null || !Number.isFinite(n) || n <= 0 ? undefined : half((n / scale) * 10))

export function dateOf(v: string | undefined | null): string | undefined {
  if (!v) return undefined
  const s = v.trim()
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m && m[1] !== '0000' && Number(m[2]) && Number(m[3])) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`
  m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/)
  if (m) return `${m[3]!.length === 2 ? `20${m[3]}` : m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/) // US-Schreibweise (Netflix)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    const [d, mo] = a > 12 ? [a, b] : [b, a]
    return `${m[3]!.length === 2 ? `20${m[3]}` : m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  const t = Date.parse(s)
  return /[a-z]/i.test(s) && Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : undefined
}
const yearOf = (v: string | undefined) => {
  const m = (v ?? '').match(/\b(18[89]\d|19\d\d|20\d\d)\b/)
  return m ? Number(m[1]) : undefined
}
const truthy = (v: string | undefined) => /^(x|ja|yes|true|wahr|1|✓|✔|☑|✅|y|j|checked)$/i.test((v ?? '').trim())

// ─── Tabellen ─────────────────────────────────────────────────────────────

export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? ''
  const bare = first.replace(/"[^"]*"/g, '')
  const sep = (['\t', ';', ',', '|'] as const).map((c) => [c, bare.split(c).length] as const).sort((a, b) => b[1] - a[1])[0]![0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') q = false
      else cell += c
    } else if (c === '"' && !cell.trim()) q = true
    else if (c === sep) {
      row.push(cell.trim())
      cell = ''
    } else if (c === '\n') {
      row.push(cell.replace(/\r$/, '').trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  row.push(cell.trim())
  if (row.some(Boolean)) rows.push(row)
  return rows
}

const COLS = {
  title: /^(titel|title|name|game name|game|spiel|film|movie|serie|show|buch|book( title)?|anime|manga|werk|primary title|series_title|movie_name|series_name|tv_show_name|show_name|show title|titel \(original\))$/,
  original: /^(original title|originaltitel|original name)$/,
  year: /^(year|jahr|release year|erscheinungsjahr|original publication year|year published|release date|release_date|released|premiered|erschienen|first aired)$/,
  type: /^(title type|type|typ|art|kategorie|category|media ?type|medium|medientyp)$/,
  status: /^(status|read status|exclusive shelf|shelf|regal|watchlist|state|zustand|list|liste|shelves)$/,
  rating: /^(your rating|my rating|rating|bewertung|score|star rating|sterne|note|punkte|user rating|wertung|rating10|meine bewertung)$/,
  review: /^(my review|review|rezension|kommentar|comments?|memo|bewertungstext|meinung)$/,
  notes: /^(notes|notizen?|private notes|general notes|anmerkung(en)?|bemerkung(en)?)$/,
  start: /^(start date|started|begonnen( am)?|startdatum|date started|started at|gestartet( am)?)$/,
  end: /^(date read|last date read|finish date|completion date|watched date|watcheddate|enddatum|beendet( am)?|date finished|finished( at)?|abgeschlossen am|gesehen am|gelesen am|gespielt am|end date)$/,
  imdb: /^(const|imdb( ?id)?|imdb_id)$/,
  tmdb: /^(tmdb( ?id)?|tmdb_id)$/,
  tvdb: /^(tvdb( ?id)?|tvdb_id)$/,
  mal: /^(mal( ?id)?|mal_id)$/,
  isbn13: /^isbn13$/,
  isbn: /^(isbn|isbn\/uid)$/,
  author: /^(authors?|autor(en|in)?)$/,
  season: /^(season|staffel|season number|s_no|season_number)$/,
  episode: /^(episode|folge|episode number|ep_no|episode_number)$/,
  fav: /^(liked|favou?rite|favorit|lieblings\w*)$/,
  tags: /^(tags|labels|schlagworte)$/,
  page: /^(seite|page|kapitel|chapter|progress|fortschritt)$/,
} as const
type Col = keyof typeof COLS

// Ja/Nein-Spalten (HowLongToBeat, Backloggd, eigene Tabellen)
const FLAG_COLS: [RegExp, EntryStatus][] = [
  [/^(playing|currently playing|watching|reading|aktiv|aktuell|schaue ich|spiele ich|lese ich)$/, 'aktiv'],
  [/^(completed|mastered|finished|abgeschlossen|fertig|gesehen|gelesen|gespielt|durchgespielt|watched|read|played|done|erledigt)$/, 'abgeschlossen'],
  [/^(retired|dropped|abandoned|abgebrochen)$/, 'abgebrochen'],
  [/^(shelved|paused|on hold|pausiert)$/, 'pausiert'],
  [/^(backlog|in backlog|in wishlist|wishlist|geplant|watchlist|merkliste|will ich|to watch|to play|to read)$/, 'geplant'],
]

const TITLE_TYPES: Record<string, MediaType | 'skip'> = {
  movie: 'film', tvmovie: 'film', 'tv movie': 'film', short: 'film', 'tv short': 'film', tvshort: 'film', video: 'film', 'tv special': 'film', tvspecial: 'film',
  'tv series': 'serie', tvseries: 'serie', 'tv mini series': 'serie', tvminiseries: 'serie', 'tv mini-series': 'serie',
  'video game': 'spiel', videogame: 'spiel',
  'tv episode': 'skip', tvepisode: 'skip', 'music video': 'skip', musicvideo: 'skip', 'podcast series': 'skip', 'podcast episode': 'skip', podcastseries: 'skip', podcastepisode: 'skip',
}

// „The Wise Man's Fear (The Kingkiller Chronicle, #2)“ → ohne Reihe
const bookTitle = (t: string) => t.replace(/\s*\([^()]*#\d[^()]*\)\s*$/, '').trim()

function fromTable(rows: string[][], file: string): { source: string; raws: Raw[]; scale?: number } | null {
  let hi = -1
  for (let i = 0; i < Math.min(6, rows.length); i++) {
    if (rows[i]!.length > 1 && rows[i]!.some((c) => COLS.title.test(c.toLowerCase().trim()))) {
      hi = i
      break
    }
  }
  if (hi < 0) return null
  const head = rows[hi]!.map((c) => c.toLowerCase().trim())
  const at = (k: Col) => head.findIndex((c) => COLS[k].test(c))
  const idx = Object.fromEntries((Object.keys(COLS) as Col[]).map((k) => [k, at(k)])) as Record<Col, number>
  const has = (c: string) => head.includes(c)
  // Erstausgabe statt Auflage
  if (has('original publication year')) idx.year = head.indexOf('original publication year')
  const body = rows.slice(hi + 1).filter((r) => r.some(Boolean))
  const get = (r: string[], k: Col) => (idx[k] >= 0 ? r[idx[k]]?.trim() || undefined : undefined)
  const flags = head.flatMap((c, i) => {
    const f = FLAG_COLS.find(([re]) => re.test(c))
    return f && i !== idx.title ? [[i, f[1]] as const] : []
  })

  const source =
    has('letterboxd uri') ? 'Letterboxd'
    : has('const') ? 'IMDb'
    : has('exclusive shelf') ? 'Goodreads'
    : has('isbn/uid') ? 'StoryGraph'
    : has('main story') && has('completionist') ? 'HowLongToBeat'
    : has('backloggd url') ? 'Backloggd'
    : has('simkl_id') ? 'Simkl'
    : has('tmdb id') && has('date rated') ? 'TMDB'
    : has('giantbomb_id') || has('giant bomb id') ? 'Grouvee'
    : /tracking-prod|tvtime|tv_show/i.test(file) || has('tv_show_name') ? 'TV Time'
    : head.length === 2 && idx.title >= 0 && /^(date|datum)$/.test(head[1]!) ? 'Netflix'
    : 'Tabelle'

  // HowLongToBeat: „Review“ ist die Wertung (0–100), „Review Notes“ der Text
  if (source === 'HowLongToBeat') {
    idx.rating = head.indexOf('review')
    idx.review = head.indexOf('review notes')
    idx.page = -1
  }
  if (source === 'TV Time') {
    const s = head.findIndex((c) => /^(series_name|tv_show_name|show_name)$/.test(c))
    if (s >= 0) idx.title = s
  }
  if (source === 'Netflix') return { source, raws: netflix(body.map((r) => [r[0] ?? '', r[1] ?? ''])) }
  const movieCol = head.indexOf('movie_name')

  const file_ = file.toLowerCase()
  const fileStatus: EntryStatus | undefined =
    source === 'Letterboxd'
      ? /watchlist/.test(file_) ? 'geplant' : 'abgeschlossen'
      : /watchlist|wishlist|backlog/.test(file_) ? 'geplant' : undefined
  const fileType = source === 'Letterboxd' ? 'film' : source === 'Goodreads' || source === 'StoryGraph' ? 'buch' : ['HowLongToBeat', 'Backloggd', 'Grouvee'].includes(source) ? 'spiel' : typeOf(file.replace(/[_-]/g, ' '))

  const raws: Raw[] = []
  for (const r of body) {
    let title = get(r, 'title') ?? (movieCol >= 0 ? r[movieCol] : undefined)
    const isMovieRow = source === 'TV Time' && !get(r, 'title') && movieCol >= 0
    if (!title) continue
    const typeText = get(r, 'type')
    const tt = typeText ? TITLE_TYPES[typeText.toLowerCase()] : undefined
    let type: MediaType | undefined = tt && tt !== 'skip' ? tt : typeOf(typeText) ?? (isMovieRow ? 'film' : source === 'TV Time' ? 'serie' : fileType)
    let status = statusOf(get(r, 'status')) ?? flags.find(([i]) => truthy(r[i]))?.[1] ?? fileStatus
    const ratingText = get(r, 'rating')
    let ratingRaw = ratingText ? starsOf(ratingText) ?? num(ratingText.replace(/\s*(\/|von).*$/, '')) : undefined
    if (ratingRaw != null && (!Number.isFinite(ratingRaw) || ratingRaw <= 0)) ratingRaw = undefined
    const own = ratingText?.match(/[/]\s*(5|10|100)\b/)
    let scale: number | undefined = own ? Number(own[1]) : ratingText && starsOf(ratingText) != null ? 5 : undefined
    if (['IMDb', 'TMDB', 'Simkl'].includes(source)) scale = 10
    if (['Letterboxd', 'Goodreads', 'StoryGraph', 'Grouvee'].includes(source)) scale = 5
    if (source === 'HowLongToBeat') scale = 100
    if (source === 'Backloggd') scale = 10 // halbe Sterne (1–10)
    const raw: Raw = { title, raw: r.join(' · ').slice(0, 200), type, status, ratingRaw, scale }
    raw.alt = get(r, 'original') !== title ? get(r, 'original') : undefined
    raw.year = yearOf(get(r, 'year'))
    raw.review = get(r, 'review')
    raw.notes = get(r, 'notes')
    raw.startDate = dateOf(get(r, 'start'))
    raw.endDate = dateOf(get(r, 'end'))
    raw.author = get(r, 'author')
    raw.favorite = idx.fav >= 0 && truthy(get(r, 'fav')) ? true : undefined
    raw.tags = get(r, 'tags')?.split(/[,;|]/).map((t) => t.trim()).filter(Boolean).slice(0, 8)
    const isbn = (get(r, 'isbn13') ?? get(r, 'isbn') ?? '').replace(/[^\dX]/gi, '')
    const imdb = get(r, 'imdb')?.match(/tt\d{5,10}/)?.[0]
    const tmdb = get(r, 'tmdb')?.match(/^\d+$/)?.[0]
    const mal = Number(get(r, 'mal'))
    raw.ids = {
      imdb,
      tmdb: tmdb ? `${type === 'film' ? 'movie' : 'tv'}_${tmdb}` : undefined,
      tvdb: get(r, 'tvdb')?.match(/^\d+$/)?.[0],
      mal: Number.isInteger(mal) && mal > 0 ? mal : undefined,
      isbn: isbn.length === 10 || isbn.length === 13 ? isbn : undefined,
    }
    if (type === 'buch') raw.title = title = bookTitle(title)
    const page = Number(get(r, 'page'))
    if (Number.isInteger(page) && page > 0 && type && ['buch', 'manga', 'lightnovel', 'webnovel', 'comic'].includes(type)) raw.units = page
    const season = Number(get(r, 'season'))
    const episode = Number(get(r, 'episode'))

    if (source === 'IMDb') {
      if (tt === 'skip') raw.skip = /episode/i.test(typeText!) ? 'einzelne Folge' : 'kein Werk (Musikvideo/Podcast)'
      // Bewertet = gesehen; sonst Merkliste
      raw.status = ratingRaw ? 'abgeschlossen' : /ratings/.test(file_) ? 'abgeschlossen' : has('position') ? 'geplant' : undefined
      raw.review = undefined
      raw.notes = undefined
    } else if (source === 'TMDB') {
      raw.status = ratingRaw ? 'abgeschlossen' : /watchlist/.test(file_) ? 'geplant' : undefined
      raw.type = type = /movie/i.test(typeText ?? '') ? 'film' : 'serie'
      raw.ids.tmdb = tmdb ? `${type === 'film' ? 'movie' : 'tv'}_${tmdb}` : undefined
      if (episode > 0 || season > 0) raw.skip = episode > 0 ? 'einzelne Folge' : 'einzelne Staffel'
    } else if (source === 'Simkl') {
      raw.type = /anime/i.test(typeText ?? '') ? 'anime' : /movie/i.test(typeText ?? '') ? 'film' : 'serie'
      raw.ids.tmdb = tmdb ? `${raw.type === 'film' ? 'movie' : 'tv'}_${tmdb}` : undefined
      const last = r[head.indexOf('lastepwatched')]?.match(/s(\d+)e(\d+)/i)
      if (last && raw.status !== 'abgeschlossen') raw.seenEps = upTo(Number(last[1]), Number(last[2]))
    } else if (source === 'Backloggd') {
      const f = (n: string) => truthy(r[head.indexOf(n)])
      raw.status = f('currently playing') ? 'aktiv' : f('played') || f('mastered') ? 'abgeschlossen' : f('in backlog') || f('in wishlist') ? 'geplant' : undefined
    } else if (source === 'StoryGraph') {
      if (/did-not-finish|dnf/i.test(get(r, 'status') ?? '')) raw.status = 'abgebrochen'
    } else if (source === 'Grouvee') {
      raw.status = /playing/i.test(get(r, 'status') ?? '') ? 'aktiv' : /played|beaten|finished/i.test(get(r, 'status') ?? '') ? 'abgeschlossen' : 'geplant'
    } else if (idx.season >= 0 && idx.episode >= 0 && episode > 0) {
      raw.seenEps = [`${season > 0 ? season : 1}x${episode}`]
      raw.type ??= 'serie'
      raw.status = undefined
    }
    if (!raw.status && ratingRaw && source === 'Tabelle' && !flags.length && idx.status < 0) raw.status = undefined
    raws.push(raw)
  }
  return { source, raws }
}

// Alle Folgen bis einschließlich Staffel s, Folge e (Staffeln davor: „*“)
const upTo = (s: number, e: number) => [...Array.from({ length: s - 1 }, (_, i) => `${i + 1}x*`), ...Array.from({ length: e }, (_, i) => `${s}x${i + 1}`)]

// „★★★½“ / „⭐⭐⭐⭐“ / „★★★★☆“
function starsOf(s: string): number | undefined {
  const full = (s.match(/[★⭐]/gu) ?? []).length
  if (!full) return undefined
  return full + (/½/.test(s) ? 0.5 : 0)
}

function netflix(rows: [string, string][]): Raw[] {
  const PART = /^(staffel|season|teil|part|volume|band|buch|book|kapitel|chapter|reihe|series|miniserie|limited series|folge|episode|collection|sammlung|specials?)\b/i
  const shows = new Map<string, Raw>()
  const out: Raw[] = []
  for (const [t, d] of rows) {
    const bits = t.split(/:\s+/)
    const k = bits.findIndex((b, i) => i > 0 && PART.test(b))
    const date = dateOf(d)
    if (k > 0 || (bits.length >= 3 && !/\b(film|movie)\b/i.test(t))) {
      const title = bits.slice(0, k > 0 ? k : 1).join(': ')
      const x = shows.get(title)
      if (!x) {
        const n: Raw = { title, raw: title, type: 'serie', status: 'aktiv', startDate: date, endDate: undefined }
        shows.set(title, n)
        out.push(n)
      } else if (date && (!x.startDate || date < x.startDate)) x.startDate = date
    } else out.push({ title: t, raw: t, type: 'film', status: 'abgeschlossen', endDate: date })
  }
  return out
}

// ─── JSON und XML ─────────────────────────────────────────────────────────

type Obj = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined)
const fuzzy = (d: unknown) => {
  const o = d as { year?: number; month?: number; day?: number } | null
  return o?.year && o.month && o.day ? `${o.year}-${String(o.month).padStart(2, '0')}-${String(o.day).padStart(2, '0')}` : undefined
}

const ANI_STATUS: Record<string, EntryStatus> = {
  CURRENT: 'aktiv', REPEATING: 'aktiv', PLANNING: 'geplant', COMPLETED: 'abgeschlossen', DROPPED: 'abgebrochen', PAUSED: 'pausiert',
}

export interface AniEntry {
  status: string
  score?: number // 0–10
  progress?: number
  progressVolumes?: number
  notes?: string | null
  startedAt?: unknown
  completedAt?: unknown
  media: { id?: number; idMal?: number | null; type?: string; format?: string; title?: { userPreferred?: string; romaji?: string; english?: string } }
}
export function fromAniEntry(e: AniEntry, manga: boolean): Raw {
  const t = e.media.title ?? {}
  const title = t.english || t.romaji || t.userPreferred || `AniList ${e.media.id ?? ''}`
  return {
    title,
    raw: title,
    type: manga ? (e.media.format === 'NOVEL' ? 'lightnovel' : 'manga') : 'anime',
    status: ANI_STATUS[e.status],
    ratingRaw: e.score || undefined,
    scale: 10,
    notes: str(e.notes),
    startDate: fuzzy(e.startedAt),
    endDate: fuzzy(e.completedAt),
    episodes: manga ? undefined : e.progress || undefined,
    units: manga ? e.progress || undefined : undefined,
    volumes: manga ? e.progressVolumes || undefined : undefined,
    ids: { anilist: e.media.id, mal: e.media.idMal ?? undefined, manga },
  }
}

function fromTrakt(list: Obj[], file: string): Raw[] {
  const out: Raw[] = []
  const shows = new Map<string, Raw & { eps: Set<string>; aired?: number; last?: string }>()
  const rated = /rating/i.test(file)
  const planned = /watchlist/i.test(file)
  for (const x of list) {
    const movie = x.movie as Obj | undefined
    const show = x.show as Obj | undefined
    const o = movie ?? show
    if (!o) continue
    const ids = (o.ids ?? {}) as Obj
    const kind = movie ? 'movie' : 'tv'
    const base: Raw = {
      title: str(o.title) ?? '',
      raw: str(o.title) ?? '',
      type: movie ? 'film' : 'serie',
      year: Number(o.year) || undefined,
      ids: { imdb: str(ids.imdb), tmdb: ids.tmdb ? `${kind}_${ids.tmdb}` : undefined, tvdb: str(ids.tvdb) },
    }
    if (!base.title) continue
    const ep = x.episode as Obj | undefined
    const season = x.season as Obj | undefined
    if (rated && (ep || season)) {
      if (season && Number(season.number) > 0 && x.rating) out.push({ ...base, seasonRatings: { [String(season.number)]: half(Number(x.rating)) } })
      continue
    }
    if (rated || x.rating != null) {
      out.push({ ...base, status: 'abgeschlossen', ratingRaw: Number(x.rating) || undefined, scale: 10 })
      continue
    }
    if (planned || x.listed_at) {
      out.push({ ...base, status: 'geplant' })
      continue
    }
    const when = dateOf(str(x.watched_at) ?? str(x.last_watched_at))
    if (movie) {
      out.push({ ...base, status: 'abgeschlossen', endDate: when })
      continue
    }
    const k = base.ids?.tmdb ?? base.title
    let s = shows.get(k)
    if (!s) {
      s = { ...base, eps: new Set(), aired: Number(o.aired_episodes) || undefined }
      shows.set(k, s)
    }
    if (ep) s.eps.add(`${Number(ep.season) || 0}x${Number(ep.number) || 0}`)
    // watched-shows.json: Staffeln mit Folgen
    for (const se of (x.seasons as Obj[] | undefined) ?? []) for (const e of (se.episodes as Obj[] | undefined) ?? []) s.eps.add(`${Number(se.number) || 0}x${Number(e.number) || 0}`)
    if (when && (!s.last || when > s.last)) s.last = when
  }
  for (const { eps, aired, last, ...s } of shows.values()) {
    const regular = [...eps].filter((e) => !e.startsWith('0x'))
    const all = !!aired && regular.length >= aired
    const recent = !!last && Date.now() - Date.parse(last) < 150 * 86400000
    out.push({ ...s, seenEps: all ? undefined : regular, status: all ? 'abgeschlossen' : recent ? 'aktiv' : 'pausiert', endDate: all ? last : undefined })
  }
  return out
}

function fromJson(text: string, file: string): { source: string; raws: Raw[] } | { error: string } | null {
  let d: unknown
  try {
    d = JSON.parse(text)
  } catch {
    return null
  }
  const o = d as Obj
  if (o && o.app === 'Medienradar') return { error: 'Das ist ein Medienradar-Export – spiele ihn unter „Export wiederherstellen“ ein.' }
  // AniList (Abfrage oder Export)
  const root = (o?.data as Obj | undefined) ?? o
  const colls = [root?.anime, root?.manga, root?.MediaListCollection].map((c) => (c as Obj | undefined)?.lists as Obj[] | undefined)
  if (colls.some(Array.isArray)) {
    return {
      source: 'AniList',
      raws: colls.flatMap((lists, i) =>
        (lists ?? [])
          .filter((l) => !l.isCustomList)
          .flatMap((l) => ((l.entries as AniEntry[] | undefined) ?? []).map((e) => fromAniEntry(e, i === 1 || e.media?.type === 'MANGA'))),
      ),
    }
  }
  // AniList-Datenauskunft (gdpr_data.json)
  if (Array.isArray(o?.lists) && (o.lists as Obj[])[0]?.series_id != null) {
    const names = ['CURRENT', 'PLANNING', 'COMPLETED', 'DROPPED', 'PAUSED', 'REPEATING']
    return {
      source: 'AniList',
      raws: (o.lists as Obj[]).map((l) => {
        const manga = Number(l.series_type ?? l.list_type) === 1
        return fromAniEntry(
          { status: names[Number(l.status)] ?? 'PLANNING', score: Number(l.score) || undefined, progress: Number(l.progress) || undefined, progressVolumes: Number(l.progress_volume) || undefined, notes: str(l.notes), media: { id: Number(l.series_id) } },
          manga,
        )
      }),
    }
  }
  const arr = Array.isArray(d) ? (d as Obj[]) : ((Object.values(o ?? {}).find((v) => Array.isArray(v) && v.length && typeof v[0] === 'object') as Obj[] | undefined) ?? [])
  if (!arr.length) return null
  if (arr.some((x) => x && (x.movie || x.show))) return { source: 'Trakt', raws: fromTrakt(arr, file) }
  // Backloggd Plus
  if (arr.some((x) => x?.game_log)) {
    return {
      source: 'Backloggd',
      raws: arr.flatMap((x) => {
        const g = x.game_log as Obj | undefined
        const p = Object.values((x.playthroughs as Record<string, Obj> | undefined) ?? {})[0]
        if (!g || !str(x.name)) return []
        return [{
          title: str(x.name)!, raw: str(x.name)!, type: 'spiel' as const,
          status: (g.is_playing ? 'aktiv' : g.is_play || p?.is_master ? 'abgeschlossen' : 'geplant') as EntryStatus,
          ratingRaw: Number(p?.rating) || undefined, scale: 10, review: str(p?.review), favorite: g.game_liked ? true : undefined,
          startDate: dateOf(str(p?.start_date)), endDate: dateOf(str(p?.finish_date)),
        }]
      }),
    }
  }
  // Sonst: wie eine Tabelle behandeln
  const keys = [...new Set(arr.flatMap((x) => Object.keys(x ?? {})))]
  const t = fromTable([keys, ...arr.map((x) => keys.map((k) => (Array.isArray(x[k]) ? (x[k] as unknown[]).join(', ') : typeof x[k] === 'boolean' ? (x[k] ? 'true' : '') : str(x[k]) ?? '')))], file)
  return t ? { source: t.source === 'Tabelle' ? 'JSON' : t.source, raws: t.raws } : null
}

// MyAnimeList (auch Kitsu und Anime-Planet exportieren in diesem Format)
function fromMal(xml: string): Raw[] | null {
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const nodes = [...doc.getElementsByTagName('anime'), ...doc.getElementsByTagName('manga')]
  if (!nodes.length || !doc.getElementsByTagName('myanimelist').length) return null
  const MAL: Record<string, EntryStatus> = { '1': 'aktiv', '2': 'abgeschlossen', '3': 'pausiert', '4': 'abgebrochen', '6': 'geplant' }
  return nodes.flatMap((n) => {
    const v = (t: string) => n.getElementsByTagName(t)[0]?.textContent?.trim() || undefined
    const manga = n.tagName === 'manga'
    const title = v('series_title') ?? v('manga_title')
    if (!title) return []
    const st = v('my_status') ?? ''
    const kind = (v('series_type') ?? '').toLowerCase()
    return [{
      title, raw: title,
      type: (manga ? (/novel/.test(kind) ? 'lightnovel' : 'manga') : kind === 'movie' ? 'film' : 'anime') as MediaType,
      status: MAL[st] ?? statusOf(st),
      ratingRaw: Number(v('my_score')) || undefined, scale: 10,
      startDate: dateOf(v('my_start_date')), endDate: dateOf(v('my_finish_date')),
      notes: v('my_comments'), tags: v('my_tags')?.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8),
      episodes: Number(v('my_watched_episodes')) || undefined,
      units: Number(v('my_read_chapters')) || undefined, volumes: Number(v('my_read_volumes')) || undefined,
      ids: { mal: Number(v('series_animedb_id') ?? v('manga_mangadb_id')) || undefined, manga },
      skip: !manga && kind === 'music' ? 'Musikvideo' : undefined,
    }]
  })
}

// ─── Freie Listen (Notizen, Markdown, PDF, kopierter Text) ────────────────

interface Ctx {
  type?: MediaType
  status?: EntryStatus
}

const BOX: [RegExp, EntryStatus][] = [
  [/^(\[[xX]\]|☑️?|✅|✔️?|✓|🗹)\s*/u, 'abgeschlossen'],
  [/^(\[ ?\]|☐|⬜️?|🔲|◻️?)\s*/u, 'geplant'],
  [/^(❌|✗|✘|🚫)\s*/u, 'abgebrochen'],
  [/^(▶️?|👀|🔄|⏳)\s*/u, 'aktiv'],
  [/^(⏸️?)\s*/u, 'pausiert'],
]
const BULLET = /^(?:[-*•◦▪‣·●○–—+]|\d{1,4}[.)]|[a-z]\))\s+/
const SUFFIX = /\s+(gesehen|geschaut|geguckt|gelesen|gespielt|durchgespielt|abgebrochen|pausiert|geplant|abgeschlossen|completed|dropped|watched|finished)$/i

function parseItem(line: string, ctx: Ctx): Raw | null {
  let s = line
  const imdb = s.match(/imdb\.com\/(?:[a-z]{2}\/)?title\/(tt\d+)/)?.[1]
  s = s.replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, '$1').replace(/https?:\/\/\S+/g, ' ').replace(/(\*\*|__|~~|`)/g, '').trim()
  let status: EntryStatus | undefined
  let type: MediaType | undefined
  for (const [re, st] of BOX) {
    if (re.test(s)) {
      status = st
      s = s.replace(re, '')
      break
    }
  }
  for (const [re, st] of BOX) {
    const tail = new RegExp(`\\s*${re.source.replace(/^\^/, '').replace(/\\s\*$/, '')}\\s*$`, 'u')
    if (!status && tail.test(s) && !/^\[/.test(s)) {
      status = st
      s = s.replace(tail, '')
    }
  }
  let ratingRaw: number | undefined
  let scale: number | undefined
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = s.match(re)
    if (!m) return
    fn(m)
    s = s.replace(m[0], ' ').trim()
  }
  // Bewertungen
  take(/[([]?\b(\d{1,3}(?:[.,]\d)?)\s*(?:\/|von|out of)\s*(5|10|100)\b(?:\s*(?:sternen?|punkten?|stars?))?[)\]]?/i, (m) => {
    ratingRaw = num(m[1]!)
    scale = Number(m[2])
  })
  if (ratingRaw == null)
    take(/(?:[★⭐]️?\s*){1,10}[½]?[☆✩]*\s*(\d{1,2}(?:[.,]\d)?)?/u, (m) => {
      if (m[1]) {
        ratingRaw = num(m[1])
        scale = 10
      } else {
        const full = (m[0].match(/[★⭐]/gu) ?? []).length
        const empty = (m[0].match(/[☆✩]/gu) ?? []).length
        ratingRaw = full + (/½/.test(m[0]) ? 0.5 : 0)
        scale = full + empty > 5 ? 10 : 5
      }
    })
  if (ratingRaw == null)
    take(/[([]?\b(?:bewertung|rating|note|wertung|score)\s*:?\s*(\d{1,2}(?:[.,]\d)?)\b[)\]]?|\b(\d{1,2}(?:[.,]\d)?)\s*(?:sterne|stars|punkte|pkt)\b/i, (m) => {
      ratingRaw = num(m[1] ?? m[2]!)
      scale = /stern|star/i.test(m[0]) && ratingRaw <= 5 ? 5 : 10
    })
  // Jahr
  let year: number | undefined
  take(/\s*[([]\s*(18[89]\d|19\d\d|20\d\d)(?:\s*[–-]\s*(?:\d{4}|heute|present)?)?\s*[)\]]/i, (m) => (year = Number(m[1])))
  if (!year) take(/,\s*(19\d\d|20\d\d)$/, (m) => (year = Number(m[1])))
  // Staffeln
  let seenSeasons: number[] | undefined
  let seenEps: string[] | undefined
  let single: number | undefined
  const range = (a: number, b: number) => Array.from({ length: Math.max(0, Math.min(60, b) - a + 1) }, (_, i) => a + i)
  take(/[,(–-]?\s*\bS(\d{1,2})\s*E(\d{1,3})\b\)?/i, (m) => (seenEps = upTo(Number(m[1]), Number(m[2]))))
  take(/[,(–-]?\s*\b(?:staffeln?|seasons?|s)\.?\s*(\d{1,2})(?:[-–]|\s*(?:bis|to|\+|&|und)\s*(?:staffel|season|s)?\.?\s*)(\d{1,2})\b\)?/i, (m) => (seenSeasons = range(Number(m[1]), Number(m[2]))))
  take(/[,(–-]?\s*\bbis (?:einschließlich )?(?:staffel|season|s)\.?\s*(\d{1,2})\b\)?/i, (m) => (seenSeasons = range(1, Number(m[1]))))
  if (!seenSeasons) take(/[,(–-]?\s*\b(?:staffel|season)\s*(\d{1,2})\b\)?|\s[–-]\s*S(\d{1,2})\b/i, (m) => (single = Number(m[1] ?? m[2])))
  // „… – 8“, „…: 9“, „… (8,5)“
  if (ratingRaw == null)
    take(/(?:\s[–—-]+\s*|:\s+|\t+|\s*\|\s*|\s*\()(10|\d(?:[.,]\d)?)\)?\s*$/, (m) => {
      ratingRaw = num(m[1]!)
    })
  // Zusätze in Klammern und nach Trennern
  s = s.replace(/[([]([^()[\]]{2,40})[)\]]/g, (all, inner: string) => {
    const st = statusOf(inner)
    const ty = typeOf(inner)
    if ((st || ty) && onlyMeta(inner)) {
      status ??= st
      type ??= ty
      return ' '
    }
    return all
  })
  let notes: string | undefined
  let alt: string | undefined
  let end: string | undefined
  const segs = s.split(/\s+[–—|-]+\s+|\t+|\s*;\s*|\s+\|\s*/).map((x) => x.trim()).filter(Boolean)
  let title = segs[0] ?? ''
  for (const seg of segs.slice(1)) {
    const st = statusOf(seg)
    const ty = typeOf(seg)
    if ((st || ty) && onlyMeta(seg)) {
      status ??= st
      type ??= ty
    } else if (dateOf(seg)) end = dateOf(seg)
    else if (/^(19\d\d|20\d\d)$/.test(seg)) year ??= Number(seg)
    else if (seg.length > 42 || /^[a-zäöü]/.test(seg)) {
      // „durchgespielt, war richtig stark …“
      const lead = seg.split(/[,.(]/)[0]!
      if (onlyMeta(lead)) status ??= statusOf(lead)
      notes = notes ? `${notes} – ${seg}` : seg
    }
    else {
      alt ??= title
      title = `${title} - ${seg}`
    }
  }
  const suf = title.match(SUFFIX)
  if (suf) {
    status ??= statusOf(suf[1])
    title = title.replace(SUFFIX, '')
  }
  title = title.replace(/^["„“”'»«]+|["„“”'»«]+$/g, '').replace(/[\s:,;–-]+$/, '').replace(/^[\s:,;]+/, '').replace(/\s{2,}/g, ' ').trim()
  if (!title || !/[\p{L}\p{N}]/u.test(title)) return null
  if (single != null) {
    seenSeasons = [single]
  }
  const seasonRatings = single != null && ratingRaw != null ? { [String(single)]: scaled(ratingRaw, scale ?? 10)! } : undefined
  return {
    title,
    raw: line.slice(0, 200),
    alt,
    type: type ?? ctx.type,
    year,
    status: status ?? ctx.status,
    ratingRaw: seasonRatings ? undefined : ratingRaw,
    scale,
    seasonRatings,
    notes,
    endDate: end,
    seenSeasons: status === 'geplant' ? undefined : seenSeasons,
    seenEps,
    ids: imdb ? { imdb } : undefined,
  }
}

function fromText(text: string): { raws: Raw[]; ignored: { text: string; why: string }[]; prose: boolean } {
  const raws: Raw[] = []
  const ignored: { text: string; why: string }[] = []
  let ctx: Ctx = {}
  let lines = 0
  let longs = 0
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.replace(/ /g, ' ').replace(/^\s*>+\s?/, '').trimEnd()
    if (!line.trim() || /^[\s\-=_*~.·•|:+]+$/.test(line)) continue
    line = line.trim()
    if (/^https?:\/\/\S+$/.test(line) && !/imdb\.com/.test(line)) continue
    if (/^(seite|page)\s*\d+|^\d{1,3}\s*(\/|von)\s*\d{1,3}$/i.test(line)) continue
    lines++
    // Überschrift: „## Filme“, „**Gesehen**“, „Serien:“, „ANIME (fertig)“
    const hash = line.match(/^#{1,6}\s+(.*)$/)
    const bold = line.match(/^\*\*([^*]+)\*\*:?$/)
    const head = hash?.[1] ?? bold?.[1] ?? (/^[^,]{2,60}:$/.test(line) && !/^\[|^[-*•]\s/.test(line) ? line.slice(0, -1) : undefined)
    const bare = (head ?? line).replace(BULLET, '').replace(/[*_#]/g, '').trim()
    const meta = onlyMeta(bare) && (typeOf(bare) || statusOf(bare))
    if (meta || head !== undefined) {
      const t = typeOf(bare)
      const st = statusOf(bare)
      if (meta) {
        // Neue Art → Status der vorherigen Überschrift gilt nicht mehr (und umgekehrt bei Ebene 1)
        ctx = { type: t ?? ctx.type, status: st ?? (t ? undefined : ctx.status) }
        continue
      }
      if (hash || bold || head !== undefined) {
        if (t) ctx = { ...ctx, type: t }
        if (st) ctx = { ...ctx, status: st }
        // „Marvel:“ o. Ä. ist nur eine Gruppe
        continue
      }
    }
    if (line.length > 400) longs++
    // „Ich habe gesehen: A, B, C“
    const intro = line.match(/^([^:]{3,60}):\s+(.+,.+)$/)
    let local = ctx
    let rest = line.replace(BULLET, '')
    if (intro && (statusOf(intro[1]) || typeOf(intro[1])) && !/^\d/.test(intro[1]!)) {
      local = { type: typeOf(intro[1]) ?? ctx.type, status: statusOf(intro[1]) ?? ctx.status }
      rest = intro[2]!
    }
    // Aufzählung mit Kommas in einer Zeile
    const parts = rest.split(/\s*[,;]\s+(?![^(]*\))|\s+und\s+(?=[A-ZÄÖÜ][^,;]*$)/).map((x) => x.replace(/\.$/, '').trim()).filter(Boolean)
    const isList = (parts.length >= 3 || (local !== ctx && parts.length >= 2)) && parts.every((x) => x.length <= 60 && /^[\p{Lu}\d"„“'#¿¡(]/u.test(x))
    if (!isList && (rest.length > 140 || (rest.split(/\s+/).length > 16 && /[.!?]$/.test(rest)))) {
      longs++
      ignored.push({ text: rest.slice(0, 160), why: 'ganzer Satz statt Titel' })
      continue
    }
    for (const part of isList ? parts : [rest]) {
      const it = parseItem(part, local)
      if (it) raws.push(it)
      else ignored.push({ text: part.slice(0, 120), why: 'kein Titel erkannt' })
    }
  }
  return { raws, ignored, prose: lines > 0 && (longs / lines > 0.3 || (raws.length === 0 && longs > 0)) }
}

// ─── Zusammenführen ───────────────────────────────────────────────────────

const ORDER: EntryStatus[] = ['geplant', 'pausiert', 'abgebrochen', 'gelegentlich', 'aktiv', 'abgeschlossen']

// Dasselbe Werk mehrfach (Letterboxd: watched + ratings + diary) → ein Eintrag
function merge(raws: Raw[]): Raw[] {
  const map = new Map<string, Raw>()
  for (const r of raws) {
    const id = r.ids?.anilist ? `al${r.ids.anilist}${r.ids.manga ? 'm' : ''}` : r.ids?.mal ? `mal${r.ids.mal}${r.ids.manga ? 'm' : ''}` : r.ids?.imdb ?? r.ids?.tmdb
    const key = id ?? `${r.type ?? ''}|${titleKey(r.title)}|${r.year ?? ''}`
    const x = map.get(key)
    if (!x) {
      map.set(key, { ...r })
      continue
    }
    if (r.status && (!x.status || ORDER.indexOf(r.status) > ORDER.indexOf(x.status))) x.status = r.status
    x.ratingRaw ??= r.ratingRaw
    x.scale ??= r.scale
    if (r.endDate && (!x.endDate || r.endDate > x.endDate)) x.endDate = r.endDate
    if (r.startDate && (!x.startDate || r.startDate < x.startDate)) x.startDate = r.startDate
    x.review ??= r.review
    x.notes ??= r.notes
    x.favorite ??= r.favorite
    x.ids = { ...r.ids, ...Object.fromEntries(Object.entries(x.ids ?? {}).filter(([, v]) => v)) }
    if (r.seenSeasons) x.seenSeasons = [...new Set([...(x.seenSeasons ?? []), ...r.seenSeasons])].sort((a, b) => a - b)
    if (r.seasonRatings) x.seasonRatings = { ...x.seasonRatings, ...r.seasonRatings }
    if (r.seenEps) x.seenEps = [...new Set([...(x.seenEps ?? []), ...r.seenEps])]
    if (!r.skip) x.skip = undefined
  }
  return [...map.values()]
}

// Bewertungsskala raten, wenn der Anbieter sie nicht vorgibt
function guessScale(raws: Raw[]): number {
  const list = raws.filter((r) => r.ratingRaw != null && !r.scale).map((r) => r.ratingRaw!)
  if (!list.length) return 10
  const max = Math.max(...list)
  if (max > 10) return 100
  return max <= 5 && list.length >= 8 ? 5 : 10
}

let nr = 0
export function finish(source: string, raws: Raw[], ignored: ParseResult['ignored'] = [], prose = false, scale?: number): ParseResult {
  const merged = merge(raws)
  const guess = scale ?? guessScale(merged)
  const unsure = merged.some((r) => r.ratingRaw != null && !r.scale)
  const items = merged.map(({ ratingRaw, scale: own, ...r }) => ({
    ...r,
    key: `i${++nr}`,
    raw: r.raw ?? r.title,
    rating: r.rating ?? scaled(ratingRaw, own ?? guess),
  }))
  return { source, items, ignored, prose, scaleGuess: guess, rawRatings: unsure }
}

function looksLikeTable(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const sample = lines.slice(0, 12)
  const tabs = sample.filter((l) => l.includes('\t')).length
  return (tabs >= sample.length * 0.6 || /[;,|]/.test(sample[0] ?? '')) && sample.some((l) => l.split(/[\t;,|]/).some((c) => COLS.title.test(c.replace(/"/g, '').toLowerCase().trim())))
}

// Markdown-Tabellen im Text herauslösen
function splitTables(text: string): { tables: string[][][]; rest: string } {
  const tables: string[][][] = []
  let cur: string[][] = []
  const rest: string[] = []
  for (const l of text.split(/\r?\n/)) {
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const cells = l.trim().slice(1, -1).split('|').map((c) => c.trim())
      if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) cur.push(cells)
    } else {
      if (cur.length) tables.push(cur)
      cur = []
      rest.push(l)
    }
  }
  if (cur.length) tables.push(cur)
  return { tables, rest: rest.join('\n') }
}

export function parseDocs(docs: Doc[], scale?: number): ParseResult & { error?: string } {
  const raws: Raw[] = []
  const ignored: ParseResult['ignored'] = []
  const sources = new Map<string, number>()
  let prose = false
  let error: string | undefined
  const add = (source: string, list: Raw[]) => {
    sources.set(source, (sources.get(source) ?? 0) + list.length)
    raws.push(...list)
  }
  const letterboxd = docs.some((d) => /letterboxd uri/i.test(d.text.slice(0, 300)))
  const trakt = docs.filter((d) => d.kind === 'json').length > 2
  for (const d of docs) {
    const base = d.name.split('/').pop() ?? d.name
    // Letterboxd-ZIP: nur, was etwas über gesehene Filme sagt
    if (letterboxd && docs.length > 1 && !/(^|\/)(watched|ratings|diary|reviews|watchlist)\.csv$|likes\/films\.csv$/.test(d.name)) continue
    if (letterboxd && /(^|\/)(deleted|orphaned)\//.test(d.name)) continue
    if (trakt && /comment|profile|follow|friend|like|settings|collection|episode/i.test(base) && !/history|watched/i.test(base)) {
      if (!/ratings-(movies|shows|seasons)/.test(base)) continue
    }
    if (d.kind === 'json') {
      const r = fromJson(d.text, base)
      if (r && 'error' in r) error = r.error
      else if (r) add(r.source, r.raws)
      continue
    }
    if (d.kind === 'xml') {
      const r = fromMal(d.text)
      if (r) add('MyAnimeList', r)
      else error ??= `„${base}“ ist kein bekanntes XML-Format.`
      continue
    }
    if (d.kind === 'csv' || looksLikeTable(d.text)) {
      const t = fromTable(parseCsv(d.text), d.name)
      if (t) {
        if (t.source === 'Letterboxd' && /likes\//.test(d.name)) t.raws.forEach((r) => (r.favorite = true))
        add(t.source, t.raws)
        continue
      }
    }
    const { tables, rest } = splitTables(d.text)
    for (const tb of tables) {
      const t = fromTable(tb, base)
      if (t) add(t.source, t.raws)
    }
    const t = fromText(rest)
    // Dateiname als Zusammenhang („Filme.md“, „Gelesene Bücher.pdf“)
    const ty = typeOf(base.replace(/\.[a-z]+$/i, '').replace(/[_-]/g, ' '))
    if (ty) t.raws.forEach((r) => (r.type ??= ty))
    if (t.raws.length) add(docs.length === 1 && d.name === 'Text' ? 'Liste' : 'Liste', t.raws)
    ignored.push(...t.ignored)
    prose ||= t.prose
  }
  const main = [...sources.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Liste'
  return { ...finish(main, raws, ignored, prose, scale), error }
}
