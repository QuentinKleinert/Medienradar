// AniList-Adapter (GraphQL, öffentlich ohne Schlüssel): Anime, Manga,
// Light Novels und Charaktere mit Bildern.
// Hinweis aus dem Konzept: Die AniList-Nutzungsbedingungen schränken
// konkurrierende öffentliche Tracker ein – hier rein private Nutzung.

import type { CharacterResult, MediaType, ReleaseStatus, Work } from '../types'
import { aniGenreParams, type Genre } from '../genres'
import { fameTier, nowISO, uid } from '../utils'
import { hasRange, type YearRange } from '../years'

const URL = 'https://graphql.anilist.co'
export const ANILIST_ATTRIBUTION = 'Daten von AniList (private, nichtkommerzielle Nutzung)'

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables }),
  })
  const data = await res.json()
  if (!res.ok || data.errors) {
    throw new Error(data.errors?.[0]?.message ?? `AniList-Fehler (${res.status})`)
  }
  return data.data as T
}

interface AniMedia {
  id: number
  popularity?: number
  title: { romaji?: string; english?: string }
  startDate?: { year?: number }
  genres?: string[]
  description?: string
  coverImage?: { large?: string }
  format?: string
  status?: string
  siteUrl?: string
  episodes?: number
  chapters?: number
  volumes?: number
  studios?: { nodes?: { name: string }[] }
}

function mapStatus(s?: string): ReleaseStatus {
  switch (s) {
    case 'FINISHED':
      return 'erschienen'
    case 'RELEASING':
      return 'laufend'
    case 'NOT_YET_RELEASED':
      return 'angekuendigt'
    case 'CANCELLED':
      return 'eingestellt'
    case 'HIATUS':
      return 'pausiert'
    default:
      return 'unbekannt'
  }
}

function mapMedia(m: AniMedia, mediaType: 'ANIME' | 'MANGA'): Work {
  let type: MediaType
  if (mediaType === 'ANIME') {
    type = m.format === 'MOVIE' ? 'film' : 'anime'
  } else {
    type = m.format === 'NOVEL' ? 'lightnovel' : 'manga'
  }
  return {
    id: uid('w_'),
    type,
    title: m.title.english || m.title.romaji || 'Unbekannt',
    altTitles: [m.title.romaji, m.title.english].filter(
      (t, i, a): t is string => !!t && a.indexOf(t) === i,
    ),
    year: m.startDate?.year,
    genres: m.genres ?? [],
    description: m.description?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    image: m.coverImage?.large,
    people: (m.studios?.nodes ?? []).map((s) => ({ name: s.name, role: 'Studio' })),
    external: {
      source: 'anilist',
      id: `${mediaType}_${m.id}`,
      url: m.siteUrl,
      attribution: ANILIST_ATTRIBUTION,
      lastChecked: nowISO(),
    },
    releaseStatus: mapStatus(m.status),
    totalUnits: m.episodes ?? m.volumes ?? m.chapters ?? undefined,
    unitLabel:
      mediaType === 'ANIME' ? 'Folgen' : m.volumes ? 'Bände' : m.chapters ? 'Kapitel' : undefined,
    // Nutzer mit dem Titel auf ihrer Liste (Attack on Titan: rund 900 000)
    fame: fameTier(m.popularity, [3000, 30000, 150000, 400000, 800000]),
  }
}

const MEDIA_FIELDS = `id title { romaji english } startDate { year } genres description popularity
      coverImage { large } format status siteUrl episodes chapters volumes
      studios(isMain: true) { nodes { name } }`

const MEDIA_QUERY = `query ($q: String, $type: MediaType, $sort: [MediaSort], $from: FuzzyDateInt, $to: FuzzyDateInt, $genres: [String], $tags: [String], $tagRank: Int, $n: Int) {
  Page(perPage: $n) {
    media(search: $q, type: $type, sort: $sort, isAdult: false, startDate_greater: $from, startDate_lesser: $to, genre_in: $genres, tag_in: $tags, minimumTagRank: $tagRank) {
      ${MEDIA_FIELDS}
    }
  }
}`

// Erscheinungsjahr als AniList-Datumsgrenzen (JJJJMMTT; nur das Jahr bekannt = JJJJ0000)
function aniDates(range?: YearRange): { from?: number; to?: number } {
  return {
    from: range?.from ? (range.from - 1) * 10000 + 9999 : undefined,
    to: range?.to ? (range.to + 1) * 10000 : undefined,
  }
}

