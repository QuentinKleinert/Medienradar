// Anime-Reihen bündeln. AniList und MyAnimeList führen jede Staffel als
// eigenes Werk („Attack on Titan“, „… Season 2“, „… Final Season“). Gemeint
// ist meist die ganze Serie – mit allen Staffeln in einem Werk, aus dem man
// sich danach den eigenen Umfang aussucht (wie bei Serien von TVmaze).
//
// 1) Erkennen: Titel, die sich nur durch einen Staffelzusatz unterscheiden
//    („Season 2“, „2nd Season“, „Part 2“, „Final Season“, „II“, „… Arc“),
//    gehören zusammen. Echte Ableger („Naruto Shippuden“, „Dragon Ball Z“)
//    bleiben eigene Treffer.
// 2) Laden: zuerst TVmaze (Staffeln, Folgentitel, Sendetermine – damit
//    funktioniert auch der Radar), sonst die Fortsetzungskette von AniList.

import {
  ANILIST_ATTRIBUTION,
  fetchAniListSeasonChain,
  fetchAniListSeriesTree,
  findAniListSeriesId,
  type AniExtra,
} from './api/anilist'
import { fetchShowWithEpisodes, searchShows } from './api/tvmaze'
import { importWork } from './search'
import { linkWorks, universeOfWork } from './universes'
import { useStore } from './store'
import type { Episode, ExtraKind, Work } from './types'
import { normTitle, nowISO, uid } from './utils'

// ─── Erkennen ────────────────────────────────────────────────────────────

// Zusatz hinter dem Reihentitel (auf normalisierten Titeln, klein, ohne Satzzeichen)
const MARKER =
  /^(?:(?:the )?final (?:season|chapters?)|season \d+|\d+(?:st|nd|rd|th) (?:season|cour)|part \d+|cour \d+|\d+)(?: .*)?$|^(?:ii|iii|iv|v|vi|vii)$|^r\d$/
const ARC = /(?:^| )arc$/

// Dasselbe auf dem Originaltitel, um einen lesbaren Reihentitel zu bilden
const MARKER_TAIL =
  /[\s:–-]*(?:(?:the\s+)?final\s+(?:season|chapters?)|season\s*\d+|\d+(?:st|nd|rd|th)\s+(?:season|cour)|part\s*\d+|cour\s*\d+|\b(?:ii|iii|iv|v|vi|vii)\b|\br\d\b)\b.*$/i

function strictBase(t: string): string {
  const words = t.split(' ')
  for (let i = 1; i < words.length; i++) {
    const prefix = words.slice(0, i).join(' ')
    if (prefix.length < 4) continue
    if (MARKER.test(words.slice(i).join(' '))) return prefix
  }
  return t
}

// Hat der Titel einen Staffelzusatz („Season 2“ usw.)?
export function hasSeasonMarker(title: string): boolean {
  const t = normTitle(title)
  return strictBase(t) !== t
}

// „Attack on Titan Season 2“ → „Attack on Titan“
export function seriesTitle(title: string): string {
  return title.replace(MARKER_TAIL, '').trim() || title
}

function titlesOf(w: Work): string[] {
  return [w.title, ...(w.altTitles ?? [])].map(normTitle).filter((t) => t.length >= 4)
}

export interface SeriesGroup {
  key: string
  title: string
  root: Work // erste Staffel (oder frühester Eintrag)
  image?: string
  year?: number
  genres: string[]
  description?: string
  parts: Work[] // alle Einzeleinträge, chronologisch
  tvmaze?: Work // passende TVmaze-Serie, falls in den Treffern
}

export type ResultItem = { kind: 'work'; work: Work } | { kind: 'series'; group: SeriesGroup }

function tvmazeMatches(show: Work, group: { title: string; keys: Set<string>; year?: number }): boolean {
  if (show.type !== 'anime') return false
  const n = normTitle(show.title)
  if (group.keys.has(n)) return true
  // „Demon Slayer“ (TVmaze) ↔ „Demon Slayer: Kimetsu no Yaiba“ (AniList)
  const t = normTitle(group.title)
  const near = !group.year || !show.year || Math.abs(show.year - group.year) <= 1
  return near && n.length >= 4 && (t.startsWith(`${n} `) || n.startsWith(`${t} `))
}

function groupKeys(g: SeriesGroup): Set<string> {
  return new Set([...titlesOf(g.root), ...g.parts.flatMap(titlesOf).map(strictBase)])
}

