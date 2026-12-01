// Figuren aus Filmen, Serien und Spielen (für Sammlungen):
//   Serien  → TVmaze-Besetzung (hat fast immer ein Bild der Figur selbst)
//   Filme   → TMDB-Besetzung (Bild der Darstellerin/des Darstellers)
//   Spiele  → IGDB-Figuren · Anime/Manga → AniList · Visual Novels → VNDB
//   Nach Namen → Wikidata kennt die Figur und ihre Werke, von dort zur Besetzung

import { judge } from '../lookup'
import { invokeFunction } from '../supabase'
import type { CharacterResult, Work } from '../types'
import { normTitle } from '../utils'
import { fetchAniListCast } from './anilist'
import { fetchTmdbCollection } from './tmdb'
import { searchShows } from './tvmaze'
import { vndbCast } from './vndb'

const IMG = 'https://image.tmdb.org/t/p/w185'
const TVMAZE = 'https://api.tvmaze.com'

async function ask<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await invokeFunction<{ data: T }>('figuren', body)
  if (!data) throw new Error(error ?? 'Server nicht erreichbar')
  return data.data
}

// „Woody (voice)“, „Self“, „Tony Stark / Iron Man (uncredited)“ → lesbarer Name
function cleanName(raw: string): string {
  return raw
    .replace(/\s*\((?:voice|voice over|stimme|uncredited|credit only|archive footage|singing voice|english version|motion capture|as [^)]*|ungenannt)[^)]*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
const NO_FIGURE = /^(self|himself|herself|themselves|narrator|additional voices?|erzähler(in)?|various|extra|host|moderator(in)?|guest)$|\bself\b|^(voice|announcer)\b/i

interface TmdbCast {
  id: number
  character: string
  actor: string
  profile?: string | null
  order?: number
  popularity?: number
}
const castCache = new Map<string, Promise<TmdbCast[]>>()

// Mehrere Werke in einer Anfrage, jedes nur einmal je Sitzung
async function tmdbCasts(keys: string[]): Promise<Map<string, TmdbCast[]>> {
  const need = keys.filter((k) => !castCache.has(k)).slice(0, 12)
  if (need.length) {
    const p = ask<Record<string, TmdbCast[]>>({ service: 'besetzung', keys: need })
    for (const k of need) {
      const one = p.then((d) => d[k] ?? [])
      one.catch(() => castCache.delete(k))
      castCache.set(k, one)
    }
  }
  const out = new Map<string, TmdbCast[]>()
  for (const k of keys) {
    const c = castCache.get(k)
    if (c) out.set(k, await c.catch(() => []))
  }
  return out
}

interface TvCast {
  person: { id: number; name: string; image?: { medium?: string; original?: string } | null }
  character: { id: number; name: string; url?: string; image?: { medium?: string; original?: string } | null }
  voice?: boolean
}
const tvCache = new Map<string, Promise<TvCast[]>>()
function tvCast(id: string): Promise<TvCast[]> {
  let p = tvCache.get(id)
  if (!p) {
    p = fetch(`${TVMAZE}/shows/${id}/cast`).then((r) => {
      if (!r.ok) throw new Error(`TVmaze-Fehler (${r.status})`)
      return r.json() as Promise<TvCast[]>
    })
    p.catch(() => tvCache.delete(id))
    tvCache.set(id, p)
  }
  return p
}

function fromTv(list: TvCast[], show: string): CharacterResult[] {
  const seen = new Set<string>()
  const out: CharacterResult[] = []
  for (const c of list) {
    const name = cleanName(c.character.name)
    const k = normTitle(name)
    if (!k || NO_FIGURE.test(name) || seen.has(k)) continue
    // Sehr lange Gastlisten (Die Simpsons: 1400 Rollen): ohne Bild nur die ersten
    if (out.length >= 80 && !c.character.image) continue
    if (out.length >= 260) break
    seen.add(k)
    out.push({
      source: 'tvmaze',
      sourceId: `char_${c.character.id}`,
      name,
      // Zeichentrick: das Foto der Sprecherin wäre irreführend
      image: c.character.image?.medium ?? (c.voice ? undefined : c.person.image?.medium),
      about: [show, c.voice ? undefined : c.person.name].filter(Boolean).join(' · '),
      url: c.character.url,
    })
  }
  return out
}

function fromTmdb(list: TmdbCast[], work: { title: string; image?: string; animated?: boolean }): CharacterResult[] {
  const seen = new Set<string>()
  const out: CharacterResult[] = []
  for (const c of list) {
    for (const part of [cleanName(c.character)]) {
      const k = normTitle(part)
      if (!k || NO_FIGURE.test(part) || seen.has(k)) continue
      seen.add(k)
      out.push({
        source: 'tmdb',
        sourceId: `char_${c.id}_${k}`,
        name: part,
        // Animationsfilm: Cover statt Foto der Stimme
        image: work.animated ? work.image : c.profile ? `${IMG}${c.profile}` : undefined,
        about: [work.title, work.animated ? undefined : c.actor].filter(Boolean).join(' · '),
      })
    }
  }
  return out
}

const isAnimated = (w: Pick<Work, 'genres'>) => w.genres.some((g) => /^animation$/i.test(g))

// ─── Figuren eines Werks ──────────────────────────────────────────────────

export const CAST_TYPES: Work['type'][] = ['film', 'serie', 'anime', 'manga', 'lightnovel', 'spiel', 'visualnovel']

export async function castOf(w: Work): Promise<CharacterResult[]> {
  const id = w.external.id ?? ''
  const src = w.external.source
  // Filmreihe: Figuren aller Teile, die häufigsten zuerst
  const coll = src === 'tmdb' ? id.match(/^collection_(\d+)/) : null
  if (coll) {
    const c = await fetchTmdbCollection(Number(coll[1]))
    const parts = c.parts.slice(0, 12)
    const casts = await tmdbCasts(parts.map((p) => p.external.id!))
    const all = new Map<string, { r: CharacterResult; n: number; pos: number }>()
    for (const p of parts) {
      fromTmdb(casts.get(p.external.id!) ?? [], { title: p.title, image: p.image, animated: isAnimated(p) }).forEach((r, i) => {
        const k = normTitle(r.name)
        const x = all.get(k)
        if (x) x.n++
        else all.set(k, { r, n: 1, pos: i })
      })
    }
    return [...all.values()].sort((a, b) => b.n - a.n || a.pos - b.pos).map((x) => x.r).slice(0, 150)
  }
  if (src === 'tvmaze' && id) return fromTv(await tvCast(id), w.title)
  if (w.episodeRef?.source === 'tvmaze' && w.type === 'serie') return fromTv(await tvCast(w.episodeRef.id), w.title)
  if (src === 'tmdb' && /^movie_\d+$/.test(id)) return fromTmdb((await tmdbCasts([id])).get(id) ?? [], { title: w.title, image: w.image, animated: isAnimated(w) })
  if (src === 'tmdb' && /^tv_\d+$/.test(id)) {
    // Serie: bei TVmaze gibt es Bilder der Figuren
    const list = await searchShows(w.titleEn ?? w.title).catch(() => [])
    const j = judge(list, w.titleEn ?? w.title, w.year)
    if (j?.r.sure && j.r.work.external.id) {
      const tv = fromTv(await tvCast(j.r.work.external.id).catch(() => []), w.title)
      if (tv.length >= 3) return tv
    }
    return fromTmdb((await tmdbCasts([id])).get(id) ?? [], { title: w.title, image: w.image, animated: isAnimated(w) })
  }
  const ani = src === 'anilist' ? id.match(/^(ANIME|MANGA|SERIES)_(\d+)$/) : null
  if (ani) return fetchAniListCast({ id: Number(ani[2]) }, w.title)
  if (src === 'jikan') {
    const m = id.match(/^(manga_)?(\d+)$/)
    if (m) return fetchAniListCast({ idMal: Number(m[2]), manga: !!m[1] }, w.title)
  }
  if (src === 'igdb' && /^\d+$/.test(id)) return (await ask<IgdbChar[]>({ service: 'spielfiguren', game: Number(id) })).map((c) => fromIgdb(c, w.title)).sort((a, b) => Number(!!b.image) - Number(!!a.image))
  if (src === 'vndb') return vndbCast(id, w.title)
  return []
}

// ─── Spielfiguren ─────────────────────────────────────────────────────────

interface IgdbChar {
  id: number
  name: string
  url?: string
  mug_shot?: { image_id?: string }
  games?: { name: string; total_rating_count?: number }[]
}

function fromIgdb(c: IgdbChar, game?: string): CharacterResult {
  const top = [...(c.games ?? [])].sort((a, b) => (b.total_rating_count ?? 0) - (a.total_rating_count ?? 0))[0]
  return {
    source: 'igdb',
    sourceId: `char_${c.id}`,
    name: cleanName(c.name),
    image: c.mug_shot?.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${c.mug_shot.image_id}.jpg` : undefined,
    about: game ?? top?.name,
    url: c.url,
  }
}

export async function searchGameCharacters(q: string): Promise<CharacterResult[]> {
  const list = await ask<IgdbChar[]>({ service: 'spielfiguren', query: q })
  return list
    .filter((c) => !/\((voice|performance)\)/i.test(c.name))
    .map((c) => fromIgdb(c))
    .sort((a, b) => Number(!!b.image) - Number(!!a.image))
    .slice(0, 12)
}

// ─── Personen (TMDB) ──────────────────────────────────────────────────────

const JOB: Record<string, string> = { Acting: 'Schauspiel', Directing: 'Regie', Writing: 'Drehbuch', Production: 'Produktion', Sound: 'Musik & Ton', Creator: 'Serienschöpfer:in', Camera: 'Kamera' }

export async function searchTmdbPeople(q: string): Promise<CharacterResult[]> {
  const list = await ask<
    { id: number; name: string; profile_path?: string | null; known_for_department?: string; popularity?: number; known_for?: { title?: string; name?: string }[] }[]
  >({ service: 'personen', query: q })
  return list
    .filter((p) => p.profile_path || p.known_for?.length)
    .map((p) => ({
      source: 'tmdb' as const,
      sourceId: `person_${p.id}`,
      name: p.name,
      image: p.profile_path ? `${IMG}${p.profile_path}` : undefined,
      about: [JOB[p.known_for_department ?? ''] ?? p.known_for_department, (p.known_for ?? []).slice(0, 2).map((k) => k.title ?? k.name).filter(Boolean).join(', ')].filter(Boolean).join(' · ') || undefined,
      url: `https://www.themoviedb.org/person/${p.id}`,
    }))
}