// Nach Schlagwort gefiltert („Isekai“) → steht sonst nirgends, also dazuschreiben
const withTags = (w: Work, tags?: string[]): Work => (tags ? { ...w, genres: [...new Set([...w.genres, ...tags])] } : w)

export async function searchAniList(q: string, type: 'ANIME' | 'MANGA', range?: YearRange, genres?: Genre[]): Promise<Work[]> {
  const g = aniGenreParams(genres)
  const data = await gql<{ Page: { media: AniMedia[] } }>(MEDIA_QUERY, {
    q,
    type,
    sort: ['SEARCH_MATCH', 'POPULARITY_DESC'],
    n: genres?.length ? 20 : 8,
    ...aniDates(range),
    ...g,
  })
  return data.Page.media.map((m) => withTags(mapMedia(m, type), g.tags))
}

// ─── Staffelkette einer Anime-Reihe ──────────────────────────────────────
// AniList führt jede Staffel als eigenes Werk und verknüpft sie über
// PREQUEL/SEQUEL. Von einem beliebigen Glied aus geht es zurück zum Anfang
// und dann die Fortsetzungen entlang; gesammelt werden nur Staffeln
// (TV, TV_SHORT, ONA) – Filme dazwischen werden übersprungen, aber als
// Brücke genutzt (z. B. Demon Slayer: Staffel 1 → Film → Mugen Train Arc).

const CHAIN_QUERY = `query ($id: Int, $idMal: Int) {
  Media(id: $id, idMal: $idMal, type: ANIME) {
    id format episodes status title { romaji english } startDate { year }
    nextAiringEpisode { episode }
    relations { edges { relationType node {
      id type format episodes title { romaji english } startDate { year }
      coverImage { large } siteUrl isAdult
    } } }
  }
}`

interface ChainMedia {
  id: number
  format?: string
  episodes?: number | null
  status?: string
  title: { romaji?: string; english?: string }
  startDate?: { year?: number }
  nextAiringEpisode?: { episode: number } | null
  relations?: {
    edges: {
      relationType: string
      node: {
        id: number
        type: string
        format?: string
        episodes?: number | null
        title?: { romaji?: string; english?: string }
        startDate?: { year?: number }
        coverImage?: { large?: string }
        siteUrl?: string
        isAdult?: boolean
      }
    }[]
  }
}

// Film, OVA oder Special, das an einer Staffel hängt (Vorschlag für Extras)
export interface AniExtra {
  id: number
  title: string
  altTitle?: string
  format: string // MOVIE, OVA, SPECIAL, TV_SPECIAL, ONA
  relation: string // SIDE_STORY, SEQUEL, …
  afterSeason: number // Staffel, an der es hängt
  episodes?: number
  year?: number
  image?: string
  url?: string
  parts?: AniExtra[] // weitere Teile derselben Reihe (z. B. Akito Teil 2–5), in Reihenfolge
}

const EXTRA_FORMATS = new Set(['MOVIE', 'OVA', 'SPECIAL', 'TV_SPECIAL', 'ONA'])
// ALTERNATIVE (Neuerzählung/andere Fassung) wird gesondert gesammelt
const EXTRA_RELATIONS = new Set(['SIDE_STORY', 'SEQUEL', 'PREQUEL', 'SUMMARY', 'OTHER', 'PARENT'])
const ALTERNATE_FORMATS = new Set(['MOVIE', 'OVA', 'ONA', 'TV', 'TV_SHORT', 'SPECIAL'])

type RelNode = NonNullable<ChainMedia['relations']>['edges'][number]['node']

function nodeToExtra(n: RelNode, relation: string, afterSeason: number): AniExtra {
  return {
    id: n.id,
    title: n.title?.english || n.title?.romaji || 'Unbekannt',
    altTitle: n.title?.english && n.title.romaji && n.title.romaji !== n.title.english ? n.title.romaji : undefined,
    format: n.format ?? '',
    relation,
    afterSeason,
    episodes: n.episodes ?? undefined,
    year: n.startDate?.year,
    image: n.coverImage?.large,
    url: n.siteUrl,
  }
}