// Treffer der Suche durchgehen und Staffeln derselben Reihe zu einem
// Eintrag „Ganze Serie“ zusammenfassen. `tvmazeHits` sind die TVmaze-Treffer
// vor dem Entfernen von Dubletten (dort fällt die gleichnamige Serie raus).
export function groupSeries(results: Work[], tvmazeHits: Work[] = []): ResultItem[] {
  const candidates = results.filter((w) => w.type === 'anime' && w.external.source !== 'tvmaze')

  // 1) Basis je Titel: Staffelzusatz abschneiden
  const bases = new Map<Work, string[]>()
  for (const w of candidates) bases.set(w, [...new Set(titlesOf(w).map(strictBase))])

  // 2) Handlungsbögen („… Mugen Train Arc“) an die längste passende Basis hängen
  const allBases = [...new Set([...bases.values()].flat())]
  for (const w of candidates) {
    bases.set(
      w,
      bases.get(w)!.map((b) => {
        if (!ARC.test(b)) return b
        const parent = allBases
          .filter((x) => x !== b && b.startsWith(`${x} `))
          .sort((a, c) => c.length - a.length)[0]
        return parent ?? b
      }),
    )
  }

  // 3) Werke mit gemeinsamer Basis verbinden (auch über Alternativtitel)
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    let r = x
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!
    parent.set(x, r)
    return r
  }
  for (const bs of bases.values()) {
    for (const b of bs) if (!parent.has(b)) parent.set(b, b)
    for (const b of bs.slice(1)) {
      const a = find(bs[0]!)
      const c = find(b)
      if (a !== c) parent.set(c, a)
    }
  }
  const byRoot = new Map<string, Work[]>()
  for (const w of candidates) {
    const r = find(bases.get(w)![0]!)
    byRoot.set(r, [...(byRoot.get(r) ?? []), w])
  }

  // 4) Gruppen mit mindestens zwei Einträgen bilden
  const groupOf = new Map<Work, SeriesGroup>()
  const groups: SeriesGroup[] = []
  for (const [key, members] of byRoot) {
    if (members.length < 2) continue
    const isRoot = (w: Work) => titlesOf(w).some((t) => bases.get(w)!.includes(t))
    const byYear = (a: Work, b: Work) => (a.year ?? 9999) - (b.year ?? 9999) || a.title.length - b.title.length
    const parts = [...members].sort(byYear)
    const root = parts.filter(isRoot)[0] ?? parts[0]!
    const g: SeriesGroup = {
      key,
      title: isRoot(root) ? root.title : seriesTitle(root.title),
      root,
      image: root.image ?? parts.find((p) => p.image)?.image,
      year: parts[0]!.year,
      genres: root.genres,
      description: root.description,
      parts: [root, ...parts.filter((p) => p !== root)],
    }
    groups.push(g)
    for (const m of members) groupOf.set(m, g)
  }

  // 5) Passende TVmaze-Serie zuordnen (liefert später Staffeln und Termine)
  const tvShows = [...results, ...tvmazeHits].filter((w) => w.external.source === 'tvmaze' && w.type === 'anime')
  for (const g of groups) {
    const meta = { title: g.title, keys: groupKeys(g), year: g.year }
    const show = tvShows.find((s) => tvmazeMatches(s, meta))
    if (show) {
      g.tvmaze = show
      groupOf.set(show, g)
    }
  }

  // 6) Ergebnisliste: Gruppe an der Stelle ihres ersten Treffers
  const out: ResultItem[] = []
  const emitted = new Set<SeriesGroup>()
  for (const w of results) {
    const g = groupOf.get(w)
    if (!g) out.push({ kind: 'work', work: w })
    else if (!emitted.has(g)) {
      emitted.add(g)
      out.push({ kind: 'series', group: g })
    }
  }
  return out
}

// ─── Laden ───────────────────────────────────────────────────────────────

export interface WholeSeries {
  work: Work
  episodes: Episode[]
  source: 'tvmaze' | 'anilist'
}

export function seasonCount(episodes?: Episode[]): number {
  return new Set((episodes ?? []).map((e) => e.season)).size
}

function uniq(list: (string | undefined)[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const s of list) {
    if (!s) continue
    const k = normTitle(s)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(s)
  }
  return out
}