// ─── Nach Namen (Wikidata) ────────────────────────────────────────────────

const WD = 'https://www.wikidata.org/w/api.php?format=json&origin=*&'
interface WdEntity {
  id: string
  labels?: Record<string, { value: string }>
  aliases?: Record<string, { value: string }[]>
  claims?: Record<string, { mainsnak?: { datavalue?: { value?: unknown } } }[]>
}
async function wd<T>(params: string): Promise<T> {
  const r = await fetch(WD + params)
  if (!r.ok) throw new Error(`Wikidata-Fehler (${r.status})`)
  return (await r.json()) as T
}
const claim = (e: WdEntity, p: string): string[] =>
  (e.claims?.[p] ?? [])
    .map((c) => c.mainsnak?.datavalue?.value)
    .map((v) => (typeof v === 'string' ? v : (v as { id?: string } | undefined)?.id))
    .filter((v): v is string => !!v)
// „mul“: Wikidata-Beschriftung für alle Sprachen
const label = (e: WdEntity) => e.labels?.de?.value ?? e.labels?.mul?.value ?? e.labels?.en?.value

// Figur, Trick- oder Romanfigur … (keine Orte, Waffen, Gruppen)
const FIGURE_KINDS = new Set([
  'Q95074', 'Q15632617', 'Q15773317', 'Q15773347', 'Q3658341', 'Q1114461', 'Q1569167', 'Q15711870', 'Q80447738', 'Q87576284', 'Q15298259', 'Q30061417', 'Q22074477', 'Q51724', 'Q19324463', 'Q17624054', 'Q4271324', 'Q15720625', 'Q24199478', 'Q33125444', 'Q23831827', 'Q65770283',
])