const BATCH_RELATIONS_QUERY = `query ($ids: [Int]) {
  Page(perPage: 50) {
    media(id_in: $ids, type: ANIME) {
      id
      relations { edges { relationType node {
        id type format episodes title { romaji english } startDate { year }
        coverImage { large } siteUrl isAdult
      } } }
    }
  }
}`

// Fortsetzungen eines Extras einsammeln (Akito Teil 1 → 2 → … → 5), gebündelt:
// eine Anfrage je Kettenglied-Ebene für alle Startpunkte zugleich.
async function expandSequels(
  roots: AniExtra[],
  stopAt: Set<number>,
  allowed: (format: string) => boolean,
): Promise<void> {
  type Front = { root: AniExtra; id: number; visited: Set<number> }
  let frontier: Front[] = roots.map((r) => ({ root: r, id: r.id, visited: new Set([r.id]) }))
  for (const r of roots) r.parts = []
  for (let depth = 0; depth < 7 && frontier.length; depth++) {
    const ids = [...new Set(frontier.map((f) => f.id))]
    const data = await gql<{ Page: { media: { id: number; relations?: ChainMedia['relations'] }[] } }>(
      BATCH_RELATIONS_QUERY,
      { ids },
    )
    const byId = new Map(data.Page.media.map((m) => [m.id, m]))
    const next: Front[] = []
    for (const f of frontier) {
      const seq = (byId.get(f.id)?.relations?.edges ?? []).find(
        (e) =>
          e.relationType === 'SEQUEL' &&
          e.node.type === 'ANIME' &&
          !e.node.isAdult &&
          allowed(e.node.format ?? '') &&
          !stopAt.has(e.node.id) &&
          !f.visited.has(e.node.id),
      )
      if (!seq) continue
      f.visited.add(seq.node.id)
      f.root.parts!.push(nodeToExtra(seq.node, 'SEQUEL', f.root.afterSeason))
      next.push({ root: f.root, id: seq.node.id, visited: f.visited })
    }
    frontier = next
  }
}

export interface AniSeason {
  id: number
  title: string
  episodes: number
  year?: number
  status: ReleaseStatus
}

const SEASON_FORMATS = new Set(['TV', 'TV_SHORT', 'ONA'])

export async function fetchAniListSeasonChain(start: { id?: number; idMal?: number }): Promise<AniSeason[]> {
  return (await fetchAniListSeriesTree(start)).seasons
}