function anilistStart(parts: Work[]): { id?: number; idMal?: number } | null {
  for (const p of parts) {
    const id = p.external.id ?? ''
    if (p.external.source === 'anilist' && /^ANIME_\d+$/.test(id)) return { id: Number(id.slice(6)) }
    if (p.external.source === 'jikan' && /^\d+$/.test(id)) return { idMal: Number(id) }
  }
  return null
}

async function fromTvmaze(g: SeriesGroup): Promise<WholeSeries | null> {
  let show = g.tvmaze
  if (!show) {
    const hits = await searchShows(g.title)
    show = hits.find((h) => tvmazeMatches(h, { title: g.title, keys: groupKeys(g), year: g.year }))
  }
  if (!show?.external.id) return null
  const { work, episodes } = await fetchShowWithEpisodes(show.external.id)
  if (!episodes.length) return null
  const rootAlts = g.root.altTitles ?? []
  return {
    source: 'tvmaze',
    episodes,
    work: {
      ...work,
      type: 'anime',
      title: g.title,
      altTitles: uniq([...rootAlts, work.title].filter((t) => normTitle(t) !== normTitle(g.title))),
      image: g.image ?? work.image,
      genres: g.genres.length ? g.genres : work.genres,
      description: g.description ?? work.description,
      year: g.year ?? work.year,
      totalUnits: episodes.filter((e) => e.number != null).length,
      unitLabel: 'Folgen',
    },
  }
}

async function fromAniList(g: SeriesGroup): Promise<WholeSeries | null> {
  const start = anilistStart(g.parts)
  if (!start) return null
  const chain = await fetchAniListSeasonChain(start)
  if (!chain.length) return null
  const episodes: Episode[] = chain.flatMap((s, i) =>
    Array.from({ length: s.episodes }, (_, k) => ({
      id: `al_${s.id}_${k + 1}`,
      season: i + 1,
      number: k + 1,
      name: `Folge ${k + 1}`,
    })),
  )
  const first = chain[0]!
  return {
    source: 'anilist',
    episodes,
    work: {
      id: uid('w_'),
      type: 'anime',
      title: g.title,
      altTitles: uniq(g.root.altTitles ?? []).filter((t) => normTitle(t) !== normTitle(g.title)),
      year: first.year ?? g.year,
      genres: g.genres,
      description: g.description,
      image: g.image,
      people: g.root.people,
      external: {
        source: 'anilist',
        id: `SERIES_${first.id}`,
        url: `https://anilist.co/anime/${first.id}`,
        attribution: ANILIST_ATTRIBUTION,
        lastChecked: nowISO(),
      },
      releaseStatus: chain[chain.length - 1]!.status,
      totalUnits: episodes.length,
      unitLabel: 'Folgen',
      seasonNames: Object.fromEntries(chain.map((s, i) => [String(i + 1), s.title])),
    },
  }
}

// Ganze Serie laden: TVmaze mit mehreren Staffeln bevorzugt, sonst AniList-
// Kette, zur Not TVmaze mit einer Staffel. null = nichts gefunden.
export async function loadWholeSeries(g: SeriesGroup): Promise<WholeSeries | null> {
  let tv: WholeSeries | null = null
  try {
    tv = await fromTvmaze(g)
  } catch {
    /* TVmaze nicht erreichbar → AniList versuchen */
  }
  if (tv && seasonCount(tv.episodes) > 1) return tv
  try {
    const al = await fromAniList(g)
    if (al && seasonCount(al.episodes) >= Math.max(2, seasonCount(tv?.episodes))) return al
  } catch {
    /* AniList-Limit o. Ä. */
  }
  return tv
}

// Neue Episodenliste in ein bestehendes Werk übernehmen. Bereits gesehene
// Folgen bleiben gesehen (Abgleich über Staffel und Folgennummer).
export function applySeriesToWork(workId: string, s: WholeSeries) {
  const st = useStore.getState()
  const w = st.works[workId]
  if (!w) return
  const entry = st.entries[workId]
  const old = w.episodes ?? []
  if (entry && entry.episodesSeen.length && old.length) {
    const key = (e: Episode) => `${e.season}:${e.number}`
    const seenKeys = new Set(old.filter((e) => entry.episodesSeen.includes(e.id)).map(key))
    const remapped = s.episodes.filter((e) => seenKeys.has(key(e))).map((e) => e.id)
    st.updateEntry(workId, { episodesSeen: remapped })
  }
  st.updateWork(workId, {
    episodes: s.episodes,
    totalUnits: s.work.totalUnits,
    unitLabel: 'Folgen',
    seasonNames: s.work.seasonNames,
    releaseStatus: s.work.releaseStatus ?? w.releaseStatus,
    altTitles: uniq([...(w.altTitles ?? []), ...(s.work.altTitles ?? [])]).filter(
      (t) => normTitle(t) !== normTitle(w.title),
    ),
    // Folgen & Termine von TVmaze, auch wenn das Werk aus einer anderen Quelle stammt
    episodeRef:
      s.source === 'tvmaze' && w.external.source !== 'tvmaze' && s.work.external.id
        ? { source: 'tvmaze', id: s.work.external.id }
        : w.episodeRef,
  })
}