// Passt der Name in der Besetzung zur gesuchten Figur? 4 genau der Name, 3 ein
// anderer Name der Figur, 2 enthält, 1 nur Vorname
function nameFit(cast: string, names: string[], main: string[]): number {
  const parts = cast.split(/\s*\/\s*|,\s+/).map(normTitle).filter(Boolean)
  let best = 0
  for (const n of names) {
    const words = n.split(' ')
    for (const p of parts) {
      if (main.includes(p)) return 4
      if (p === n) best = Math.max(best, 3)
      const pw = p.split(' ')
      if (words.length > 1 && words.every((w) => pw.includes(w))) best = Math.max(best, 2)
      else if (pw.length === 1 && p.length >= 4 && words.includes(p)) best = Math.max(best, 1)
    }
  }
  return best
}

// Beschreibungen von Figuren („fiktive Figur aus …“, „Person in der Fernsehserie …“)
const MAYBE = /figur|charakter|character|fi[kc]ti|person (in|aus)|protagonist|superheld|superhero|hauptrolle|held/i

// Nummern der Werke bei TVmaze und TMDB – eine kleine Abfrage statt ganzer Datensätze
interface WorkRef {
  title?: string
  tv?: string
  movie?: string
}
async function workRefs(ids: string[]): Promise<Record<string, WorkRef>> {
  if (!ids.length) return {}
  const out: Record<string, WorkRef> = {}
  try {
    const q = `SELECT ?w ?wLabel ?tv ?movie WHERE { VALUES ?w { ${ids.map((i) => `wd:${i}`).join(' ')} } OPTIONAL { ?w wdt:P8600 ?tv } OPTIONAL { ?w wdt:P4947 ?movie } SERVICE wikibase:label { bd:serviceParam wikibase:language "de,mul,en". } }`
    const r = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) })
    if (!r.ok) throw new Error(String(r.status))
    const d = (await r.json()) as { results: { bindings: Record<string, { value: string } | undefined>[] } }
    for (const b of d.results.bindings) {
      const id = b.w!.value.split('/').pop()!
      const t = b.wLabel?.value
      out[id] = { title: t && !/^Q\d+$/.test(t) ? t : out[id]?.title, tv: b.tv?.value ?? out[id]?.tv, movie: b.movie?.value ?? out[id]?.movie }
    }
    return out
  } catch {
    const e = (await wd<{ entities: Record<string, WdEntity> }>(`action=wbgetentities&props=claims|labels&languages=de|en|mul&ids=${ids.slice(0, 30).join('|')}`)).entities
    for (const [id, w] of Object.entries(e)) out[id] = { title: label(w), tv: claim(w, 'P8600')[0], movie: claim(w, 'P4947')[0] }
    return out
  }
}