// Staffeln einer Reihe plus Filme/OVAs/Specials, die an den Staffeln hängen
export async function fetchAniListSeriesTree(
  start: { id?: number; idMal?: number },
): Promise<{ seasons: AniSeason[]; extras: AniExtra[]; spinoffs: AniExtra[]; alternates: AniExtra[] }> {
  const load = async (vars: { id?: number; idMal?: number }) =>
    (await gql<{ Media: ChainMedia }>(CHAIN_QUERY, vars)).Media
  const related = (m: ChainMedia, rel: 'PREQUEL' | 'SEQUEL') => {
    const edges = (m.relations?.edges ?? []).filter((e) => e.relationType === rel && e.node.type === 'ANIME')
    return edges.find((e) => SEASON_FORMATS.has(e.node.format ?? '')) ?? edges[0]
  }

  let cur = await load(start)
  // Zurück zur ersten Staffel
  const back = new Set([cur.id])
  for (let i = 0; i < 8; i++) {
    const pre = related(cur, 'PREQUEL')
    if (!pre || back.has(pre.node.id)) break
    back.add(pre.node.id)
    cur = await load({ id: pre.node.id })
  }

  // Vorwärts durch alle Fortsetzungen
  const out: AniSeason[] = []
  const extras = new Map<number, AniExtra>()
  const spinoffs = new Map<number, AniExtra>()
  const alternates = new Map<number, AniExtra>()
  const seen = new Set<number>()
  const collectExtras = (m: ChainMedia) => {
    const afterSeason = Math.max(1, out.length)
    for (const e of m.relations?.edges ?? []) {
      const n = e.node
      // Ableger-Serie (z. B. „The Honor at Magic High School“): eigene Folgen → verknüpfen statt einhängen
      if (n.type === 'ANIME' && !n.isAdult && e.relationType === 'SPIN_OFF' && SEASON_FORMATS.has(n.format ?? '')) {
        if (!spinoffs.has(n.id)) {
          spinoffs.set(n.id, {
            id: n.id,
            title: n.title?.english || n.title?.romaji || 'Unbekannt',
            altTitle: n.title?.english && n.title.romaji && n.title.romaji !== n.title.english ? n.title.romaji : undefined,
            format: n.format!,
            relation: e.relationType,
            afterSeason,
            episodes: n.episodes ?? undefined,
            year: n.startDate?.year,
            image: n.coverImage?.large,
            url: n.siteUrl,
          })
        }
        continue
      }
      // Neuerzählung/andere Fassung (z. B. Code Geass I–III als Filme) → eigene Zeitlinie
      if (n.type === 'ANIME' && !n.isAdult && e.relationType === 'ALTERNATIVE' && ALTERNATE_FORMATS.has(n.format ?? '')) {
        if (!alternates.has(n.id)) alternates.set(n.id, nodeToExtra(n, e.relationType, afterSeason))
        continue
      }
      if (n.type !== 'ANIME' || n.isAdult || !EXTRA_FORMATS.has(n.format ?? '') || !EXTRA_RELATIONS.has(e.relationType)) continue
      if (SEASON_FORMATS.has(n.format ?? '') && e.relationType !== 'SIDE_STORY') continue // ONA-Staffeln sind keine Extras
      if (extras.has(n.id)) continue
      extras.set(n.id, {
        id: n.id,
        title: n.title?.english || n.title?.romaji || 'Unbekannt',
        altTitle: n.title?.english && n.title.romaji && n.title.romaji !== n.title.english ? n.title.romaji : undefined,
        format: n.format!,
        relation: e.relationType,
        afterSeason,
        episodes: n.episodes ?? undefined,
        year: n.startDate?.year,
        image: n.coverImage?.large,
        url: n.siteUrl,
      })
    }
  }
  for (let i = 0; i < 16; i++) {
    seen.add(cur.id)
    if (SEASON_FORMATS.has(cur.format ?? '')) {
      // Laufende Staffel ohne Gesamtzahl: nur die bereits erschienenen Folgen
      const eps = cur.episodes ?? (cur.nextAiringEpisode ? cur.nextAiringEpisode.episode - 1 : 0)
      if (eps > 0) {
        out.push({
          id: cur.id,
          title: cur.title.english || cur.title.romaji || `Staffel ${out.length + 1}`,
          episodes: eps,
          year: cur.startDate?.year,
          status: mapStatus(cur.status),
        })
      }
    }
    collectExtras(cur)
    const next = related(cur, 'SEQUEL')
    if (!next || seen.has(next.node.id)) break
    cur = await load({ id: next.node.id })
  }
  // Staffeln selbst sind keine Extras
  const seasonIds = new Set(out.map((s) => s.id))
  for (const id of seasonIds) {
    extras.delete(id)
    spinoffs.delete(id)
    alternates.delete(id)
  }

  // Mehrteilige Extras und Zeitlinien bündeln (Fehler hier sind nicht schlimm)
  const extraList = [...extras.values()]
  const altList = [...alternates.values()]
  try {
    await expandSequels(extraList, seasonIds, (f) => EXTRA_FORMATS.has(f))
    await expandSequels(altList, seasonIds, (f) => ALTERNATE_FORMATS.has(f))
  } catch {
    /* Limit o. Ä. – dann eben ohne Bündelung */
  }
  // Was schon als Teil einer Reihe vorkommt, nicht noch einmal einzeln vorschlagen
  const partIds = new Set([...extraList, ...altList].flatMap((x) => (x.parts ?? []).map((p) => p.id)))
  return {
    seasons: out,
    extras: extraList.filter((x) => !partIds.has(x.id)),
    spinoffs: [...spinoffs.values()].filter((x) => !partIds.has(x.id)),
    alternates: altList.filter((x) => !partIds.has(x.id)),
  }
}