// Treffer „Ganze Serie“ übernehmen: gibt die Werk-ID und die Staffelzahl zurück
export async function importSeries(g: SeriesGroup): Promise<{ workId: string; seasons: number }> {
  const s = await loadWholeSeries(g)
  if (!s) return { workId: importWork(g.root), seasons: 1 }
  const id = useStore.getState().upsertWork(s.work, s.episodes)
  // Gleichnamiges Werk war schon da (z. B. nur Staffel 1) → auf die ganze Serie erweitern
  if (seasonCount(useStore.getState().works[id]?.episodes) < seasonCount(s.episodes)) {
    applySeriesToWork(id, s)
  }
  return { workId: id, seasons: seasonCount(s.episodes) }
}

// Ein vorhandenes Werk (z. B. nur Staffel 1 von AniList) auf die ganze Serie
// erweitern. Rückgabe: Zahl der Staffeln danach, 0 = nichts Größeres gefunden.
export async function expandWorkToSeries(workId: string): Promise<number> {
  const w = useStore.getState().works[workId]
  if (!w) return 0
  const g: SeriesGroup = {
    key: normTitle(w.title),
    title: seriesTitle(w.title),
    root: w,
    image: w.image,
    year: w.year,
    genres: w.genres,
    description: w.description,
    parts: [w],
  }
  const s = await loadWholeSeries(g)
  if (!s || seasonCount(s.episodes) < Math.max(1, seasonCount(w.episodes))) return 0
  if (seasonCount(s.episodes) === seasonCount(w.episodes) && (w.episodes?.length ?? 0) >= s.episodes.length) return 0
  applySeriesToWork(workId, s)
  return seasonCount(s.episodes)
}

// ─── Extras: Filme, OVAs, Specials einer Serie zuordnen ──────────────────
// Ein Extra ist ein eigenes Werk (für Cover und Detailseite), steht in der
// Serie aber wie eine längere Folge – z. B. El Camino nach Breaking Bad
// Staffel 5 oder die OVAs von Attack on Titan nach Staffel 1.

// Serie, zu der ein Werk als Extra gehört
export function parentSeriesOf(childId: string, works: Record<string, Work>): Work | undefined {
  return Object.values(works).find((w) => w.episodes?.some((e) => e.extraWorkId === childId))
}

// Erstes Ausstrahlungsjahr je Staffel (reguläre Folgen)
function seasonYears(series: Work): Map<number, number> {
  const years = new Map<number, number>()
  for (const e of series.episodes ?? []) {
    if (e.number == null || !e.airdate) continue
    const y = Number(e.airdate.slice(0, 4))
    if (!years.has(e.season) || y < years.get(e.season)!) years.set(e.season, y)
  }
  return years
}

export function seasonsOf(series: Work): number[] {
  return [...new Set((series.episodes ?? []).filter((e) => !e.extraWorkId).map((e) => e.season))].sort((a, b) => a - b)
}

// Sinnvolle Einordnung: nach der letzten Staffel, die vor dem Extra erschien
export function defaultPlacement(series: Work, year?: number): number {
  const seasons = seasonsOf(series)
  if (!seasons.length) return 1
  const years = seasonYears(series)
  if (!year || !years.size) return seasons[seasons.length - 1]!
  const before = seasons.filter((s) => (years.get(s) ?? 0) <= year)
  return before.length ? before[before.length - 1]! : seasons[0]!
}

export function defaultExtraKind(child: Work): ExtraKind {
  if (child.type === 'film') return 'film'
  return /\bova\b/i.test(child.title) ? 'ova' : 'special'
}