export async function searchFigures(q: string): Promise<CharacterResult[]> {
  const named_ = wd<{ query?: { search?: { title: string }[] } }>(
    `action=query&list=search&srlimit=8&srprop=&srsearch=${encodeURIComponent(`${q.replace(/["|:]/g, ' ')} haswbstatement:P31=Q15632617|P31=Q15773317|P31=Q15773347|P31=Q15711870|P31=Q95074`)}`,
  ).catch(() => ({ query: { search: [] } }))
  const found = await wd<{ search?: { id: string; description?: string }[] }>(`action=wbsearchentities&type=item&language=de&uselang=de&limit=14&search=${encodeURIComponent(q)}`)
  // Nur Figuren: findet auch „Dwight“ (sonst verdrängt von Menschen und Orten)
  const named = await named_
  const ids = [...new Set([...(found.search ?? []).filter((s) => !s.description || MAYBE.test(s.description)).map((s) => s.id), ...(named.query?.search ?? []).map((s) => s.title)])].slice(0, 14)
  if (!ids.length) return []
  const ents = await wd<{ entities: Record<string, WdEntity> }>(`action=wbgetentities&props=claims|labels|aliases&languages=de|en|mul&ids=${ids.join('|')}`)
  const figures = ids
    .map((i) => ents.entities[i])
    .filter((e): e is WdEntity => !!e && claim(e, 'P31').some((k) => FIGURE_KINDS.has(k)) && (claim(e, 'P1441').length > 0 || claim(e, 'P4584').length > 0 || claim(e, 'P1080').length > 0))
    .slice(0, 6)
  if (!figures.length) return []

  // Werke der Figuren samt Nummern bei TVmaze und TMDB
  const worksOf = new Map(figures.map((f) => [f.id, [...new Set([...claim(f, 'P1441'), ...claim(f, 'P4584')])].slice(0, 14)]))
  const workIds = [...new Set([...worksOf.values()].flat())].slice(0, 50)
  const works = await workRefs(workIds)

  // Besetzungen gesammelt laden
  const movieKeys: string[] = []
  const tvIds: string[] = []
  for (const f of figures) {
    let m = 0
    let t = 0
    for (const wid of worksOf.get(f.id)!) {
      const w = works[wid]
      if (!w) continue
      const { tv, movie } = w
      if (tv && t < 2 && !tvIds.includes(tv)) {
        tvIds.push(tv)
        t++
      }
      if (movie && m < 5 && movieKeys.length < 12 && !movieKeys.includes(`movie_${movie}`)) {
        movieKeys.push(`movie_${movie}`)
        m++
      }
    }
  }
  const [movies, ...tvs] = await Promise.all([
    movieKeys.length ? tmdbCasts(movieKeys).catch(() => new Map<string, TmdbCast[]>()) : Promise.resolve(new Map<string, TmdbCast[]>()),
    ...tvIds.map((id) => tvCast(id).catch(() => [] as TvCast[])),
  ])

  const out: CharacterResult[] = []
  for (const f of figures) {
    const title = label(f)
    if (!title) continue
    const main = [f.labels?.de?.value, f.labels?.en?.value, f.labels?.mul?.value].filter((x): x is string => !!x).map(normTitle)
    const names = [...new Set([f.labels?.de?.value, f.labels?.en?.value, f.labels?.mul?.value, ...(f.aliases?.mul ?? []).map((a) => a.value), ...(f.aliases?.en ?? []).map((a) => a.value), ...(f.aliases?.de ?? []).map((a) => a.value)].filter((x): x is string => !!x).map(normTitle))].filter((n) => n.length >= 3)
    const hits: { image?: string; who?: string; work?: string; fit: number; tv: boolean }[] = []
    for (const wid of worksOf.get(f.id)!) {
      const w = works[wid]
      if (!w) continue
      const { tv, movie } = w
      if (tv && tvIds.includes(tv)) {
        const c = tvs[tvIds.indexOf(tv)]!.map((x) => ({ x, fit: nameFit(cleanName(x.character.name), names, main) })).filter((x) => x.fit >= 1).sort((a, b) => b.fit - a.fit)[0]
        if (c) hits.push({ image: c.x.character.image?.medium ?? (c.x.voice ? undefined : c.x.person.image?.medium), who: c.x.voice ? undefined : c.x.person.name, work: w.title, fit: c.fit, tv: true })
      }
      const list = movie ? movies.get(`movie_${movie}`) : undefined
      if (list) {
        const c = list.map((x) => ({ x, fit: nameFit(cleanName(x.character), names, main) })).filter((x) => x.fit >= 1).sort((a, b) => b.fit - a.fit || (a.x.order ?? 99) - (b.x.order ?? 99))[0]
        const voice = c && /\((voice|stimme)/i.test(c.x.character)
        if (c) hits.push({ image: !voice && c.x.profile ? `${IMG}${c.x.profile}` : undefined, who: voice ? undefined : c.x.actor, work: w.title, fit: c.fit, tv: false })
      }
    }
    // Serienbild der Figur zuerst; verschiedene Darsteller als eigene Treffer („Joker (Heath Ledger)“)
    hits.sort((a, b) => Number(!!b.image) - Number(!!a.image) || b.fit - a.fit || Number(b.tv) - Number(a.tv))
    const byActor = new Map<string, (typeof hits)[number]>()
    for (const h of hits) if (h.image && !byActor.has(h.who ?? '')) byActor.set(h.who ?? '', h)
    const list = [...byActor.values()].slice(0, 6)
    if (list.length) {
      for (const [i, h] of list.entries())
        out.push({
          source: 'wikidata',
          sourceId: `${f.id}_${i}`,
          name: list.length > 1 && h.who ? `${title} (${h.who})` : title,
          image: h.image,
          about: [h.work, list.length > 1 ? undefined : h.who].filter(Boolean).join(' · ') || undefined,
          url: `https://www.wikidata.org/wiki/${f.id}`,
        })
    } else {
      const pic = claim(f, 'P18')[0]
      out.push({
        source: 'wikidata',
        sourceId: f.id,
        name: title,
        image: pic ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(pic)}?width=200` : undefined,
        about: hits[0]?.work ?? works[worksOf.get(f.id)![0] ?? '']?.title,
        url: `https://www.wikidata.org/wiki/${f.id}`,
      })
    }
  }
  return out
}