// AniList-ID einer Anime-Serie über den Titel finden (erste TV-Staffel)
export async function findAniListSeriesId(title: string, year?: number): Promise<number | null> {
  const data = await gql<{ Page: { media: { id: number; format?: string; startDate?: { year?: number }; title: { romaji?: string; english?: string } }[] } }>(
    `query ($q: String) { Page(perPage: 8) { media(search: $q, type: ANIME, sort: [SEARCH_MATCH]) {
      id format startDate { year } title { romaji english } } } }`,
    { q: title },
  )
  const norm = (t?: string) => (t ?? '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim()
  const want = norm(title)
  const tv = data.Page.media.filter((m) => SEASON_FORMATS.has(m.format ?? ''))
  const exact = tv.find((m) => norm(m.title.english) === want || norm(m.title.romaji) === want)
  const byYear = year ? tv.find((m) => m.startDate?.year === year) : undefined
  return (exact ?? byYear ?? tv[0])?.id ?? null
}

// ─── Beliebtheits-Index für die Sofortsuche ───────────────────────────────
// AniLists Volltextsuche findet Präfixe schlecht („att“ → kein Attack on
// Titan). Deshalb laden wir einmal täglich die beliebtesten Titel und
// gleichen beim Tippen lokal ab.

const POPULAR_QUERY = `query ($page: Int, $type: MediaType) {
  Page(page: $page, perPage: 50) {
    media(type: $type, sort: POPULARITY_DESC, isAdult: false) {
      ${MEDIA_FIELDS}
    }
  }
}`

const POPULAR_CACHE_KEY = 'medienradar-popular-v2'
const POPULAR_TTL = 24 * 60 * 60 * 1000

// Wird seitenweise gefüllt – Treffer sind schon nach der ersten Seite da
const popularPartial: Work[] = []
let popularDone = false
let popularLoading: Promise<Work[]> | null = null
let firstPage: Promise<void> | null = null

function shorten(text?: string): string | undefined {
  if (!text) return undefined
  return text.length > 700 ? `${text.slice(0, 700).trimEnd()} …` : text
}

function startPopularLoad() {
  if (popularDone || popularLoading) return

  try {
    const raw = localStorage.getItem(POPULAR_CACHE_KEY)
    if (raw) {
      const cached = JSON.parse(raw) as { at: number; works: Work[] }
      if (Date.now() - cached.at < POPULAR_TTL && cached.works.length) {
        popularPartial.push(...cached.works)
        popularDone = true
        firstPage = Promise.resolve()
        return
      }
    }
  } catch {
    /* Cache defekt → neu laden */
  }

  let resolveFirst: () => void = () => undefined
  firstPage = new Promise<void>((r) => (resolveFirst = r))

  popularLoading = (async () => {
    // Anime und Manga abwechselnd, damit beide früh Treffer liefern
    const plan: ['ANIME' | 'MANGA', number][] = [
      ['ANIME', 1], ['MANGA', 1], ['ANIME', 2], ['MANGA', 2],
      ['ANIME', 3], ['MANGA', 3], ['ANIME', 4],
    ]
    for (const [type, page] of plan) {
      try {
        const data = await gql<{ Page: { media: AniMedia[] } }>(POPULAR_QUERY, { page, type })
        for (const m of data.Page.media) {
          const w = mapMedia(m, type)
          popularPartial.push({ ...w, description: shorten(w.description) })
        }
      } catch {
        break // Limit erreicht o. Ä. – mit dem bisher Geladenen arbeiten
      } finally {
        resolveFirst()
      }
    }
    popularDone = true
    try {
      if (popularPartial.length >= 100) {
        localStorage.setItem(
          POPULAR_CACHE_KEY,
          JSON.stringify({ at: Date.now(), works: popularPartial }),
        )
      }
    } catch {
      /* Speicher voll → nur im Arbeitsspeicher halten */
    }
    popularLoading = null
    return popularPartial
  })()
}

// Liefert, was bisher geladen ist (mindestens die erste Seite)
export async function getPopularIndex(): Promise<Work[]> {
  startPopularLoad()
  await firstPage
  return popularPartial
}

// Präfix-Abgleich: Titel oder ein Wort im Titel beginnt mit der Eingabe.
// Reihenfolge = Beliebtheit (so kommt der Index von AniList).
export async function searchPopularPrefix(q: string): Promise<Work[]> {
  const needle = q.trim().toLowerCase()
  if (!needle) return []
  const index = await getPopularIndex()
  const starts: Work[] = []
  const wordStarts: Work[] = []
  for (const w of index) {
    const titles = [w.title, ...(w.altTitles ?? [])].map((t) => t.toLowerCase())
    if (titles.some((t) => t.startsWith(needle))) starts.push(w)
    else if (
      needle.length >= 2 &&
      titles.some((t) => t.split(/[\s:\-–]+/).some((word) => word.startsWith(needle)))
    )
      wordStarts.push(w)
  }
  return [...starts, ...wordStarts].slice(0, 10)
}

const CHAR_QUERY = `query ($q: String) {
  Page(perPage: 10) {
    characters(search: $q, sort: FAVOURITES_DESC) {
      id name { full } image { large } siteUrl
      media(perPage: 12, sort: POPULARITY_DESC) {
        edges { characterRole node { title { romaji english } } }
      }
    }
  }
}`

interface AniCharacter {
  id: number
  name: { full: string }
  image?: { large?: string }
  siteUrl?: string
  media?: {
    edges?: {
      characterRole?: 'MAIN' | 'SUPPORTING' | 'BACKGROUND'
      node?: { title?: { romaji?: string; english?: string } }
    }[]
  }
}

// Herkunftswerk: das beliebteste Werk, in dem die Figur eine Hauptrolle hat.
// (Das beliebteste Werk allein ist oft nur ein Gastauftritt – so stand bei
// Kirino Kousaka „Eromanga Sensei“ statt „Oreimo“.)
function originTitle(c: AniCharacter): string | undefined {
  const edges = c.media?.edges ?? []
  const pick =
    edges.find((e) => e.characterRole === 'MAIN') ??
    edges.find((e) => e.characterRole === 'SUPPORTING') ??
    edges[0]
  return pick?.node?.title?.english || pick?.node?.title?.romaji || undefined
}

export async function searchAniListCharacters(q: string): Promise<CharacterResult[]> {
  const data = await gql<{ Page: { characters: AniCharacter[] } }>(CHAR_QUERY, { q })
  return data.Page.characters.map((c) => ({
    source: 'anilist',
    sourceId: String(c.id),
    name: c.name.full,
    image: c.image?.large,
    about: originTitle(c),
    url: c.siteUrl,
  }))
}

const STAFF_QUERY = `query ($q: String) {
  Page(perPage: 10) {
    staff(search: $q, sort: FAVOURITES_DESC) {
      id name { full } image { large } siteUrl primaryOccupations
    }
  }
}`

interface AniStaff {
  id: number
  name: { full: string }
  image?: { large?: string }
  siteUrl?: string
  primaryOccupations?: string[]
}

export async function searchAniListStaff(q: string): Promise<CharacterResult[]> {
  const data = await gql<{ Page: { staff: AniStaff[] } }>(STAFF_QUERY, { q })
  return data.Page.staff.map((p) => ({
    source: 'anilist',
    sourceId: `staff_${p.id}`,
    name: p.name.full,
    image: p.image?.large,
    about: p.primaryOccupations?.slice(0, 2).join(', ') || undefined,
    url: p.siteUrl,
  }))
}

// ─── Verknüpfte Werke (Fortsetzung, Nebengeschichte, Ableger, Vorlage …) ──

export interface AniRelation {
  relation: string
  work: Work
}

const RELATION_ORDER = [
  'PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'SPIN_OFF', 'ALTERNATIVE',
  'SOURCE', 'ADAPTATION', 'SUMMARY', 'COMPILATION', 'CONTAINS', 'OTHER', 'CHARACTER',
]

const RELATIONS_QUERY = `query ($id: Int) {
  Media(id: $id) {
    relations { edges { relationType node { ${MEDIA_FIELDS} type isAdult } } }
  }
}`

export async function fetchAniListRelations(work: Work): Promise<AniRelation[]> {
  const ext = work.external.id ?? ''
  let id: number | null = null
  let mediaType: 'ANIME' | 'MANGA' = work.type === 'anime' || work.type === 'film' ? 'ANIME' : 'MANGA'
  const m = work.external.source === 'anilist' ? ext.match(/^(ANIME|MANGA|SERIES)_(\d+)$/) : null
  if (m) {
    id = Number(m[2])
    if (m[1] === 'MANGA') mediaType = 'MANGA'
  } else if (mediaType === 'ANIME') {
    id = await findAniListSeriesId(work.title, work.year)
  } else {
    const hits = await searchAniList(work.title, 'MANGA')
    const hit = hits[0]?.external.id?.match(/^MANGA_(\d+)$/)
    id = hit ? Number(hit[1]) : null
  }
  if (id == null) return []
  const data = await gql<{
    Media: { relations?: { edges: { relationType: string; node: AniMedia & { type: 'ANIME' | 'MANGA'; isAdult?: boolean } }[] } }
  }>(RELATIONS_QUERY, { id })
  const rank = (r: string) => {
    const i = RELATION_ORDER.indexOf(r)
    return i < 0 ? 99 : i
  }
  return (data.Media.relations?.edges ?? [])
    .filter((e) => !e.node.isAdult)
    .sort((a, b) => rank(a.relationType) - rank(b.relationType))
    .map((e) => ({ relation: e.relationType, work: mapMedia(e.node, e.node.type) }))
}

// MyAnimeList-Nummer und Folgenzahl eines AniList-Werks (für Folgentitel von OVAs)
export async function aniListMalInfo(id: number): Promise<{ idMal?: number; episodes?: number }> {
  const d = await gql<{ Media: { idMal?: number | null; episodes?: number | null } | null }>(
    'query ($id: Int) { Media(id: $id) { idMal episodes } }',
    { id },
  )
  return { idMal: d.Media?.idMal ?? undefined, episodes: d.Media?.episodes ?? undefined }
}

// Stöbern: lange Listen seitenweise (50 je Seite)
const BROWSE_QUERY = `query ($page: Int, $type: MediaType, $sort: [MediaSort], $minPop: Int, $from: FuzzyDateInt, $to: FuzzyDateInt, $genres: [String], $tags: [String], $tagRank: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    media(type: $type, sort: $sort, isAdult: false, popularity_greater: $minPop, startDate_greater: $from, startDate_lesser: $to, genre_in: $genres, tag_in: $tags, minimumTagRank: $tagRank) {
      ${MEDIA_FIELDS}
    }
  }
}`

export async function browseAniList(
  type: 'ANIME' | 'MANGA',
  page: number,
  sort: 'beliebt' | 'trend' | 'best',
  range?: YearRange,
  genres?: Genre[],
): Promise<{ works: Work[]; hasMore: boolean }> {
  const g = aniGenreParams(genres)
  const s = sort === 'trend' ? ['TRENDING_DESC', 'POPULARITY_DESC'] : sort === 'best' ? ['SCORE_DESC'] : ['POPULARITY_DESC']
  const data = await gql<{ Page: { pageInfo: { hasNextPage: boolean }; media: AniMedia[] } }>(BROWSE_QUERY, {
    page,
    type,
    sort: s,
    // Bestbewertet nur mit genug Stimmen (sonst Nischentitel mit 3 Bewertungen) –
    // mit Jahresfilter weniger, ältere Jahrgänge haben weniger Stimmen
    minPop: sort === 'best' ? (hasRange(range) || genres?.length ? 4000 : 20000) : undefined,
    ...aniDates(range),
    ...g,
  })
  return {
    works: data.Page.media.map((m) => {
      const w = withTags(mapMedia(m, type), g.tags)
      return { ...w, description: shorten(w.description) }
    }),
    hasMore: data.Page.pageInfo.hasNextPage,
  }
}

// ─── Import ───────────────────────────────────────────────────────────────

// AniList erlaubt nur etwa 30 Anfragen je Minute – geduldig wiederholen
async function gqlPatient<T>(query: string, variables: Record<string, unknown>, onWait?: () => void): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await gql<T>(query, variables)
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      // Bei „zu viele Anfragen“ fehlen manchmal die Freigabe-Kopfzeilen → Netzwerkfehler
      if (i >= 4 || !/too many|429|failed to fetch|load failed|network/i.test(msg)) throw e
      onWait?.()
      await new Promise((r) => setTimeout(r, 20000))
    }
  }
}

