// Live-Suche (F01): sucht schon beim Tippen über alle Quellen. Ein Klick
// auf einen Treffer öffnet direkt dessen Detailseite. Anime-Staffeln einer
// Reihe erscheinen als ein Treffer „Ganze Serie“ (Einzelstaffeln aufklappbar).

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import AddWorkModal from '../components/AddWorkModal'
import CollectionPick from '../components/CollectionPick'
import FranchisePick from '../components/FranchisePick'
import BrowseGrid from '../components/BrowseGrid'
import GenreFilter from '../components/GenreFilter'
import SeriesGrid from '../components/SeriesGrid'
import YearFilter from '../components/YearFilter'
import { BROWSE, browseState, loadNextPage } from '../lib/browse'
import { genreKey, genreLabel, genrePhrase, genresFit, genresFor, parseGenres, seriesFits, supportsAll, type Genre } from '../lib/genres'
import { anyYearFits, hasRange, parseRange, rangeKey, rangePhrase, yearFits, type YearRange } from '../lib/years'
import {
  bundleItems,
  compareRank,
  isBestCandidate,
  isContinuation,
  seriesNameKey,
  titleKeys,
  titleMatch,
  TYPE_RANK,
  type Bundled,
  type RankInfo,
} from '../lib/searchRank'
import GameSeriesPick from '../components/GameSeriesPick'
import BookSeriesPick from '../components/BookSeriesPick'
import { resolveBook, searchBookSeries, type BookSeriesHit } from '../lib/api/bookseries'
import { bookSeriesContainer, isMainVolume, seriesLabel } from '../lib/bookSeries'
import { fetchIgdbSeriesGames, searchIgdbSeries, type IgdbSeriesHit } from '../lib/api/proxied'
import { gameSeriesContainer, SERIES_SUCCESSORS } from '../lib/gameSeries'
import { Cover, Icon, TypeBadge } from '../components/ui'
import { getPopularIndex } from '../lib/api/anilist'
import { getPopular, POPULAR_LABEL, POPULAR_ROW, popularSections, type PopularCategory } from '../lib/popular'
import {
  CATEGORY_LABEL,
  CATEGORY_SOURCES,
  importWork,
  runSearch,
  type SearchCategory,
  type SourceState,
} from '../lib/search'
import { useAuth } from '../lib/auth'
import { collectionsForSearch, searchTmdbCollections, type TmdbCollection } from '../lib/api/tmdb'
import { importFilmCollection } from '../lib/collections'
import { franchiseContainer, franchiseFor, loadFranchise, type FranchiseFilm, type FranchiseTemplate } from '../lib/franchises'
import { groupSeries, importSeries, parentSeriesOf, type SeriesGroup } from '../lib/series'
import { useStore, useToasts } from '../lib/store'
import type { Work } from '../lib/types'
import { normTitle, withPreferredTitle } from '../lib/utils'

// Sender/Plattform (TVmaze) – unterscheidet gleichnamige Serien („Forever“ bei Netflix)
function platformOf(w: Work): string | undefined {
  return w.people?.find((p) => p.role === 'Plattform' || p.role === 'Sender')?.name
}

// Titel in der anderen Sprache („auch „The Proposal““)
function otherTitle(w: Work): string | undefined {
  const cur = normTitle(w.title)
  if (w.titleEn && normTitle(w.titleEn) !== cur) return w.titleEn
  if (w.titleDe && normTitle(w.titleDe) !== cur) return w.titleDe
  return undefined
}

// Reihen in der Trefferliste: mit anzeigen, nur Reihen oder ohne
type SeriesMode = 'mit' | 'nur' | 'ohne'
const MODE_KEY = 'medienradar-suche-reihen'
function readMode(param: string | null): SeriesMode {
  if (param === 'nur' || param === 'ohne') return param
  try {
    return localStorage.getItem(MODE_KEY) === 'ohne' ? 'ohne' : 'mit'
  } catch {
    return 'mit'
  }
}
// Kategorien, in denen es Reihen gibt (Film-, Spiele-, Buchreihen)
const SERIES_CATS: SearchCategory[] = ['alle', 'filme', 'spiele', 'buecher']

// Filmreihen über den Einzeltreffern – der Rest klappt ein
const SERIES_SHOWN = 3

// „ · 2005–2012“ – angekündigte Filme ohne Termin zählen nicht mit
function yearSpan(years: (number | undefined)[]): string {
  const ys = years.filter((y): y is number => !!y)
  if (!ys.length) return ''
  const a = Math.min(...ys)
  const b = Math.max(...ys)
  return a === b ? ` · ${a}` : ` · ${a}–${b}`
}

// Genres einheitlich auf Deutsch, ohne Doppelte („Comedy“ + „Komödie“);
// die gerade gefilterten zuerst
function shownGenres(gs: string[], n: number, wanted: Genre[]): string[] {
  const first = new Set(wanted.map((g) => g.label))
  return [...new Set(gs.map(genreLabel))].sort((a, b) => Number(first.has(b)) - Number(first.has(a))).slice(0, n)
}

const SOURCE_NAME: Record<string, string> = {
  tvmaze: 'TVmaze',
  tmdb: 'TMDB',
  jikan: 'MyAnimeList',
  anilist: 'AniList',
  mangaupdates: 'MangaUpdates',
  googlebooks: 'Google Books',
  openlibrary: 'Open Library',
  vndb: 'VNDB',
  igdb: 'IGDB',
  comicvine: 'Comic Vine',
  metron: 'Metron',
  animeschedule: 'AnimeSchedule',
  wikidata: 'Wikidata',
}