// Serien und Anime aus der Bibliothek, an die man etwas hängen kann
export function attachableSeries(childId: string): Work[] {
  const { works, entries } = useStore.getState()
  return Object.values(works)
    .filter((w) => w.id !== childId && entries[w.id] && (w.type === 'serie' || w.type === 'anime') && seasonsOf(w).length > 0)
    .sort((a, b) => a.title.localeCompare(b.title))
}

// AniList-ID einer Anime-Serie (aus der Quelle oder über den Titel)
async function anilistIdFor(series: Work): Promise<number | null> {
  const id = series.external.id ?? ''
  if (series.external.source === 'anilist') {
    const m = id.match(/^(?:ANIME|SERIES)_(\d+)$/)
    if (m) return Number(m[1])
  }
  if (series.external.source === 'jikan' && /^\d+$/.test(id)) return null
  return findAniListSeriesId(series.title, series.year)
}

export interface ExtraSuggestion extends AniExtra {
  placement: number
  kind: ExtraKind
  sourceSpecial?: string // ähnlich benanntes Special aus der Quelle (vermutlich dasselbe)
  spinoff?: boolean // eigenständige Ableger-Serie → unter der Serie einsortieren
  alternate?: boolean // Neuerzählung / andere Zeitlinie (z. B. Code Geass I–III)
  linked?: boolean // schon mit der Serie verknüpft
}

// Kleine Beigaben (Picture Dramas, DVD-Extras, Kurz-Specials) – werden eingeklappt
export function isMinorSpecial(x: AniExtra): boolean {
  if (x.parts?.length) return false
  return x.format === 'SPECIAL' || x.format === 'TV_SPECIAL' || /picture drama|dvd magazine|flash special|recap/i.test(x.title)
}

// Bündel aus mehreren Teilen lesbar machen: gemeinsamer Titelanfang + Kurznamen
// („Code Geass: Akito the Exiled“ – „The Wyvern Arrives“, „The Wyvern Divided“ …)
const TRAILING_STOP = /\s+(?:of|the|no|a|an|and|to)$/i
export function bundleInfo(x: AniExtra): { title: string; count: number; partNames: string[] } {
  const all = [x, ...(x.parts ?? [])]
  if (all.length === 1) return { title: x.title, count: 1, partNames: [] }
  const words = all.map((a) => a.title.split(' '))
  let i = 0
  while (words.every((w) => w[i] !== undefined && w[i] === words[0]![i])) i++
  let prefix = words[0]!.slice(0, i).join(' ').replace(/[\s:–-]+$/, '')
  while (TRAILING_STOP.test(prefix)) prefix = prefix.replace(TRAILING_STOP, '').replace(/[\s:–-]+$/, '')
  const partNames = all.map((a, k) => {
    const rest = words[k]!.slice(i).join(' ').replace(/^[\s:–-]+/, '').trim()
    return rest || a.title
  })
  return { title: prefix.length >= 8 ? prefix : x.title, count: all.length, partNames }
}