export interface AniNode {
  id: number
  idMal?: number
  format?: string
  episodes?: number
  status?: string
  start: string // JJJJMMTT zum Sortieren
  title: string
  work: Work
  links: { id: number; format?: string }[] // Vorgänger und Fortsetzungen
}

type BatchMedia = AniMedia & {
  idMal?: number | null
  startDate?: { year?: number; month?: number; day?: number }
  relations?: { edges: { relationType: string; node: { id: number; type: string; format?: string } }[] }
}

const BATCH_QUERY = `query ($ids: [Int], $mal: [Int], $type: MediaType) {
  Page(perPage: 50) {
    media(id_in: $ids, idMal_in: $mal, type: $type) {
      idMal ${MEDIA_FIELDS.replace('startDate { year }', 'startDate { year month day }')}
      relations { edges { relationType node { id type format } } }
    }
  }
}`

// Bis zu 50 Werke auf einmal über die AniList- oder MyAnimeList-Nummer
export async function fetchAniListBatch(q: { ids?: number[]; mal?: number[] }, type: 'ANIME' | 'MANGA', onWait?: () => void): Promise<AniNode[]> {
  const data = await gqlPatient<{ Page: { media: BatchMedia[] } }>(BATCH_QUERY, { ids: q.ids, mal: q.mal, type }, onWait)
  return data.Page.media.map((m) => ({
    id: m.id,
    idMal: m.idMal ?? undefined,
    format: m.format,
    episodes: m.episodes ?? undefined,
    status: m.status,
    start: `${m.startDate?.year ?? 9999}${String(m.startDate?.month ?? 99).padStart(2, '0')}${String(m.startDate?.day ?? 99).padStart(2, '0')}`,
    title: m.title.english || m.title.romaji || 'Unbekannt',
    work: mapMedia(m, type),
    links: (m.relations?.edges ?? [])
      .filter((e) => (e.relationType === 'PREQUEL' || e.relationType === 'SEQUEL') && e.node.type === type)
      .map((e) => ({ id: e.node.id, format: e.node.format })),
  }))
}