export default function SearchPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const titleLang = useStore((s) => s.profile.titleLang)
  const addToLibrary = useStore((s) => s.addToLibrary)
  const push = useToasts((s) => s.push)
  const isAdmin = useAuth((st) => st.isAdmin)

  const [query, setQuery] = useState(params.get('q') ?? '')
  const [category, setCategory] = useState<SearchCategory>(
    (params.get('kat') as SearchCategory) || 'alle',
  )
  // Erscheinungsjahr (?jahr=2015 oder ?jahr=2010-2019)
  const [range, setRange] = useState<YearRange>(() => parseRange(params.get('jahr')))
  const rk = rangeKey(range)
  const yearOn = hasRange(range)
  // Genres (?genre=action,komoedie) – wirksam sind die, die es in der Kategorie gibt
  const [genreKeys, setGenreKeys] = useState<string[]>(() => parseGenres(params.get('genre')))
  const genreOptions = useMemo(() => genresFor(category), [category])
  const genres = useMemo(() => genreOptions.filter((g) => genreKeys.includes(g.key)), [genreOptions, genreKeys])
  const gk = genreKey(genres)
  const genreOn = genres.length > 0
  const filterOn = yearOn || genreOn
  const filterPhrase = [genreOn ? genrePhrase(genres) : '', yearOn ? rangePhrase(range) : ''].filter(Boolean).join(' · ')
  const clearFilters = () => {
    setRange({})
    setGenreKeys([])
  }
  // Reihen: mit anzeigen | nur Reihen | ohne
  const [seriesMode, setSeriesMode] = useState<SeriesMode>(() => readMode(params.get('reihen')))
  const hasSeries = SERIES_CATS.includes(category)
  const mode: SeriesMode = hasSeries ? seriesMode : 'mit'
  function chooseMode(m: SeriesMode) {
    setSeriesMode(m)
    try {
      localStorage.setItem(MODE_KEY, m === 'ohne' ? 'ohne' : 'mit')
    } catch {
      /* egal */
    }
  }
  const [sources, setSources] = useState<Record<string, SourceState>>({})
  // „Gerade beliebt“ je Kategorie: Liste, 'loading' oder 'none' (nichts verfügbar)
  const [popular, setPopular] = useState<Partial<Record<PopularCategory, Work[] | 'loading' | 'none'>>>({})
  const [showManual, setShowManual] = useState(false)
  const cancelRef = useRef<(() => void) | null>(null)

  // Beliebtheits-Index vorladen (für Sofort-Treffer beim Tippen)
  useEffect(() => {
    void getPopularIndex().catch(() => undefined)
  }, [])

  // Vorschläge passend zur gewählten Kategorie laden
  const sections = popularSections(category)
  useEffect(() => {
    if (query.trim()) return
    for (const cat of popularSections(category)) {
      setPopular((prev) => (prev[cat] && prev[cat] !== 'none' ? prev : { ...prev, [cat]: 'loading' }))
      getPopular(cat)
        .then((works) => setPopular((prev) => ({ ...prev, [cat]: works.length ? works : 'none' })))
        .catch(() => setPopular((prev) => ({ ...prev, [cat]: 'none' })))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, !query.trim()])

  // Die Adresse wurde von außen geändert (KI-Fenster „Selbst suchen“, Link in der
  // Navigation …), während die Suche schon offen ist → übernehmen
  const written = useRef<{ s: string; at: number }[]>([])
  useEffect(() => {
    const now = params.toString()
    // selbst geschrieben (auch beim schnellen Tippen) → nichts zu tun
    const own = written.current
    if (!own.length || own.at(-1)!.s === now || own.some((w) => w.s === now && Date.now() - w.at < 1500)) return
    written.current = [{ s: now, at: Date.now() }]
    setQuery(params.get('q') ?? '')
    setCategory((params.get('kat') as SearchCategory) || 'alle')
    setRange(parseRange(params.get('jahr')))
    setGenreKeys(parseGenres(params.get('genre')))
    setSeriesMode(readMode(params.get('reihen')))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  // Stand in der Adresse merken (Zurück, Neuladen, Teilen)
  useEffect(() => {
    const q = query.trim()
    const next = new URLSearchParams()
    if (q) next.set('q', q)
    if (category !== 'alle') next.set('kat', category)
    if (rk) next.set('jahr', rk)
    if (genreKeys.length) next.set('genre', genreKeys.join(','))
    if (seriesMode === 'nur') next.set('reihen', 'nur')
    written.current = [...written.current.slice(-9), { s: next.toString(), at: Date.now() }]
    setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, category, rk, genreKeys.join(), seriesMode])

  // Debounced Live-Suche
  useEffect(() => {
    const q = query.trim()
    cancelRef.current?.()
    if (!q) {
      setSources({})
      return
    }
    const timer = setTimeout(() => {
      setSources({})
      cancelRef.current = runSearch(
        q,
        category,
        (state) => {
          setSources((prev) => ({ ...prev, [state.key]: state }))
        },
        { range, genres },
      )
    }, 280)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, category, rk, gk])

  // „Alle“ mit Jahres-/Genrefilter: je Kategorie die beliebtesten passenden Titel
  const [yearRows, setYearRows] = useState<Partial<Record<PopularCategory, Work[] | 'loading' | 'none'>>>({})
  useEffect(() => {
    if (query.trim() || category !== 'alle' || !filterOn || mode === 'nur') return
    const filter = { range, genres }
    let cancelled = false
    setYearRows({})
    for (const cat of popularSections('alle')) {
      // Genre gibt es in dieser Kategorie nicht (z. B. Krimi bei Spielen)
      if (!supportsAll(genres, cat)) {
        setYearRows((prev) => ({ ...prev, [cat]: 'none' }))
        continue
      }
      const have = browseState(cat, 'beliebt', filter)
      if (have.works.length >= POPULAR_ROW || (!have.hasMore && have.page > 0)) {
        setYearRows((prev) => ({ ...prev, [cat]: have.works.length ? have.works.slice(0, POPULAR_ROW) : 'none' }))
        continue
      }
      setYearRows((prev) => ({ ...prev, [cat]: 'loading' }))
      loadNextPage(cat, 'beliebt', filter)
        .then((st) => {
          if (!cancelled) setYearRows((prev) => ({ ...prev, [cat]: st.works.length ? st.works.slice(0, POPULAR_ROW) : 'none' }))
        })
        .catch(() => {
          if (!cancelled) setYearRows((prev) => ({ ...prev, [cat]: 'none' }))
        })
    }
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, !query.trim(), rk, gk, mode === 'nur'])

  // Ergebnisse aller Quellen zu einer Liste zusammenführen (Dubletten raus)
  const results = useMemo(() => {
    const seen = new Map<string, number>() // Schlüssel → Platz in `out`
    const out: Work[] = []
    for (const key of CATEGORY_SOURCES[category]) {
      for (const raw of sources[key]?.works ?? []) {
        // „Englische Titel bevorzugen“: „The Proposal“ statt „Selbst ist die Braut“
        const w = titleLang === 'en' ? withPreferredTitle(raw, 'en') : raw
        const k1 = `${w.external.source}:${w.external.id}`
        // Jahr gehört dazu: „Forever“ gibt es als Serie von 1996, 2014, 2018 und 2025
        const k2 = `${w.type}:${normTitle(w.title)}:${w.year ?? ''}`
        const at = seen.get(k1) ?? seen.get(k2)
        if (at !== undefined) {
          // Doppelt (z. B. aus „Beliebt“ und AniList): Bekanntheit und Genres mitnehmen
          const x = out[at]!
          const more = w.genres.filter((g) => !x.genres.includes(g))
          if ((w.fame ?? 0) > (x.fame ?? 0) || more.length)
            out[at] = { ...x, fame: Math.max(w.fame ?? 0, x.fame ?? 0), genres: [...x.genres, ...more] }
          continue
        }
        seen.set(k1, out.length)
        seen.set(k2, out.length)
        out.push(w)
      }
    }
    return out
  }, [sources, category, titleLang])

  // Jahresfilter: nur Treffer aus dem gewählten Zeitraum (ohne Jahresangabe fällt raus)
  const yearResults = useMemo(() => (yearOn ? results.filter((w) => yearFits(w.year, range)) : results), [results, rk])
  const hiddenByYear = results.length - yearResults.length

  // Staffeln einer Anime-Reihe zu „Ganze Serie“ bündeln
  const items = useMemo(() => groupSeries(yearResults, sources.tvmaze?.works ?? []), [yearResults, sources])
  // Gleiche Werke aus mehreren Quellen als ein Treffer („auch bei TMDB“)
  const allBundled = useMemo(() => bundleItems(items), [items])
  // Genrefilter: erst nach dem Bündeln, damit die Angaben aller Quellen zählen
  const bundled = useMemo(() => (genreOn ? allBundled.filter((b) => genresFit(b.genreNames, genres)) : allBundled), [allBundled, gk])
  const hiddenByGenre = allBundled.length - bundled.length

  // Spoilerschutz: Beschreibungen von Fortsetzungen erst auf Wunsch zeigen
  // (im strengen Profil ohne „Handlungsdetails zeigen“ alle Beschreibungen)
  const spoiler = useStore((s) => s.spoilerProfile)
  const strictSpoiler = spoiler.mode === 'streng' && !spoiler.showPlotDetails
  const sequelKeys = useMemo(
    () => new Set(yearResults.filter((w) => isContinuation(w, yearResults)).map((w) => `${w.external.source}:${w.external.id}`)),
    [yearResults],
  )
  const [revealed, setRevealed] = useState<Set<string>>(new Set())
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  const [busyGroup, setBusyGroup] = useState<string | null>(null)

  // Filmreihen (TMDB-Collections), z. B. „John Wick Filmreihe“ – als ein Treffer
  const [filmSeries, setFilmSeries] = useState<TmdbCollection[]>([])
  const [busySeries, setBusySeries] = useState<number | null>(null)
  const [allSeries, setAllSeries] = useState(false)
  const [pickSeries, setPickSeries] = useState<TmdbCollection | null>(null)
  // Mit Jahresfilter: Reihen, in denen mindestens ein Film aus dem Zeitraum ist
  // und (Genre) mindestens die Hälfte der Filme passt
  const shownFilmSeries = filmSeries.filter((c) => anyYearFits(c.parts.map((p) => p.year), range) && seriesFits(c.parts, genres))
  // Reihen auch über die gefundenen Filme finden: „batman“ liefert u. a.
  // Batman Begins → „The Dark Knight Filmreihe“ (per Name stünde sie ganz hinten)
  const tmdbState = sources.tmdb
  const filmIdsKey = useMemo(() => {
    if (!tmdbState || tmdbState.loading) return null // Filmsuche läuft noch
    return tmdbState.works
      .filter((w) => w.type === 'film')
      .map((w) => (w.external.id ?? '').match(/^movie_(\d+)$/)?.[1])
      .filter((x): x is string => !!x)
      .slice(0, mode === 'nur' ? 20 : 5)
      .join(',')
  }, [tmdbState, mode === 'nur'])
  // Wie viele Reihen-Suchen laufen noch? („Nur Reihen“ zeigt sonst zu früh „nichts“)
  const [filmDone, setFilmDone] = useState(false)
  const wantFilmSeries = mode !== 'ohne' && (category === 'alle' || category === 'filme') && query.trim().length >= 3
  useEffect(() => {
    setFilmSeries([])
    setAllSeries(false)
  }, [query, category])
  useEffect(() => {
    const q = query.trim()
    setFilmDone(false)
    if (!wantFilmSeries || filmIdsKey === null) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        // Per Name nur Reihen, deren Name alle Suchwörter enthält – sonst landet bei
        // „Breaking Bad“ die „Bad News Bears“-Reihe ganz oben (Reihen der gefundenen
        // Filme kommen unten über die Film-IDs ohnehin dazu)
        const words = normTitle(q).split(' ').filter((w) => w.length > 1)
        const fits = (name: string) => {
          const n = normTitle(name.replace(/\b(filmreihe|collection|reihe)\b/gi, ''))
          return words.every((w) => n.includes(w)) || (n.length > 3 && normTitle(q).includes(n))
        }
        const hits = (await searchTmdbCollections(q).catch(() => [])).filter((h) => fits(h.name)).slice(0, mode === 'nur' ? 12 : 2)
        const movieIds = filmIdsKey ? filmIdsKey.split(',').map(Number) : []
        const list = await collectionsForSearch(movieIds, hits.map((h) => h.id), mode === 'nur')
        // Nur Reihen, deren Name passt oder bei denen ein Film den Suchbegriff als
        // Ganzes enthält („Batman Begins“ für „batman“ – aber nicht „The Bad News
        // Bears in Breaking Training“ für „breaking bad“)
        const phrase = normTitle(q)
        const partFits = (c: TmdbCollection) =>
          c.parts.some((w) =>
            [w.title, w.titleDe, w.titleEn, ...(w.altTitles ?? [])].some((t) => !!t && normTitle(t).includes(phrase)),
          )
        if (!cancelled) setFilmSeries(list.filter((c) => c.parts.length > 1 && (fits(c.name) || partFits(c))))
      } catch {
        /* TMDB nicht erreichbar – dann eben ohne Filmreihen */
      }
      if (!cancelled) setFilmDone(true)
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, category, filmIdsKey, mode])

  // Franchise-Vorlage: „marvel“ / „mcu“ / „infinity saga“ → Marvel Cinematic
  // Universe mit Phase 1–6 (TMDB führt es nicht als eine Filmreihe)
  const franchise = mode !== 'ohne' && (category === 'alle' || category === 'filme') ? franchiseFor(query) : undefined
  const [franchiseFilms, setFranchiseFilms] = useState<FranchiseFilm[] | null>(null)
  const [franchiseDone, setFranchiseDone] = useState(false)
  const [pickFranchise, setPickFranchise] = useState<FranchiseTemplate | null>(null)
  useEffect(() => {
    setFranchiseFilms(null)
    setFranchiseDone(false)
    if (!franchise) return
    let cancelled = false
    const timer = setTimeout(() => {
      loadFranchise(franchise)
        .then((f) => !cancelled && setFranchiseFilms(f))
        .catch(() => undefined)
        .finally(() => !cancelled && setFranchiseDone(true))
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [franchise?.id])

  // Spielereihen (IGDB): „fifa“ → Reihe „FIFA“ als ein Eintrag
  const [gameSeries, setGameSeries] = useState<(IgdbSeriesHit & { games: Work[] })[]>([])
  const [gameDone, setGameDone] = useState(false)
  const wantGameSeries = mode !== 'ohne' && (category === 'alle' || category === 'spiele') && query.trim().length >= 3
  const [pickGameSeries, setPickGameSeries] = useState<IgdbSeriesHit | null>(null)
  useEffect(() => {
    setGameSeries([])
    setGameDone(false)
    const q = query.trim()
    if (!wantGameSeries) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const hits = await searchIgdbSeries(q)
        const nq = normTitle(q)
        const fitting = hits
          .filter((h) => {
            const n = normTitle(h.name)
            return n.length >= 3 && (nq.includes(n) || n.includes(nq))
          })
          // sonst nur die beste; „Nur Reihen“ zeigt mehrere (nacheinander geladen)
          .slice(0, mode === 'nur' ? 6 : 1)
        for (const h of fitting) {
          if (cancelled) return
          const games = await fetchIgdbSeriesGames(h)
          if (!cancelled && games.length >= 3) setGameSeries((l) => [...l, { ...h, games }])
        }
      } catch {
        /* IGDB nicht erreichbar – dann eben ohne Spielereihe */
      }
      if (!cancelled) setGameDone(true)
    }, 450)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, category, mode])

  // Buchreihen (Wikidata): „harry potter“ → Romanreihe mit Band 1–7
  const [bookSeries, setBookSeries] = useState<(BookSeriesHit & { cover?: string })[]>([])
  const [bookDone, setBookDone] = useState(false)
  const wantBookSeries = mode !== 'ohne' && (category === 'alle' || category === 'buecher') && query.trim().length >= 3
  const [pickBookSeries, setPickBookSeries] = useState<BookSeriesHit | null>(null)
  useEffect(() => {
    setBookSeries([])
    setBookDone(false)
    const q = query.trim()
    if (!wantBookSeries) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const hits = await searchBookSeries(q)
        // Nur Reihen mit nummerierten Bänden (keine losen Sammlungen)
        const list = hits.filter((h) => h.books.filter(isMainVolume).length >= 2).slice(0, mode === 'nur' ? 5 : 1)
        if (cancelled) return
        setBookSeries(list)
        setBookDone(true)
        for (const h of list) {
          const first = h.books.find(isMainVolume) ?? h.books[0]
          if (!first || cancelled) continue
          const info = await resolveBook(first).catch(() => null)
          if (!cancelled && info?.image) setBookSeries((l) => l.map((x) => (x.qid === h.qid ? { ...x, cover: info.image } : x)))
        }
      } catch {
        /* Wikidata nicht erreichbar – dann eben ohne Buchreihe */
      }
      if (!cancelled) setBookDone(true)
    }, 500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, category, mode])
  const seriesLoading =
    (wantFilmSeries && !filmDone) || (wantGameSeries && !gameDone) || (wantBookSeries && !bookDone) || (!!franchise && !franchiseDone)

  function filmSeriesInLibrary(c: TmdbCollection): string | undefined {
    const match = Object.values(works).find(
      (w) => w.isCollection && w.external.source === 'tmdb' && w.external.id === `collection_${c.id}` && entries[w.id],
    )
    return match?.id
  }

  async function addFilmSeries(c: TmdbCollection, status: 'abgeschlossen' | 'geplant' | 'oeffnen') {
    if (busySeries) return
    setBusySeries(c.id)
    try {
      const r = await importFilmCollection(c.id, status === 'oeffnen' ? undefined : status)
      if (status === 'oeffnen') navigate(`/werk/${r.workId}`)
      else
        push(
          `„${r.name}“ ${status === 'abgeschlossen' ? 'als gesehen eingetragen' : 'gemerkt'} – ${r.parts} Filme als ein Eintrag`,
          true,
        )
    } catch {
      push('Die Filmreihe konnte nicht geladen werden – bitte gleich noch einmal versuchen')
    } finally {
      setBusySeries(null)
    }
  }

  const anyLoading = Object.values(sources).some((s) => s.loading)

  // Ist das Werk schon in deiner Bibliothek? `under`: Es steht dort unter einem
  // anderen Werk (Ableger, Teil einer Reihe, angehängtes Extra) – z. B. Neagley
  // unter Reacher
  function libraryInfo(w: Work): { id: string; under?: { id: string; title: string } } | undefined {
    const match = Object.values(works).find(
      (x) =>
        (x.external.source === w.external.source && x.external.id === w.external.id) ||
        // zusammengefasste Edition (Pokémon Weiß steckt in „Pokémon Schwarz / Weiß“)
        !!x.editions?.some((e) => e.external.source === w.external.source && e.external.id === w.external.id) ||
        (x.type === w.type &&
          // auch über andere Titel („The Proposal“ ↔ „Selbst ist die Braut“)
          [x.title, x.titleDe, x.titleEn, ...(x.altTitles ?? [])]
            .filter((t): t is string => !!t)
            .some((t) => normTitle(t) === normTitle(w.title)) &&
          (!x.year || !w.year || Math.abs(x.year - w.year) <= 1)),
    )
    if (!match) return undefined
    const e = entries[match.id]
    if (e) {
      const p = e.parentWorkId && entries[e.parentWorkId] ? works[e.parentWorkId] : undefined
      return { id: match.id, under: p ? { id: p.id, title: p.title } : undefined }
    }
    // Als Film/OVA einer Serie zugeordnet → zählt über die Serie als vorhanden
    const parent = parentSeriesOf(match.id, works)
    return parent && entries[parent.id] ? { id: parent.id, under: { id: parent.id, title: parent.title } } : undefined
  }

  function libraryId(w: Work): string | undefined {
    return libraryInfo(w)?.id
  }

  function open(w: Work) {
    const id = importWork(w)
    navigate(`/werk/${id}`)
  }

  function seriesInLibrary(g: SeriesGroup): string | undefined {
    const t = normTitle(g.title)
    const match = Object.values(works).find((x) => x.type === 'anime' && normTitle(x.title) === t && entries[x.id])
    return match?.id
  }

  async function openSeries(g: SeriesGroup, add?: 'geplant' | 'abgeschlossen') {
    if (busyGroup) return
    setBusyGroup(g.key)
    try {
      const { workId, seasons } = await importSeries(g)
      if (add) {
        addToLibrary(useStore.getState().works[workId]!, add)
        push(
          `„${g.title}“ ${add === 'geplant' ? 'als geplant hinzugefügt' : 'als gesehen eingetragen'}` +
            (seasons > 1 ? ` – ${seasons} Staffeln, deinen Umfang wählst du auf der Werkseite` : ''),
          true,
        )
      } else {
        navigate(`/werk/${workId}`)
      }
    } catch {
      push('Die Staffeln konnten nicht geladen werden – bitte gleich noch einmal versuchen')
    } finally {
      setBusyGroup(null)
    }
  }

  function quickAdd(w: Work, status: 'geplant' | 'abgeschlossen') {
    const id = importWork(w)
    addToLibrary(useStore.getState().works[id] ?? w, status)
    const done =
      w.type === 'spiel'
        ? 'gespielt'
        : w.type === 'film' || w.type === 'serie' || w.type === 'anime'
          ? 'gesehen'
          : 'gelesen'
    const more = w.type === 'serie' || w.type === 'anime' ? 'Staffeln und Bewertung' : 'Bewertung'
    push(
      status === 'geplant'
        ? `„${w.title}“ als geplant hinzugefügt`
        : `„${w.title}“ als ${done} eingetragen – ${more} auf der Werkseite`,
      true,
    )
  }

  const showSuggestions = !query.trim()

  // Bewusst aus einer Filmreihe weggelassen (z. B. Matrix 4) → Reihe
  function excludedFrom(w: Work): { id: string; title: string } | undefined {
    if (w.external.source !== 'tmdb' || !w.external.id) return undefined
    const e = Object.values(entries).find((x) => x.excludedParts?.some((p) => p.key === w.external.id))
    return e && works[e.workId] ? { id: e.workId, title: works[e.workId]!.title } : undefined
  }

  function renderRow(w: Work, alsoIn?: string[]) {
    const info = libraryInfo(w)
    const inLib = info?.id
    const left = inLib ? undefined : excludedFrom(w)
    return (
      <div
        key={`${w.external.source}:${w.external.id}`}
        className="work-card result"
        role="link"
        tabIndex={0}
        onClick={() => open(w)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') open(w)
        }}
      >
        <Cover title={w.title} image={w.image} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row between result-top">
            <strong style={{ fontSize: 14.5 }}>{w.title}</strong>
            {inLib ? (
              <span className="badge green" style={{ flexShrink: 0 }}>
                <Icon name="check" size={12} /> In Bibliothek
              </span>
            ) : left ? (
              <Link
                className="badge outline"
                style={{ flexShrink: 0 }}
                to={`/werk/${left.id}`}
                title={`In „${left.title}“ bewusst weggelassen – dort kannst du ihn wieder dazunehmen`}
                onClick={(e) => e.stopPropagation()}
              >
                Weggelassen
              </Link>
            ) : (
              <span className="row result-actions">
                <button
                  className="btn xs"
                  title="Schon gesehen/gelesen/gespielt – direkt als abgeschlossen eintragen"
                  onClick={(e) => {
                    e.stopPropagation()
                    quickAdd(w, 'abgeschlossen')
                  }}
                >
                  <Icon name="check" size={12} /> Kenne ich
                </button>
                <button
                  className="btn xs primary"
                  onClick={(e) => {
                    e.stopPropagation()
                    quickAdd(w, 'geplant')
                  }}
                >
                  <Icon name="plus" size={12} /> Merken
                </button>
              </span>
            )}
          </div>
          {otherTitle(w) && (
            <div className="faint" style={{ fontSize: 12.5, marginTop: 1 }}>
              auch „{otherTitle(w)}“
            </div>
          )}
          {info?.under && (
            <Link
              className="via-note"
              to={`/werk/${info.under.id}`}
              title="Steht in deiner Bibliothek unter diesem Werk – ohne eigene Kachel"
              onClick={(e) => e.stopPropagation()}
            >
              <Icon name="layers" size={12} /> Bei dir unter „{info.under.title}“
            </Link>
          )}
          <div className="row" style={{ gap: 6, marginTop: 4 }}>
            <TypeBadge type={w.type} />
            {w.year && <span className="faint">{w.year}</span>}
            {platformOf(w) && <span className="badge outline">{platformOf(w)}</span>}
            {shownGenres(w.genres, 3, genres).map((g) => (
              <span key={g} className="badge outline">{g}</span>
            ))}
            <span className="faint">
              · {[w.external.source, ...(alsoIn ?? [])].map((x) => SOURCE_NAME[x] ?? x).join(' + ')}
            </span>
          </div>
          {w.description &&
            (() => {
              const k = `${w.external.source}:${w.external.id}`
              const hide =
                spoiler.mode !== 'offen' && (strictSpoiler || sequelKeys.has(k)) && !revealed.has(k)
              if (!hide) return <p className="muted clamp-2" style={{ marginTop: 6 }}>{w.description}</p>
              return (
                <p className="faint spoiler-line" style={{ marginTop: 6 }}>
                  <Icon name="eyeOff" size={12} />{' '}
                  {strictSpoiler ? 'Beschreibung verborgen (Spoilerprofil „Streng“)' : 'Späterer Teil der Reihe – Beschreibung verborgen, damit nichts vorweggenommen wird'}
                  {' · '}
                  <button
                    className="link-btn"
                    onClick={(e) => {
                      e.stopPropagation()
                      setRevealed((r) => new Set(r).add(k))
                    }}
                  >
                    Beschreibung anzeigen
                  </button>
                </p>
              )
            })()}
        </div>
      </div>
    )
  }



  // ─── Ergebnisblöcke (Reihen, Serien, Einzeltreffer) ───

  const renderBookSeries = (bs: BookSeriesHit & { cover?: string }) => {
            const main = bs.books.filter(isMainVolume)
            const extra = bs.books.length - main.length
            const inLib = bookSeriesContainer(bs.qid)
            const years = main.map((b) => b.year).filter((y): y is number => !!y)
            const author = bs.books.find((b) => b.author)?.author
            const lang = titleLang ?? 'de'
            return (
              <div key={`buchreihe:${bs.qid}`} className="series-result">
                <div className="work-card result series">
                  <Cover title={seriesLabel(bs, lang)} image={bs.cover} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row between result-top">
                      <strong style={{ fontSize: 14.5 }}>{seriesLabel(bs, lang)}</strong>
                      {inLib ? (
                        <Link className="badge green" to={`/werk/${inLib}`} style={{ flexShrink: 0 }}>
                          <Icon name="check" size={12} /> In Bibliothek
                        </Link>
                      ) : (
                        <button className="btn xs primary" style={{ flexShrink: 0 }} onClick={() => setPickBookSeries(bs)}>
                          <Icon name="plus" size={12} /> Auswählen …
                        </button>
                      )}
                    </div>
                    <div className="row" style={{ gap: 6, marginTop: 4 }}>
                      <span className="badge accent">
                        <Icon name="layers" size={11} /> Buchreihe
                      </span>
                      <span className="faint">
                        {main.length} Bände
                        {years.length
                          ? years.length === main.length
                            ? ` · ${Math.min(...years)}–${Math.max(...years)}`
                            : ` · ab ${Math.min(...years)}`
                          : ''}
                        {author ? ` · ${author}` : ''}
                        {extra ? ` · ${extra} Zusatzbände optional` : ''}
                      </span>
                    </div>
                    <p className="muted clamp-2" style={{ marginTop: 6 }}>
                      {main.map((b) => (lang === 'en' ? b.titleEn ?? b.titleDe : b.titleDe ?? b.titleEn)).join(' · ')}
                    </p>
                    <p className="faint" style={{ marginTop: 4 }}>
                      Als ein Eintrag – jedes Buch behält eigenen Status und eigene Bewertung.
                    </p>
                  </div>
                </div>
              </div>
            )
          }

  const renderGameSeries = (gs: IgdbSeriesHit & { games: Work[] }) => {
            const g = gs.games
            const inLib = gameSeriesContainer([gs.key])
            const thisYear = new Date().getFullYear()
            const cover = [...g].reverse().find((x) => x.image && x.year && x.year <= thisYear)?.image ?? g.find((x) => x.image)?.image
            const years = g.map((x) => x.year).filter((y): y is number => !!y)
            const succ = SERIES_SUCCESSORS[gs.key]?.[0]
            return (
              <div key={`spielreihe:${gs.key}`} className="series-result">
                <div className="work-card result series">
                  <Cover title={gs.name} image={cover} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row between result-top">
                      <strong style={{ fontSize: 14.5 }}>{gs.name}</strong>
                      {inLib ? (
                        <Link className="badge green" to={`/werk/${inLib}`} style={{ flexShrink: 0 }}>
                          <Icon name="check" size={12} /> In Bibliothek
                        </Link>
                      ) : (
                        <button className="btn xs primary" style={{ flexShrink: 0 }} onClick={() => setPickGameSeries(gs)}>
                          <Icon name="plus" size={12} /> Als Reihe aufnehmen …
                        </button>
                      )}
                    </div>
                    <div className="row" style={{ gap: 6, marginTop: 4 }}>
                      <span className="badge accent">
                        <Icon name="layers" size={11} /> Spielereihe
                      </span>
                      <span className="faint">
                        {g.length} Hauptspiele{years.length ? ` · ${Math.min(...years)}–${Math.max(...years)}` : ''}
                      </span>
                    </div>
                    <p className="muted clamp-2" style={{ marginTop: 6 }}>
                      {[...g].reverse().slice(0, 5).map((x) => x.title).join(' · ')} …
                    </p>
                    <p className="faint" style={{ marginTop: 4 }}>
                      Die ganze Reihe als ein Eintrag – einzelne Teile musst du nicht angeben.
                      {succ ? ` Fortsetzung „${succ.name}“ (${succ.note}) kannst du im nächsten Schritt dazunehmen.` : ''}
                    </p>
                  </div>
                </div>
              </div>
            )
          }

  const renderFranchise = () => {
    if (!franchise || !franchiseFilms) return null
            const t = franchise
            const films = franchiseFilms.filter((f) => !f.special)
            const inLib = franchiseContainer(t)
            const cover = franchiseFilms.find((f) => f.key === 'movie_299534')?.work.image ?? films[0]?.work.image
            const years = films.map((f) => f.work.year).filter((y): y is number => !!y)
            return (
              <div key={`franchise:${t.id}`} className="series-result">
                <div className="work-card result series">
                  <Cover title={t.name} image={cover} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row between result-top">
                      <strong style={{ fontSize: 14.5 }}>{t.name}</strong>
                      <span className="row result-actions">
                        {inLib && (
                          <Link className="badge green" to={`/werk/${inLib}`}>
                            <Icon name="check" size={12} /> In Bibliothek
                          </Link>
                        )}
                        <button className={`btn xs${inLib ? '' : ' primary'}`} onClick={() => setPickFranchise(t)}>
                          {inLib ? 'Weitere wählen …' : 'Auswählen …'}
                        </button>
                      </span>
                    </div>
                    <div className="row" style={{ gap: 6, marginTop: 4 }}>
                      <span className="badge accent">
                        <Icon name="layers" size={11} /> Filmuniversum
                      </span>
                      <span className="faint">
                        {films.length} Filme · {t.phases.filter((p) => p.label.startsWith('Phase')).length} Phasen
                        {years.length ? ` · ${Math.min(...years)}–${Math.max(...years)}` : ''}
                      </span>
                    </div>
                    <p className="muted" style={{ marginTop: 6 }}>
                      {t.sagas
                        .map((sg) => `${sg.label} (${sg.phases[0]}–${sg.phases[sg.phases.length - 1]!.replace('Phase ', '')}): ${films.filter((f) => sg.phases.includes(f.phase)).length} Filme`)
                        .join(' · ')}
                    </p>
                    <p className="faint" style={{ marginTop: 4 }}>
                      Ganze Sagas, Phasen oder einzelne Filme wählen – wird ein Eintrag, jeder Film behält
                      eigenen Status und eigene Bewertung.
                    </p>
                  </div>
                </div>
              </div>
            )
          }

  const renderFilmSeries = (c: TmdbCollection) => {
            const inLib = filmSeriesInLibrary(c)
            const busy = busySeries === c.id
            return (
              <div key={`reihe:${c.id}`} className="series-result">
                <div className="work-card result series" aria-busy={busy}>
                  <Cover title={c.name} image={c.image} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row between result-top">
                      <strong style={{ fontSize: 14.5 }}>{c.name}</strong>
                      {busy ? (
                        <span className="row" style={{ gap: 6, flexShrink: 0 }}>
                          <span className="spinner" /> <span className="faint">Lädt die Filme …</span>
                        </span>
                      ) : inLib ? (
                        <Link className="badge green" to={`/werk/${inLib}`} style={{ flexShrink: 0 }}>
                          <Icon name="check" size={12} /> In Bibliothek
                        </Link>
                      ) : (
                        <span className="row result-actions">
                          <button
                            className="btn xs ghost"
                            title="Nur bestimmte Filme übernehmen – z. B. nur die mit Daniel Craig"
                            onClick={() => setPickSeries(c)}
                          >
                            Auswählen …
                          </button>
                          <button
                            className="btn xs"
                            title="Alle erschienenen Filme schon gesehen – als ein Eintrag"
                            onClick={() => void addFilmSeries(c, 'abgeschlossen')}
                          >
                            <Icon name="check" size={12} /> Kenne ich
                          </button>
                          <button className="btn xs primary" onClick={() => void addFilmSeries(c, 'geplant')}>
                            <Icon name="plus" size={12} /> Merken
                          </button>
                        </span>
                      )}
                    </div>
                    <div className="row" style={{ gap: 6, marginTop: 4 }}>
                      <span className="badge accent">
                        <Icon name="layers" size={11} /> Filmreihe
                      </span>
                      <span className="faint">
                        {c.parts.length} Filme
                        {yearSpan(c.parts.map((p) => p.year))}
                        {c.directors?.length
                          ? ` · Regie: ${c.directors.slice(0, 2).join(', ')}${c.directors.length > 2 ? ' u. a.' : ''}`
                          : ''}
                      </span>
                    </div>
                    <p className="muted clamp-2" style={{ marginTop: 6 }}>
                      {c.parts.map((p) => p.title).join(' · ')}
                    </p>
                    <p className="faint" style={{ marginTop: 4 }}>
                      Als ein Eintrag – jeder Film behält eigenen Status und eigene Bewertung.
                    </p>
                  </div>
                </div>
              </div>
            )
          }

  const renderItem = (item: Bundled) => {
            if (item.kind === 'series') {
              const g = item.group
              const inLib = seriesInLibrary(g)
              const busy = busyGroup === g.key
              const expanded = !!openGroups[g.key]
              return (
                <div key={`series:${g.key}`} className="series-result">
                  <div
                    className="work-card result series"
                    role="link"
                    tabIndex={0}
                    aria-busy={busy}
                    onClick={() => void openSeries(g)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void openSeries(g)
                    }}
                  >
                    <Cover title={g.title} image={g.image} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="row between result-top">
                        <strong style={{ fontSize: 14.5 }}>{g.title}</strong>
                        {busy ? (
                          <span className="row" style={{ gap: 6, flexShrink: 0 }}>
                            <span className="spinner" /> <span className="faint">Lädt alle Staffeln …</span>
                          </span>
                        ) : inLib ? (
                          <span className="badge green" style={{ flexShrink: 0 }}>
                            <Icon name="check" size={12} /> In Bibliothek
                          </span>
                        ) : (
                          <span className="row result-actions">
                            <button
                              className="btn xs"
                              title="Schon gesehen – die ganze Serie als abgeschlossen eintragen"
                              onClick={(e) => {
                                e.stopPropagation()
                                void openSeries(g, 'abgeschlossen')
                              }}
                            >
                              <Icon name="check" size={12} /> Kenne ich
                            </button>
                            <button
                              className="btn xs primary"
                              onClick={(e) => {
                                e.stopPropagation()
                                void openSeries(g, 'geplant')
                              }}
                            >
                              <Icon name="plus" size={12} /> Merken
                            </button>
                          </span>
                        )}
                      </div>
                      <div className="row" style={{ gap: 6, marginTop: 4 }}>
                        <span className="badge accent">
                          <Icon name="layers" size={11} /> Ganze Serie
                        </span>
                        <TypeBadge type="anime" />
                        {item.alsoIn?.length ? (
                          <span className="faint">auch bei {item.alsoIn.map((x) => SOURCE_NAME[x] ?? x).join(', ')}</span>
                        ) : null}
                        {g.year && <span className="faint">ab {g.year}</span>}
                        {shownGenres(g.genres, 2, genres).map((x) => (
                          <span key={x} className="badge outline">{x}</span>
                        ))}
                      </div>
                      <p className="muted" style={{ marginTop: 6 }}>
                        Alle Staffeln in einem Werk – welche davon zu deiner Bibliothek gehören,
                        wählst du danach unter „Dein Umfang“.
                      </p>
                    </div>
                  </div>
                  <button
                    className="series-toggle"
                    onClick={() => setOpenGroups((o) => ({ ...o, [g.key]: !expanded }))}
                    aria-expanded={expanded}
                  >
                    {expanded ? '▾' : '▸'} Einzelne Staffeln & Specials ({g.parts.length})
                  </button>
                  {expanded && (
                    <div className="stack series-parts">
                      {g.parts.map((w) => renderRow(w))}
                    </div>
                  )}
                </div>
              )
            }
            return renderRow(item.work, item.alsoIn)
          }

  // ─── Reihenfolge: Bester Treffer, weitere Werke im Universum, weitere Treffer ───
  type Block = {
    key: string
    kind: 'book' | 'game' | 'franchise' | 'film' | 'item'
    info: RankInfo
    film?: TmdbCollection
    game?: IgdbSeriesHit & { games: Work[] }
    book?: BookSeriesHit & { cover?: string }
    item?: Bundled
  }
  const minYear = (ys: (number | undefined)[]) => {
    const list = ys.filter((y): y is number => !!y)
    return list.length ? Math.min(...list) : undefined
  }
  const maxFame = (ws: (Work | undefined)[]) => Math.max(0, ...ws.map((w) => w?.fame ?? 0))
  const blocks: Block[] = []
  // Wikidata nennt keine Genres → über die gefundenen Bücher der Reihe
  const bookFits = (bs: BookSeriesHit) =>
    !genreOn ||
    results.some(
      (w) =>
        w.type === 'buch' &&
        genresFit(w.genres, genres) &&
        bs.books.some((b) => (b.olid && w.external.id?.endsWith(b.olid)) || [b.titleDe, b.titleEn].some((t) => t && normTitle(t) === normTitle(w.title))),
    )
  for (const bs of bookSeries) {
    if (!anyYearFits(bs.books.filter(isMainVolume).map((b) => b.year), range) || !bookFits(bs)) continue
    blocks.push({
      key: `buchreihe:${bs.qid}`,
      kind: 'book',
      book: bs,
      info: {
        match: titleMatch(query, [seriesNameKey(seriesLabel(bs, 'de')), seriesNameKey(seriesLabel(bs, 'en'))]),
        fame: 0,
        rank: TYPE_RANK.bookSeries!,
        year: minYear(bs.books.filter(isMainVolume).map((b) => b.year)),
      },
    })
  }
  for (const gs of gameSeries) {
    if (!anyYearFits(gs.games.map((x) => x.year), range) || !seriesFits(gs.games, genres)) continue
    blocks.push({
      key: `spielreihe:${gs.key}`,
      kind: 'game',
      game: gs,
      info: {
        match: titleMatch(query, [seriesNameKey(gs.name)]),
        fame: maxFame(gs.games),
        rank: TYPE_RANK.gameSeries!,
        year: minYear(gs.games.map((x) => x.year)),
      },
    })
  }
  if (franchise && franchiseFilms && anyYearFits(franchiseFilms.map((f) => f.work.year), range) && seriesFits(franchiseFilms.map((f) => f.work), genres)) {
    // Die Vorlage passt schon zur Eingabe („marvel“, „mcu“ …)
    blocks.push({
      key: `franchise:${franchise.id}`,
      kind: 'franchise',
      info: { match: 3, fame: 3, rank: TYPE_RANK.franchise!, year: minYear(franchiseFilms.map((f) => f.work.year)) },
    })
  }
  for (const c of mode === 'ohne' ? [] : shownFilmSeries) {
    blocks.push({
      key: `reihe:${c.id}`,
      kind: 'film',
      film: c,
      info: {
        match: titleMatch(query, [seriesNameKey(c.name)]),
        fame: maxFame(c.parts),
        rank: TYPE_RANK.filmSeries!,
        year: minYear(c.parts.map((p) => p.year)),
      },
    })
  }
  for (const b of mode === 'nur' ? [] : bundled) {
    if (b.kind === 'series') {
      const g = b.group
      blocks.push({
        key: `series:${g.key}`,
        kind: 'item',
        item: b,
        info: {
          match: titleMatch(query, [normTitle(g.title), ...titleKeys(g.root)]),
          fame: maxFame([...g.parts, g.tvmaze]),
          rank: TYPE_RANK.animeSeries!,
          year: g.year,
        },
      })
    } else {
      const w = b.work
      blocks.push({
        key: `${w.external.source}:${w.external.id}`,
        kind: 'item',
        item: b,
        info: {
          match: titleMatch(query, titleKeys(w)),
          // Noch nicht erschienen (z. B. angekündigte Serie) zählt nicht als bekannt
          fame:
            w.releaseStatus === 'angekuendigt' || w.releaseStatus === 'produktion' || (w.year ?? 0) > new Date().getFullYear()
              ? 0
              : w.fame ?? 0,
          rank: TYPE_RANK[w.type] ?? 1,
          year: w.year,
        },
      })
    }
  }
  // Bester Treffer: nur, wenn der Titel wirklich passt (genau oder „beginnt mit“)
  const best = (() => {
    if (query.trim().length < 3 || blocks.length < 2 || mode === 'nur') return undefined
    const top = [...blocks].sort((a, b) => compareRank(a.info, b.info))[0]
    return top && isBestCandidate(top.info) ? top : undefined
  })()
  const renderBlock = (b: Block) =>
    b.kind === 'book'
      ? renderBookSeries(b.book!)
      : b.kind === 'game'
        ? renderGameSeries(b.game!)
        : b.kind === 'franchise'
          ? renderFranchise()
          : b.kind === 'film'
            ? renderFilmSeries(b.film!)
            : renderItem(b.item!)
  const restSeries = blocks.filter((b) => b.kind !== 'item' && b !== best)
  const restFilms = restSeries.filter((b) => b.kind === 'film')
  const restOtherSeries = restSeries.filter((b) => b.kind !== 'film')
  const restItems = blocks.filter((b) => b.kind === 'item' && b !== best)
  const seriesCount = blocks.filter((b) => b.kind !== 'item').length

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Suche</h1>
          <p className="sub">
            Tippe einfach los – die Suche läuft schon beim ersten Buchstaben über alle
            Quellen. Ein Klick auf einen Treffer öffnet seine Seite.
          </p>
        </div>
        <button className="btn" onClick={() => setShowManual(true)}>
          <Icon name="plus" size={14} /> Manuell erfassen
        </button>
      </div>

      <div className="search-box">
        <Icon name="search" size={20} />
        <input
          autoFocus
          placeholder="Anime, Serie, Film, Spiel, Manga, Buch …"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Suche"
        />
        {anyLoading && <span className="spinner" aria-label="Sucht" />}
        {query && (
          <button className="btn ghost xs" onClick={() => setQuery('')} aria-label="Eingabe löschen">
            <Icon name="x" size={14} />
          </button>
        )}
      </div>

      <div className="row" style={{ margin: '14px 0 10px' }}>
        {(Object.keys(CATEGORY_LABEL) as SearchCategory[]).map((c) => (
          <button key={c} className={`chip${category === c ? ' on' : ''}`} onClick={() => setCategory(c)}>
            {CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>
      <div className="search-filters">
        <YearFilter value={range} onChange={setRange} />
        <GenreFilter options={genreOptions} value={genres} onChange={setGenreKeys} />
        {hasSeries && (!showSuggestions || category === 'alle' || category === 'filme') && (
          <div className="seg" role="group" aria-label="Reihen anzeigen">
            <button className={mode === 'mit' || (showSuggestions && mode === 'ohne') ? 'on' : ''} onClick={() => chooseMode('mit')}>
              {showSuggestions && category === 'filme' ? 'Einzelne Filme' : 'Alles'}
            </button>
            <button className={mode === 'nur' ? 'on' : ''} onClick={() => chooseMode('nur')} title="Nur Reihen zeigen (Filmreihen, Spielereihen, Buchreihen)">
              <Icon name="layers" size={12} /> {showSuggestions || category === 'filme' ? 'Nur Filmreihen' : 'Nur Reihen'}
              {!showSuggestions && mode !== 'ohne' && seriesCount > 0 ? ` (${seriesCount})` : ''}
            </button>
            {!showSuggestions && (
              <button className={mode === 'ohne' ? 'on' : ''} onClick={() => chooseMode('ohne')} title="Reihen ausblenden – nur einzelne Werke">
                Ohne Reihen
              </button>
            )}
          </div>
        )}
      </div>

      {/* Quellenstatus */}
      {!showSuggestions && (
        <div className="row" style={{ gap: 6, marginBottom: 16 }}>
          {CATEGORY_SOURCES[category]
            .filter((k) => !k.startsWith('popular'))
            .map((key) => {
              const s = sources[key]
              if (!s) return null
              // Nicht eingerichtete Quellen interessieren nur den Betreiber
              if (s.notConfigured && !isAdmin) return null
              const cls = s.loading
                ? 'neutral'
                : s.notConfigured
                  ? 'outline'
                  : s.error
                    ? 'red'
                    : s.works.length
                      ? 'green'
                      : 'neutral'
              return (
                <span key={key} className={`badge ${cls}`} title={s.error}>
                  {s.label}
                  {s.loading
                    ? ' …'
                    : s.notConfigured
                      ? ' · nicht eingerichtet'
                      : s.error
                        ? ' · Fehler'
                        : ` · ${s.works.length}`}
                </span>
              )
            })}
        </div>
      )}
      {!showSuggestions && mode !== 'nur' && (hiddenByYear > 0 || hiddenByGenre > 0) && (
        <p className="faint" style={{ margin: '-6px 0 14px' }}>
          Nur Treffer: {filterPhrase} ·{' '}
          {[
            hiddenByYear > 0 ? `${hiddenByYear} aus anderen Jahren oder ohne Jahresangabe` : '',
            hiddenByGenre > 0 ? `${hiddenByGenre} mit anderem oder ohne Genre` : '',
          ]
            .filter(Boolean)
            .join(', ')}{' '}
          ausgeblendet ·{' '}
          <button className="link-btn" onClick={clearFilters}>
            alle zeigen
          </button>
        </p>
      )}

      {showSuggestions && mode === 'nur' && (category === 'alle' || category === 'filme') ? (
        <SeriesGrid
          filter={{ range, genres: category === 'filme' ? genres : genres.filter((g) => g.movie) }}
          libraryId={filmSeriesInLibrary}
          onOpen={(c) => {
            const id = filmSeriesInLibrary(c)
            if (id) navigate(`/werk/${id}`)
            else setPickSeries(c)
          }}
          onClear={clearFilters}
        />
      ) : showSuggestions && category !== 'alle' && category in BROWSE ? (
        // Kategorie gewählt (oder „Mehr →“): lange Liste, lädt beim Scrollen weiter
        <BrowseGrid
          category={category as PopularCategory}
          filter={{ range, genres }}
          libraryId={libraryId}
          onOpen={open}
          onClear={clearFilters}
        />
      ) : showSuggestions ? (
        <>
          {sections.length === 0 && (
            <p className="muted" style={{ marginTop: 18 }}>
              Für diese Kategorie gibt es keine Vorschläge – tippe einfach einen Titel ein.
            </p>
          )}
          {filterOn && sections.length > 0 && sections.every((c) => yearRows[c] === 'none') && (
            <p className="muted" style={{ marginTop: 18 }}>
              Für „{filterPhrase}“ gibt es gerade keine Vorschläge – tippe einen Titel ein oder{' '}
              <button className="link-btn" onClick={clearFilters}>
                hebe die Filter auf
              </button>
              .
            </p>
          )}
          {sections.map((cat) => {
            const list = filterOn ? yearRows[cat] : popular[cat]
            if (list === 'none') return null
            // In „Alle“ je Kategorie eine Reihe, sonst die ganze Liste
            // Eine Zeile, so lang wie Platz ist (überzählige blendet .single-row aus)
            const shown = Array.isArray(list) ? list.slice(0, POPULAR_ROW) : []
            return (
              <section key={cat} style={{ marginTop: 20 }}>
                <div className="row between" style={{ marginBottom: 12 }}>
                  <h2>{filterOn ? `${BROWSE[cat].title} · ${filterPhrase}` : POPULAR_LABEL[cat]}</h2>
                  {category === 'alle' && (
                    <button className="btn ghost sm" onClick={() => setCategory(cat)}>
                      Mehr →
                    </button>
                  )}
                </div>
                {list === 'loading' || list === undefined ? (
                  <div className="row" style={{ gap: 10 }}>
                    <span className="spinner" />
                    <span className="muted">Lädt …</span>
                  </div>
                ) : (
                  <div className={`poster-grid${category === 'alle' ? ' single-row' : ''}`}>
                    {shown.map((w) => {
                      const inLib = libraryId(w)
                      return (
                        <button
                          key={`${w.external.source}:${w.external.id}`}
                          className={`poster${inLib ? ' owned' : ''}`}
                          onClick={() => open(w)}
                        >
                          <span className="poster-cover">
                            <Cover title={w.title} image={w.image} size="lg" />
                            {inLib && (
                              <span className="poster-owned">
                                <Icon name="check" size={11} /> In Bibliothek
                              </span>
                            )}
                          </span>
                          <span className="poster-title clamp-2">{w.title}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </>
      ) : (
        <div className="stack">
          {mode === 'nur' && (
            <>
              {[...blocks]
                .sort((a, b) => compareRank(a.info, b.info))
                .map((b) => (
                  <Fragment key={b.key}>{renderBlock(b)}</Fragment>
                ))}
              {seriesLoading || (anyLoading && blocks.length === 0) ? (
                <span className="row" style={{ gap: 8 }}>
                  <span className="spinner" /> <span className="muted">Sucht nach Reihen …</span>
                </span>
              ) : (
                blocks.length === 0 && (
                  <div className="empty">
                    <h3>
                      {query.trim().length < 3
                        ? 'Für Reihen mindestens drei Buchstaben eingeben'
                        : `Keine Reihe für „${query}“${filterOn ? ` · ${filterPhrase}` : ''} gefunden`}
                    </h3>
                    <div className="row" style={{ gap: 8, justifyContent: 'center' }}>
                      {filterOn && (
                        <button className="btn sm" onClick={clearFilters}>
                          Filter aufheben
                        </button>
                      )}
                      <button className="btn sm" onClick={() => chooseMode('mit')}>
                        Alle Treffer zeigen
                      </button>
                    </div>
                  </div>
                )
              )}
            </>
          )}
          {best && (
            <div className="best-hit">
              <div className="best-hit-label">
                <Icon name="star" size={12} /> Bester Treffer
              </div>
              {renderBlock(best)}
            </div>
          )}
          {mode !== 'nur' && best && restSeries.length > 0 && <h3 className="result-head">Weitere Werke im Universum</h3>}
          {(mode === 'nur' ? [] : restOtherSeries).map((b) => (
            <Fragment key={b.key}>{renderBlock(b)}</Fragment>
          ))}
          {(mode === 'nur' ? [] : allSeries ? restFilms : restFilms.slice(0, SERIES_SHOWN)).map((b) => (
            <Fragment key={b.key}>{renderBlock(b)}</Fragment>
          ))}
          {mode !== 'nur' && restFilms.length > SERIES_SHOWN && !allSeries && (
            <button className="series-toggle" style={{ marginLeft: 0 }} onClick={() => setAllSeries(true)}>
              ▸ {restFilms.length - SERIES_SHOWN} weitere{' '}
              {restFilms.length - SERIES_SHOWN === 1 ? 'Filmreihe' : 'Filmreihen'}:{' '}
              {restFilms
                .slice(SERIES_SHOWN)
                .map((b) => b.film!.name)
                .join(', ')}
            </button>
          )}
          {best && restItems.length > 0 && <h3 className="result-head">Weitere Treffer</h3>}
          {restItems.map((b) => (
            <Fragment key={b.key}>{renderBlock(b)}</Fragment>
          ))}

          {!anyLoading && mode !== 'nur' && filterOn && results.length > 0 && blocks.length === 0 && (
            <div className="empty">
              <h3>
                Keine Treffer für „{query}“ · {filterPhrase}
              </h3>
              <div className="muted">
                {results.length} Treffer passen nicht zum Filter oder haben dazu keine Angabe –{' '}
                <button className="btn sm" onClick={clearFilters}>
                  Filter aufheben
                </button>
              </div>
            </div>
          )}
          {!anyLoading && mode !== 'nur' && results.length === 0 && (
            <div className="empty">
              <h3>
                {/* Alle Quellen dieser Kategorie fehlen noch (z. B. Comics) – nicht „keine Treffer“ */}
                {Object.values(sources).length > 0 && Object.values(sources).every((s) => s.notConfigured)
                  ? 'Für diese Kategorie ist die Suche noch nicht verfügbar'
                  : `Keine Treffer für „${query}“${filterOn ? ` · ${filterPhrase}` : ''}`}
              </h3>
              <div className="muted">
                Andere Kategorie probieren – oder das Werk{' '}
                <button className="btn sm" onClick={() => setShowManual(true)}>
                  manuell erfassen
                </button>
              </div>
            </div>
          )}

          {isAdmin && Object.values(sources).some((s) => s.notConfigured) && (
            <p className="faint">
              Einige Quellen sind noch nicht eingerichtet (z. B. TMDB für Filme, IGDB für
              Spiele). Den Stand siehst du unter Einstellungen → Betreiber: APIs & KI.
            </p>
          )}
        </div>
      )}

      {pickBookSeries && (
        <BookSeriesPick
          hit={pickBookSeries}
          onClose={() => setPickBookSeries(null)}
          onDone={(id) => {
            setPickBookSeries(null)
            navigate(`/werk/${id}`)
          }}
        />
      )}
      {pickGameSeries && (
        <GameSeriesPick
          initial={pickGameSeries}
          onClose={() => setPickGameSeries(null)}
          onDone={(id) => {
            setPickGameSeries(null)
            navigate(`/werk/${id}`)
          }}
        />
      )}
      {pickFranchise && (
        <FranchisePick
          template={pickFranchise}
          onClose={() => setPickFranchise(null)}
          onDone={(id) => {
            setPickFranchise(null)
            navigate(`/werk/${id}`)
          }}
        />
      )}
      {pickSeries && (
        <CollectionPick
          collection={pickSeries}
          onClose={() => setPickSeries(null)}
          onDone={(id) => {
            setPickSeries(null)
            navigate(`/werk/${id}`)
          }}
        />
      )}

      {showManual && (
        <AddWorkModal onClose={() => setShowManual(false)} initialTitle={query.trim()} />
      )}
    </>
  )
}