function workFromAni(x: AniExtra): Work {
  return {
    id: uid('w_'),
    type: x.format === 'MOVIE' ? 'film' : 'anime',
    title: x.title,
    altTitles: x.altTitle ? [x.altTitle] : undefined,
    year: x.year,
    genres: [],
    image: x.image,
    external: {
      source: 'anilist',
      id: `ANIME_${x.id}`,
      url: x.url,
      attribution: ANILIST_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    totalUnits: x.episodes,
    unitLabel: x.format === 'MOVIE' ? undefined : 'Folgen',
  }
}

// Vorschläge (Anime): Filme, OVAs und Specials, die AniList an den Staffeln führt
export async function loadExtraSuggestions(seriesId: string): Promise<ExtraSuggestion[]> {
  const series = useStore.getState().works[seriesId]
  if (!series) return []
  const anilistId = await anilistIdFor(series)
  const start =
    anilistId != null
      ? { id: anilistId }
      : series.external.source === 'jikan' && /^\d+$/.test(series.external.id ?? '')
        ? { idMal: Number(series.external.id) }
        : null
  if (!start) return []
  const { seasons, extras, spinoffs, alternates } = await fetchAniListSeriesTree(start)
  // Schon verknüpfte Werke (gleiches Universum) erkennen
  const st = useStore.getState()
  const uni = universeOfWork(series, st.universes, st.works)
  const linkedTitles = new Set(
    (uni?.workIds ?? []).flatMap((id) => {
      const w = st.works[id]
      return w ? [w.title, ...(w.altTitles ?? [])].map(normTitle) : []
    }),
  )
  const fromChain = series.external.source === 'anilist' && /^SERIES_/.test(series.external.id ?? '')
  const maxSeason = Math.max(1, ...seasonsOf(series))
  const attached = new Set(
    (series.episodes ?? [])
      .filter((e) => e.extraWorkId)
      .flatMap((e) => [e.name, e.extraTitle ?? '', ...(e.extraAltTitles ?? [])])
      .filter(Boolean)
      .map(normTitle),
  )
  const specials = (series.episodes ?? []).filter((e) => e.number == null && !e.extraWorkId)
  const words = (t: string) => normTitle(t).split(' ').filter((w) => w.length > 3)
  const isLinked = (x: AniExtra) =>
    linkedTitles.has(normTitle(x.title)) || (!!x.altTitle && linkedTitles.has(normTitle(x.altTitle)))
  const spin: ExtraSuggestion[] = spinoffs.map((x) => ({
    ...x,
    placement: 1,
    kind: 'special' as ExtraKind,
    spinoff: true,
    linked: isLinked(x),
  }))
  const alt: ExtraSuggestion[] = alternates.map((x) => ({
    ...x,
    placement: 1,
    kind: 'film' as ExtraKind,
    alternate: true,
    linked: isLinked(x),
  }))
  const regular: ExtraSuggestion[] = extras
    .filter((x) => !attached.has(normTitle(x.title)))
    .map((x): ExtraSuggestion => {
      // Staffel der Reihe → Staffel dieser Serie (bei TVmaze-Serien über das Jahr)
      const chainSeason = seasons[x.afterSeason - 1]
      // Gleiche Staffelzahl bei AniList und hier (z. B. Code Geass R1/R2) → AniLists
      // Zuordnung übernehmen (Akito hängt an R1); sonst über das Erscheinungsjahr
      const sameSeasons = seasons.length === seasonsOf(series).length
      const placement =
        fromChain || sameSeasons
          ? Math.min(x.afterSeason, maxSeason)
          : defaultPlacement(series, x.year ?? chainSeason?.year)
      const kind: ExtraKind = x.format === 'MOVIE' ? 'film' : x.format === 'OVA' ? 'ova' : 'special'
      const own = words(x.title).filter((w) => !words(series.title).includes(w))
      const similar = own.length
        ? specials.find((sp) => own.every((w) => normTitle(sp.name).includes(w)))
        : undefined
      return { ...x, placement, kind, sourceSpecial: similar?.name }
    })
    // Filme und OVAs (oft mehrteilig) zuerst, kleine Specials danach
    .sort(
      (a, b) =>
        Number(isMinorSpecial(a)) - Number(isMinorSpecial(b)) ||
        a.placement - b.placement ||
        (a.year ?? 0) - (b.year ?? 0),
    )
  return [...regular, ...alt, ...spin]
}

// Ableger oder andere Zeitlinie übernehmen: jeder Teil wird ein eigenes Werk
// mit eigenem Eintrag, eingeordnet unter der Serie (Überschrift = group)
export function adoptSuggestion(
  seriesId: string,
  x: ExtraSuggestion,
  status: 'abgeschlossen' | 'geplant',
  group: string,
): string[] {
  const ids: string[] = []
  for (const part of [x, ...(x.parts ?? [])]) {
    const st = useStore.getState()
    const childId = st.upsertWork(workFromAni(part))
    if (!useStore.getState().entries[childId]) useStore.getState().addToLibrary(useStore.getState().works[childId]!, status)
    useStore.getState().setEntryParent(childId, seriesId, group)
    const s2 = useStore.getState()
    linkWorks(s2.works[seriesId]!, s2.works[childId]!)
    ids.push(childId)
  }
  return ids
}

// Vorschlag übernehmen: als Werk anlegen und an die Serie hängen
// Mehrteilige Vorschläge (Akito, 5 Teile) werden alle eingehängt – in Reihenfolge
// und mit gemeinsamem Schlüssel, damit sie in der Liste eine Zeile bilden.
export function attachSuggestion(seriesId: string, x: ExtraSuggestion, pending = false): string[] {
  const all = [x, ...(x.parts ?? [])]
  const group = all.length > 1 ? `g_${x.id}` : undefined
  return all.map((part, i) => {
    const childId = useStore.getState().upsertWork(workFromAni(part))
    useStore.getState().attachExtra(seriesId, childId, x.placement, x.kind, pending, { group, order: i + 1 })
    return childId
  })
}