// Mehrere Titel in einer Anfrage suchen (je 5)
export async function searchAniListMany(titles: string[], type: 'ANIME' | 'MANGA', onWait?: () => void): Promise<Work[][]> {
  const vars = Object.fromEntries(titles.map((t, i) => [`q${i}`, t]))
  const query = `query (${titles.map((_, i) => `$q${i}: String`).join(', ')}) {
    ${titles.map((_, i) => `a${i}: Page(perPage: 6) { media(search: $q${i}, type: ${type}, isAdult: false, sort: [SEARCH_MATCH]) { ${MEDIA_FIELDS} } }`).join('\n')}
  }`
  const data = await gqlPatient<Record<string, { media: AniMedia[] }>>(query, vars, onWait)
  return titles.map((_, i) => (data[`a${i}`]?.media ?? []).map((m) => mapMedia(m, type)))
}

const USER_QUERY = `query ($n: String, $t: MediaType) {
  MediaListCollection(userName: $n, type: $t) {
    lists { isCustomList entries {
      status score(format: POINT_10_DECIMAL) progress progressVolumes notes
      startedAt { year month day } completedAt { year month day }
      media { id idMal type format title { romaji english } }
    } }
  }
}`

// Öffentliche Listen eines AniList-Nutzers
export async function fetchAniListUser(name: string): Promise<{ anime: unknown; manga: unknown }> {
  const one = (t: string) => gqlPatient<{ MediaListCollection: unknown }>(USER_QUERY, { n: name, t }).then((d) => d.MediaListCollection)
  try {
    return { anime: await one('ANIME'), manga: await one('MANGA') }
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    if (/not found/i.test(msg)) throw new Error(`Bei AniList gibt es niemanden namens „${name}“.`)
    if (/private/i.test(msg)) throw new Error('Diese AniList-Liste ist privat. Stell sie dort kurz auf öffentlich.')
    throw new Error('AniList antwortet gerade nicht – bitte später noch einmal.')
  }
}

// ─── Figuren eines Werks (Sammlungen) ─────────────────────────────────────

const CAST_QUERY = `query ($id: Int, $idMal: Int, $type: MediaType, $page: Int) {
  Media(id: $id, idMal: $idMal, type: $type) {
    characters(sort: [ROLE, RELEVANCE, ID], page: $page, perPage: 25) {
      pageInfo { hasNextPage }
      nodes { id name { full } image { large } siteUrl }
    }
  }
}`

export async function fetchAniListCast(q: { id?: number; idMal?: number; manga?: boolean }, title: string): Promise<CharacterResult[]> {
  const out: CharacterResult[] = []
  for (let page = 1; page <= 3; page++) {
    const d = await gql<{ Media: { characters: { pageInfo: { hasNextPage: boolean }; nodes: AniCharacter[] } } }>(CAST_QUERY, {
      id: q.id,
      idMal: q.idMal,
      type: q.idMal ? (q.manga ? 'MANGA' : 'ANIME') : undefined,
      page,
    })
    for (const c of d.Media.characters.nodes) out.push({ source: 'anilist', sourceId: String(c.id), name: c.name.full, image: c.image?.large, about: title, url: c.siteUrl })
    if (!d.Media.characters.pageInfo.hasNextPage) break
  }
  return out
}
