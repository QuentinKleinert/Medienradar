// Medienradar: Proxy für alle Quellen, die einen Schlüssel brauchen (TMDB,
// IGDB/Twitch, Google Books, Comic Vine, AnimeSchedule, Metron) oder keine
// Browser-Anfragen erlauben (MangaUpdates). Jikan dient als Ausweichroute.
// Alle Schlüssel liegen als Secrets auf dem Server – Nutzer der App müssen
// nie einen Schlüssel eintragen. Es werden nur feste Zieladressen angesprochen.
import "jsr:@supabase/functions-js/edge-runtime.d.ts"

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

const UA = 'MedienradarApp/1.0 (personal, non-commercial)'

function tfetch(url: string, init: RequestInit = {}, ms = 8000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ms) })
}

// Secret über bevorzugte Namen finden; notfalls über ein Namensmuster, damit
// eine leicht abweichende Benennung im Dashboard trotzdem funktioniert.
function secret(names: string[], pattern?: RegExp): string | undefined {
  for (const n of names) {
    const v = Deno.env.get(n)
    if (v) return v.trim()
  }
  if (pattern) {
    const all = Deno.env.toObject()
    const name = Object.keys(all).find((k) => pattern.test(k))
    if (name && all[name]) return all[name].trim()
  }
  return undefined
}

const tmdbSecret = () => secret(['TMDB_API_KEY', 'TMDB_KEY', 'TMDB_TOKEN', 'TMDB_READ_ACCESS_TOKEN'], /tmdb/i)
const booksSecret = () => secret(['GOOGLE_BOOKS_API_KEY', 'GOOGLE_BOOKS_KEY'], /google.*books|books.*google/i)
const twitchId = () => secret(['TWITCH_CLIENT_ID'], /twitch.*id|igdb.*id/i)
const twitchSecret = () => secret(['TWITCH_CLIENT_SECRET'], /twitch.*secret|igdb.*secret/i)
const comicvineSecret = () => secret(['COMICVINE_API_KEY'], /comic.?vine/i)
const animescheduleSecret = () => secret(['ANIMESCHEDULE_TOKEN'], /anime.?schedule/i)
const metronUser = () => secret(['METRON_USER'], /metron.*user/i)
const metronPass = () => secret(['METRON_PASS', 'METRON_PASSWORD'], /metron.*pass/i)

// IGDB: App-Token von Twitch holen und im Modul-Scope zwischenspeichern
let igdbToken: { token: string; expires: number } | null = null
async function getIgdbToken(id: string, sec: string): Promise<string> {
  if (igdbToken && igdbToken.expires > Date.now() + 60000) return igdbToken.token
  const res = await tfetch(
    `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(id)}&client_secret=${encodeURIComponent(sec)}&grant_type=client_credentials`,
    { method: 'POST' },
  )
  if (!res.ok) throw new Error(`Twitch-Anmeldung fehlgeschlagen (${res.status}) – Client-ID/Secret prüfen`)
  const data = await res.json()
  igdbToken = { token: data.access_token, expires: Date.now() + data.expires_in * 1000 }
  return igdbToken.token
}

const GAME_FIELDS = 'name,first_release_date,genres.name,summary,cover.image_id,url,involved_companies.company.name,involved_companies.developer,total_rating_count,themes.name'

async function igdb(id: string, token: string, endpoint: string, body: string): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await tfetch(`https://api.igdb.com/v4/${endpoint}`, {
    method: 'POST',
    headers: { 'Client-ID': id, Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
    body,
  })
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => null) }
}

function tmdbRequest(key: string, path: string): Promise<Response> {
  // v4-Lesetoken (JWT) per Header, v3-Key per Parameter
  const isToken = key.startsWith('eyJ')
  const sep = path.includes('?') ? '&' : '?'
  const url = `https://api.themoviedb.org/3${path}${isToken ? '' : `${sep}api_key=${encodeURIComponent(key)}`}`
  return tfetch(url, { headers: isToken ? { Authorization: `Bearer ${key}` } : {} })
}

function status() {
  return {
    tmdb: !!tmdbSecret(),
    igdb: !!twitchId() && !!twitchSecret(),
    googlebooks: !!booksSecret(),
    comicvine: !!comicvineSecret(),
    animeschedule: !!animescheduleSecret(),
    metron: !!metronUser() && !!metronPass(),
    groq: !!secret(['GROQ_API_KEY'], /groq/i),
  }
}

function missing(what: string): Response {
  return json({ error: `${what} ist auf dem Server noch nicht eingerichtet.`, missingSecret: true }, 503)
}

// Signale für „Spiele im Trend“ (IGDB popularity_types) mit Gewicht:
// 3 = gerade gespielt (IGDB), 5 = meiste Spieler in 24 h (Steam),
// 2 = „will ich spielen“ (IGDB, erfasst kommende Spiele)
const GAME_TREND_SIGNALS: [number, number][] = [[3, 1], [5, 1], [2, 0.6]]

interface TrendGame {
  id: number
  total_rating_count?: number
  hypes?: number
  version_parent?: number
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405)
  try {
    const { service, query, path, kind, id: rawId, ids: rawIds, collectionIds: rawCollIds, keys: rawKeys, page: rawPage, sort: rawSort, from: rawFrom, to: rawTo, genres: rawGenres, themes: rawThemes, keywords: rawKeywords, many } = await req.json()
    // Erscheinungsjahr (Stöbern): nur ganze Jahre, sonst ignoriert
    const yearOf = (v: unknown) => {
      const n = Math.floor(Number(v))
      return Number.isFinite(n) && n >= 1870 && n <= 2100 ? n : undefined
    }
    const yFrom = yearOf(rawFrom)
    const yTo = yearOf(rawTo)
    const hasYear = !!(yFrom || yTo)
    // Genres als Gruppen von Nummern: innerhalb einer Gruppe „oder“, zwischen Gruppen „und“
    const groupsOf = (v: unknown): number[][] =>
      (Array.isArray(v) ? v : [])
        .slice(0, 8)
        .map((g) => (Array.isArray(g) ? g : [g]).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 8))
        .filter((g) => g.length > 0)
    const gGroups = groupsOf(rawGenres)
    const tGroups = groupsOf(rawThemes)
    const kGroups = groupsOf(rawKeywords)
    const hasGenre = gGroups.length + tGroups.length + kGroups.length > 0
    // TMDB kann nur „alle“ (Komma) oder „eines davon“ (|), nicht gemischt
    const tmdbList = (gs: number[][]) => (gs.length === 1 ? gs[0].join('|') : [...new Set(gs.map((g) => g[0]))].join(','))
    const tmdbGenres = (p: URLSearchParams) => {
      if (gGroups.length) p.set('with_genres', tmdbList(gGroups))
      if (kGroups.length) p.set('with_keywords', tmdbList(kGroups))
    }
    const igdbGenres = [
      ...gGroups.map((g) => `genres = (${g.join(',')})`),
      ...tGroups.map((g) => `themes = (${g.join(',')})`),
    ]

    if (service === 'status') return json(status())

    // Jikan-Ausweichroute: nur lesende Such-/Detailpfade
    if (service === 'jikan') {
      const p = String(path ?? '')
      if (!/^\/(anime|manga|characters|people)(\/\d+\/episodes)?(\?[\w=&%.+\-]*)?$/.test(p)) {
        return json({ error: 'Pfad nicht erlaubt' }, 400)
      }
      const res = await tfetch(`https://api.jikan.moe/v4${p}`, { headers: { 'User-Agent': UA } }, 6000)
      const data = await res.json()
      if (!res.ok) return json({ error: `Jikan-Fehler (${res.status})` }, res.status)
      return json({ data })
    }

    // ── Trends (ohne Suchbegriff) ──

    // Filme oder Serien, die diese Woche gefragt sind
    if (service === 'tmdb_trending') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const what = kind === 'tv' ? 'tv' : 'movie'
      const res = await tmdbRequest(key, `/trending/${what}/week?language=de-DE`)
      const data = await res.json()
      if (!res.ok) return json({ error: `TMDB-Fehler (${res.status})` }, res.status)
      // media_type ergänzen, damit der Client dieselbe Zuordnung wie bei der Suche nutzt
      const results = (data.results ?? []).map((r: Record<string, unknown>) => ({ ...r, media_type: r.media_type ?? what }))
      return json({ data: results })
    }

    // ── Filmreihen (TMDB „Collections“, z. B. John Wick Filmreihe) ──

    // Einzelner Film → zu welcher Reihe gehört er?
    if (service === 'tmdb_movie' || service === 'tmdb_collection') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return json({ error: 'id fehlt' }, 400)
      const pathPart = service === 'tmdb_movie' ? `/movie/${id}` : `/collection/${id}`
      const res = await tmdbRequest(key, `${pathPart}?language=de-DE`)
      const data = await res.json()
      if (!res.ok) return json({ error: `TMDB-Fehler (${res.status})` }, res.status)
      return json({ data })
    }

    // Filmreihen, zu denen gefundene Filme gehören (Batman Begins → „The Dark
    // Knight Filmreihe“), plus per Name gefundene Reihen – samt Regie, damit
    // man ähnlich benannte Reihen unterscheiden kann
    if (service === 'tmdb_collections_for_movies') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const posInts = (v: unknown, max: number): number[] =>
        (Array.isArray(v) ? v : [])
          .map(Number)
          .filter((n: number) => Number.isInteger(n) && n > 0)
          .slice(0, max)
      // many: „Nur Reihen“ – mehr Reihen, dafür ohne Regie
      const ids = posInts(rawIds, many ? 20 : 6)
      const direct = posInts(rawCollIds, many ? 12 : 3)
      const getJson = async (p: string) => {
        try {
          const r = await tmdbRequest(key, p)
          return r.ok ? await r.json() : null
        } catch {
          return null
        }
      }
      const movies = await Promise.all(ids.map((id: number) => getJson(`/movie/${id}?language=de-DE`)))
      const fromMovies = movies.map((m) => m?.belongs_to_collection?.id).filter((x): x is number => !!x)
      const collIds = [...new Set([...fromMovies, ...direct])].slice(0, many ? 20 : 4)
      const colls = await Promise.all(collIds.map((cid) => getJson(`/collection/${cid}?language=de-DE`)))
      if (many) return json({ data: colls.filter(Boolean) })
      const out = await Promise.all(
        colls.filter(Boolean).map(async (c) => {
          // Regie der ersten sechs Filme reicht zum Unterscheiden (spart Abrufe)
          const parts: { id: number; release_date?: string }[] = [...(c.parts ?? [])]
            .sort((a: { release_date?: string }, b: { release_date?: string }) =>
              (a.release_date || '9999').localeCompare(b.release_date || '9999'),
            )
            .slice(0, 6)
          const perPart = await Promise.all(
            parts.map(async (p) => {
              const cr = await getJson(`/movie/${p.id}/credits`)
              return ((cr?.crew ?? []) as { job?: string; name: string }[]).filter((x) => x.job === 'Director').map((x) => x.name)
            }),
          )
          const directors: string[] = []
          for (const list of perPart) for (const d of list) if (!directors.includes(d)) directors.push(d)
          return { ...c, directors }
        }),
      )
      return json({ data: out })
    }

    // Englische und deutsche Titel für Filme, Serien und Filmreihen
    // („Selbst ist die Braut“ ↔ „The Proposal“), damit man wählen kann
    if (service === 'tmdb_titles') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const items = (Array.isArray(rawKeys) ? rawKeys : [])
        .map(String)
        .filter((k: string) => /^(movie|tv|collection)_\d+$/.test(k))
        .slice(0, 40)
      const getJson = async (p: string) => {
        try {
          const r = await tmdbRequest(key, p)
          return r.ok ? await r.json() : null
        } catch {
          return null
        }
      }
      type Tr = { iso_639_1: string; iso_3166_1: string; data?: { title?: string; name?: string } }
      const out: Record<string, { en?: string; de?: string; original?: string; lang?: string }> = {}
      // In Zehnergruppen, um TMDB nicht zu überfluten
      for (let i = 0; i < items.length; i += 10) {
        await Promise.all(
          items.slice(i, i + 10).map(async (k: string) => {
            const [kindPart, id] = k.split('_')
            if (kindPart === 'collection') {
              const [en, de] = await Promise.all([
                getJson(`/collection/${id}?language=en-US`),
                getJson(`/collection/${id}?language=de-DE`),
              ])
              if (en || de) out[k] = { en: en?.name || undefined, de: de?.name || undefined }
              return
            }
            const d = await getJson(`/${kindPart}/${id}?append_to_response=translations`)
            if (!d) return
            const tr: Tr[] = d.translations?.translations ?? []
            const pick = (lang: string, region: string) => {
              const list = tr.filter((t) => t.iso_639_1 === lang)
              const best = list.find((t) => t.iso_3166_1 === region) ?? list[0]
              return (best?.data?.title || best?.data?.name || '').trim() || undefined
            }
            const original: string | undefined = kindPart === 'movie' ? d.original_title : d.original_name
            out[k] = {
              // ohne Sprachangabe liefert TMDB den US-Titel (sonst den Originaltitel)
              en: pick('en', 'US') ?? (kindPart === 'movie' ? d.title : d.name) ?? undefined,
              de: pick('de', 'DE') ?? (d.original_language === 'de' ? original : undefined),
              original,
              lang: d.original_language,
            }
          }),
        )
      }
      return json({ data: out })
    }

    // Filme zu einem TMDB-Schlagwort (z. B. „marvel cinematic universe (mcu)“) –
    // für Franchises, die TMDB nicht als eine Filmreihe führt
    if (service === 'tmdb_keyword_movies') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const getJson = async (p: string) => {
        try {
          const r = await tmdbRequest(key, p)
          return r.ok ? await r.json() : null
        } catch {
          return null
        }
      }
      let kid = Number(rawId)
      let kname: string | undefined
      if (!Number.isInteger(kid) || kid <= 0) {
        const kq = String(query ?? '').slice(0, 80)
        if (!kq) return json({ error: 'Schlagwort fehlt' }, 400)
        const ks = await getJson(`/search/keyword?query=${encodeURIComponent(kq)}`)
        const list = (ks?.results ?? []) as { id: number; name: string }[]
        const hit = list.find((k) => k.name.toLowerCase() === kq.toLowerCase()) ?? list[0]
        if (!hit) return json({ data: { keyword: null, movies: [] } })
        kid = hit.id
        kname = hit.name
      }
      const pages = await Promise.all(
        [1, 2, 3, 4].map((p) =>
          getJson(
            `/discover/movie?with_keywords=${kid}&sort_by=primary_release_date.asc&include_adult=false&language=de-DE&page=${p}`,
          ),
        ),
      )
      const movies = pages.flatMap((p) => p?.results ?? [])
      return json({ data: { keyword: { id: kid, name: kname }, movies, total: pages[0]?.total_results ?? 0 } })
    }

    // Hauptdarsteller je Film einer Reihe (für „nur die Filme mit Daniel Craig“)
    if (service === 'tmdb_collection_cast') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return json({ error: 'id fehlt' }, 400)
      const res = await tmdbRequest(key, `/collection/${id}?language=de-DE`)
      const coll = await res.json()
      if (!res.ok) return json({ error: `TMDB-Fehler (${res.status})` }, res.status)
      const parts: { id: number }[] = (coll.parts ?? []).slice(0, 40)
      const cast: Record<string, string[]> = {}
      await Promise.all(
        parts.map(async (p) => {
          try {
            const r = await tmdbRequest(key, `/movie/${p.id}/credits?language=de-DE`)
            if (!r.ok) return
            const c = await r.json()
            cast[`movie_${p.id}`] = (c.cast ?? [])
              .filter((a: { order?: number }) => (a.order ?? 99) <= 2)
              .slice(0, 3)
              .map((a: { name: string }) => a.name)
          } catch {
            /* einzelner Film ohne Besetzung – egal */
          }
        }),
      )
      return json({ data: cast })
    }

    // Original ↔ Remake/Remaster eines Spiels (z. B. ARK: Survival Evolved ↔
    // Ascended): Remakes/Remaster dieses Spiels und Spiele, von denen es eins ist
    if (service === 'igdb_related') {
      const id = twitchId()
      const sec = twitchSecret()
      if (!id || !sec) return missing('IGDB (Spiele)')
      const gid = Number(rawId)
      if (!Number.isInteger(gid) || gid <= 0) return json({ error: 'id fehlt' }, 400)
      const token = await getIgdbToken(id, sec)
      const sub = (f: string) => GAME_FIELDS.split(',').map((x) => `${f}.${x}`).join(',')
      const [self, rev] = await Promise.all([
        igdb(id, token, 'games', `fields name,${sub('remakes')},${sub('remasters')}; where id = ${gid};`),
        igdb(id, token, 'games', `fields ${GAME_FIELDS},remakes,remasters; where remakes = (${gid}) | remasters = (${gid}); limit 10;`),
      ])
      if (!self.ok) return json({ error: `IGDB-Fehler (${self.status})` }, self.status)
      const me = Array.isArray(self.data) ? (self.data[0] as Record<string, unknown> | undefined) : undefined
      const originals = (Array.isArray(rev.data) ? rev.data : []) as { remakes?: number[]; remasters?: number[] }[]
      return json({
        data: {
          remakes: me?.remakes ?? [],
          remasters: me?.remasters ?? [],
          // Wovon ist dieses Spiel ein Remake bzw. Remaster?
          remakeOf: originals.filter((g) => g.remakes?.includes(gid)),
          remasterOf: originals.filter((g) => g.remasters?.includes(gid)),
        },
      })
    }

    // Spielereihen (z. B. FIFA, EA Sports FC): IGDB-„Collections“ und
    // „Franchises“ nach Namen – mit `id` + `kind` die Spiele einer Reihe
    if (service === 'igdb_series') {
      const id = twitchId()
      const sec = twitchSecret()
      if (!id || !sec) return missing('IGDB (Spiele)')
      const token = await getIgdbToken(id, sec)
      const sid = Number(rawId)
      if (Number.isInteger(sid) && sid > 0) {
        const field = kind === 'franchise' ? 'franchises' : 'collections'
        const r = await igdb(
          id,
          token,
          'games',
          `fields ${GAME_FIELDS},game_type,version_parent; where ${field} = (${sid}) & version_parent = null; sort first_release_date asc; limit 200;`,
        )
        if (!r.ok) return json({ error: `IGDB-Fehler (${r.status})`, detail: r.data }, r.status)
        return json({ data: r.data })
      }
      const sq = String(query ?? '').replace(/["\\;*]/g, '').trim().slice(0, 60)
      if (sq.length < 2) return json({ error: 'query fehlt' }, 400)
      const mq = await igdb(
        id,
        token,
        'multiquery',
        [
          `query collections "c" { fields name,games; where name ~ *"${sq}"*; limit 10; };`,
          `query franchises "f" { fields name,games; where name ~ *"${sq}"*; limit 10; };`,
        ].join('\n'),
      )
      const res = (Array.isArray(mq.data) ? mq.data : []) as { name: string; result?: unknown[] }[]
      return json({
        data: {
          collections: res.find((x) => x.name === 'c')?.result ?? [],
          franchises: res.find((x) => x.name === 'f')?.result ?? [],
          errors: mq.ok ? [] : [mq.data],
        },
      })
    }

    // Schwester-Editionen eines Spiels (Pokémon Schwarz ↔ Weiß, Inazuma Eleven 2
    // Firestorm ↔ Blizzard): gleiche Reihe, fast gleichzeitig erschienen. Dazu
    // die alternativen Namen (z. B. deutscher Titel) für einen gemeinsamen Namen.
    if (service === 'igdb_editions') {
      const id = twitchId()
      const sec = twitchSecret()
      if (!id || !sec) return missing('IGDB (Spiele)')
      const gid = Number(rawId)
      if (!Number.isInteger(gid) || gid <= 0) return json({ error: 'id fehlt' }, 400)
      const token = await getIgdbToken(id, sec)
      const ALT = 'alternative_names.name,alternative_names.comment'
      const me = await igdb(id, token, 'games', `fields name,first_release_date,collections,franchises,${ALT}; where id = ${gid};`)
      if (!me.ok) return json({ error: `IGDB-Fehler (${me.status})` }, me.status)
      const g = (Array.isArray(me.data) ? me.data[0] : undefined) as
        | { first_release_date?: number; collections?: number[]; franchises?: number[] }
        | undefined
      const groups = [
        ...(g?.collections ?? []).map((c) => `collections = (${c})`),
        ...(g?.franchises ?? []).map((f) => `franchises = (${f})`),
      ]
      if (!g?.first_release_date || !groups.length) return json({ data: { self: g ?? null, siblings: [] } })
      const d = g.first_release_date
      const w = 45 * 86400
      const r = await igdb(
        id,
        token,
        'games',
        `fields ${GAME_FIELDS},game_type,${ALT}; where (${groups.join(' | ')}) & id != ${gid} & version_parent = null & first_release_date >= ${d - w} & first_release_date <= ${d + w}; limit 20;`,
      )
      return json({ data: { self: g, siblings: Array.isArray(r.data) ? r.data : [] } })
    }

    // ── Stöbern: lange Listen seitenweise (Suche ohne Eingabe → „Mehr“) ──

    // Filme/Serien: beliebt, bestbewertet oder (Serien) läuft gerade
    if (service === 'tmdb_discover') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const what = kind === 'tv' ? 'tv' : 'movie'
      const page = Math.min(500, Math.max(1, Math.floor(Number(rawPage) || 1)))
      const sort = String(rawSort ?? 'beliebt')
      const p = new URLSearchParams({ language: 'de-DE', include_adult: 'false', page: String(page) })
      // Mit Jahresfilter weniger Stimmen verlangen (ältere Jahrgänge haben weniger)
      if (sort === 'best') {
        p.set('sort_by', 'vote_average.desc')
        p.set('vote_count.gte', hasYear || hasGenre ? (what === 'tv' ? '150' : '300') : what === 'tv' ? '500' : '1500')
      } else {
        p.set('sort_by', 'popularity.desc')
        p.set('vote_count.gte', hasYear ? '20' : what === 'tv' ? (hasGenre ? '40' : '80') : '150')
      }
      const dateField = what === 'tv' ? 'first_air_date' : 'primary_release_date'
      if (yFrom) p.set(`${dateField}.gte`, `${yFrom}-01-01`)
      if (yTo) p.set(`${dateField}.lte`, `${yTo}-12-31`)
      tmdbGenres(p)
      // Serien ohne Nachrichten, Reality und Talkshows (außer man sucht genau danach)
      const chosen = gGroups.flat()
      if (what === 'tv') p.set('without_genres', [10763, 10764, 10767].filter((g) => !chosen.includes(g)).join(','))
      if (what === 'tv' && sort === 'laeuft') {
        const day = 86400_000
        p.set('air_date.gte', new Date(Date.now() - 7 * day).toISOString().slice(0, 10))
        p.set('air_date.lte', new Date(Date.now() + 7 * day).toISOString().slice(0, 10))
        p.set('vote_count.gte', '30')
      }
      const res = await tmdbRequest(key, `/discover/${what}?${p}`)
      const data = await res.json()
      if (!res.ok) return json({ error: `TMDB-Fehler (${res.status})` }, res.status)
      const results = (data.results ?? []).map((r: Record<string, unknown>) => ({ ...r, media_type: what }))
      return json({ data: results, totalPages: Math.min(500, data.total_pages ?? 1) })
    }

    // Filmreihen stöbern: TMDB hat dafür keine Liste – also von den bekanntesten
    // Filmen (mit Jahr/Genre) auf ihre Reihen schließen. Schon geladene Reihen
    // schickt die App mit (collectionIds), die werden übersprungen.
    if (service === 'tmdb_collection_browse') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const getJson = async (path: string) => {
        try {
          const r = await tmdbRequest(key, path)
          return r.ok ? await r.json() : null
        } catch {
          return null
        }
      }
      const page = Math.min(100, Math.max(1, Math.floor(Number(rawPage) || 1)))
      const p = new URLSearchParams({ language: 'de-DE', include_adult: 'false', page: String(page) })
      p.set('sort_by', rawSort === 'trend' ? 'popularity.desc' : rawSort === 'best' ? 'vote_average.desc' : 'vote_count.desc')
      p.set('vote_count.gte', rawSort === 'best' ? (hasYear || hasGenre ? '500' : '2000') : '100')
      if (yFrom) p.set('primary_release_date.gte', `${yFrom}-01-01`)
      if (yTo) p.set('primary_release_date.lte', `${yTo}-12-31`)
      tmdbGenres(p)
      const list = await getJson(`/discover/movie?${p}`)
      if (!list) return json({ error: 'TMDB antwortet nicht' }, 502)
      const films = (list.results ?? []) as { id: number }[]
      const movies = await Promise.all(films.map((f) => getJson(`/movie/${f.id}?language=de-DE`)))
      const known = new Set((Array.isArray(rawCollIds) ? rawCollIds : []).slice(0, 1500).map(Number))
      const ids = [
        ...new Set(movies.map((m) => m?.belongs_to_collection?.id).filter((x): x is number => !!x && !known.has(x))),
      ]
      const colls = await Promise.all(ids.map((cid) => getJson(`/collection/${cid}?language=de-DE`)))
      return json({ data: colls.filter(Boolean), totalPages: Math.min(100, list.total_pages ?? 1) })
    }

    // Spiele: meistbewertet (= viel gespielt) oder bestbewertet
    if (service === 'igdb_browse') {
      const id = twitchId()
      const sec = twitchSecret()
      if (!id || !sec) return missing('IGDB (Spiele)')
      const token = await getIgdbToken(id, sec)
      const page = Math.min(60, Math.max(1, Math.floor(Number(rawPage) || 1)))
      const best = rawSort === 'best'
      const unix = (y: number) => Math.floor(Date.UTC(y, 0, 1) / 1000)
      const when = [
        yFrom ? `first_release_date >= ${unix(yFrom)}` : '',
        yTo ? `first_release_date < ${unix(yTo + 1)}` : '',
      ].filter(Boolean)
      const minVotes = best ? (hasYear ? '>= 40' : hasGenre ? '>= 100' : '>= 300') : hasYear ? '> 1' : '> 5'
      const where = [`cover != null & version_parent = null & game_type = 0 & total_rating_count ${minVotes}`, ...when, ...igdbGenres].join(' & ')
      const r = await igdb(
        id,
        token,
        'games',
        `fields ${GAME_FIELDS}; where ${where}; sort ${best ? 'total_rating' : 'total_rating_count'} desc; limit 50; offset ${(page - 1) * 50};`,
      )
      if (!r.ok) return json({ error: `IGDB-Fehler (${r.status})` }, r.status)
      return json({ data: r.data })
    }

    // Spiele im Trend: mehrere Beliebtheits-Signale nach Rangplätzen
    // zusammengeführt; Ausgaben/Editionen und kaum bekannte Titel fliegen
    // raus. Fällt das aus, die meistbewerteten Spiele der letzten drei Jahre.
    if (service === 'igdb_popular') {
      const id = twitchId()
      const sec = twitchSecret()
      if (!id || !sec) return missing('IGDB (Spiele)')
      const token = await getIgdbToken(id, sec)
      let games: unknown[] = []
      const lists = await Promise.all(
        GAME_TREND_SIGNALS.map(([type]) =>
          igdb(id, token, 'popularity_primitives', `fields game_id,value; sort value desc; limit 50; where popularity_type = ${type};`),
        ),
      )
      const score = new Map<number, number>()
      lists.forEach((list, i) => {
        if (!list.ok || !Array.isArray(list.data)) return
        const weight = GAME_TREND_SIGNALS[i]![1]
        ;(list.data as { game_id: number }[]).forEach((p, rank) => {
          score.set(p.game_id, (score.get(p.game_id) ?? 0) + (weight * (50 - rank)) / 50)
        })
      })
      const ids = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g).slice(0, 45)
      if (ids.length) {
        const detail = await igdb(
          id,
          token,
          'games',
          `fields ${GAME_FIELDS},hypes,version_parent; where id = (${ids.join(',')}) & cover != null; limit 50;`,
        )
        if (detail.ok && Array.isArray(detail.data)) {
          const byId = new Map((detail.data as TrendGame[]).map((g) => [g.id, g]))
          games = ids
            .map((i) => byId.get(i))
            .filter((g): g is TrendGame => !!g && !g.version_parent && ((g.total_rating_count ?? 0) >= 5 || (g.hypes ?? 0) >= 5))
            .slice(0, 30)
        }
      }
      if (games.length < 6) {
        const since = Math.floor(Date.now() / 1000) - 3 * 365 * 86400
        const fb = await igdb(id, token, 'games', `fields ${GAME_FIELDS}; where first_release_date > ${since} & total_rating_count > 80 & cover != null; sort total_rating_count desc; limit 24;`)
        if (!fb.ok) return json({ error: `IGDB-Fehler (${fb.status})` }, fb.status)
        games = Array.isArray(fb.data) ? fb.data : []
      }
      return json({ data: games })
    }

    // ── Suche ──

    const q = String(query ?? '').slice(0, 120)
    if (!q) return json({ error: 'query fehlt' }, 400)

    if (service === 'tmdb') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const res = await tmdbRequest(key, `/search/multi?language=de-DE&include_adult=false&page=${Math.min(5, Math.max(1, Math.floor(Number(rawPage) || 1)))}&query=${encodeURIComponent(q)}`)
      const data = await res.json()
      if (res.status === 401) return json({ error: 'TMDB lehnt den Schlüssel ab – bitte im Supabase-Secret prüfen.' }, 502)
      if (!res.ok) return json({ error: `TMDB-Fehler (${res.status})` }, res.status)
      return json({ data: data.results ?? [] })
    }

    // Filmreihen nach Namen suchen
    if (service === 'tmdb_collection_search') {
      const key = tmdbSecret()
      if (!key) return missing('TMDB (Filme)')
      const res = await tmdbRequest(key, `/search/collection?language=de-DE&query=${encodeURIComponent(q)}`)
      const data = await res.json()
      if (!res.ok) return json({ error: `TMDB-Fehler (${res.status})` }, res.status)
      return json({ data: data.results ?? [] })
    }

    if (service === 'googlebooks') {
      const key = booksSecret()
      if (!key) return missing('Google Books')
      const res = await tfetch(
        `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=10&printType=books&key=${encodeURIComponent(key)}`,
      )
      const data = await res.json()
      if (!res.ok) return json({ error: `Google-Books-Fehler (${res.status})` }, res.status)
      return json({ data: data.items ?? [] })
    }

    if (service === 'mangaupdates') {
      const res = await tfetch('https://api.mangaupdates.com/v1/series/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
        body: JSON.stringify({ search: q, perpage: 8 }),
      })
      const data = await res.json()
      if (!res.ok) return json({ error: `MangaUpdates-Fehler (${res.status})` }, res.status)
      return json({ data })
    }

    if (service === 'igdb') {
      const id = twitchId()
      const sec = twitchSecret()
      if (!id || !sec) return missing('IGDB (Spiele)')
      const token = await getIgdbToken(id, sec)
      // IGDBs Suche lässt manchmal genau den gesuchten Titel weg („Inazuma
      // Eleven“ von 2008) und kennt keine Ziffern statt Wörtern („Inazuma 11“).
      // Deshalb zusätzlich: exakter Titel und die Variante mit ausgeschriebenen
      // Zahlen – exakte Treffer zuerst.
      const clean = q.replace(/["\\;{}]/g, '').trim()
      const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
      const worded = clean.replace(/\b(\d{1,2})\b/g, (m) => WORDS[Number(m)] ?? m)
      const exactNames = [...new Set([clean, worded])].map((v) => `name ~ "${v}"`).join(' | ')
      // Mit Erscheinungsjahr: IGDB filtert selbst (sonst verdrängen DLCs den gesuchten Jahrgang)
      const unix = (y: number) => Math.floor(Date.UTC(y, 0, 1) / 1000)
      const yearCond = [
        yFrom ? `first_release_date >= ${unix(yFrom)}` : '',
        yTo ? `first_release_date < ${unix(yTo + 1)}` : '',
        ...igdbGenres,
      ].filter(Boolean).join(' & ')
      const yw = yearCond ? ` where ${yearCond};` : ''
      const F = `${GAME_FIELDS},game_type`
      // Hauptspiele (auch Remakes, Remaster, Ports) eigens suchen – sonst füllen
      // Skins und DLCs bei „batman“ alle Plätze und das Spiel selbst fehlt
      const MAIN = '0,8,9,10,11'
      const [found, exactRes, wordRes, mainRes] = await Promise.all([
        igdb(id, token, 'games', `search "${clean}"; fields ${F};${yw} limit 15;`),
        igdb(id, token, 'games', `fields ${F}; where (${exactNames})${yearCond ? ` & ${yearCond}` : ''}; limit 6;`),
        worded !== clean
          ? igdb(id, token, 'games', `search "${worded}"; fields ${F};${yw} limit 10;`)
          : Promise.resolve({ ok: true, status: 200, data: [] as unknown }),
        igdb(id, token, 'games', `search "${clean}"; fields ${F}; where game_type = (${MAIN}) & version_parent = null${yearCond ? ` & ${yearCond}` : ''}; limit 10;`),
      ])
      if (!found.ok && !exactRes.ok) return json({ error: `IGDB-Fehler (${found.status})` }, found.status)
      type G = { id: number; total_rating_count?: number; game_type?: number }
      const list = (r: { data: unknown }) => (Array.isArray(r.data) ? (r.data as G[]) : [])
      const seen = new Set<number>()
      const merged: G[] = []
      const exact = [...list(exactRes)].sort((a, b) => (b.total_rating_count ?? 0) - (a.total_rating_count ?? 0))
      for (const g of [...exact, ...list(mainRes), ...list(found), ...list(wordRes)]) {
        if (seen.has(g.id)) continue
        seen.add(g.id)
        merged.push(g)
      }
      // Reihenfolge: exakte Titel, dann Hauptspiele, dann Erweiterungen, zuletzt
      // DLCs, Pakete, Skins & Co. (innerhalb einer Stufe bleibt die Relevanz)
      const tier = (g: G) => {
        if (exact.some((x) => x.id === g.id)) return 0
        const t = g.game_type ?? 0
        if ([0, 8, 9, 10, 11].includes(t)) return 1
        if (t === 2 || t === 4) return 2
        return 3
      }
      const out = merged.map((g, i) => ({ g, i })).sort((a, b) => tier(a.g) - tier(b.g) || a.i - b.i).map((x) => x.g)
      return json({ data: out.slice(0, 18) })
    }

    if (service === 'comicvine') {
      const key = comicvineSecret()
      if (!key) return missing('Comic Vine')
      const res = await tfetch(
        `https://comicvine.gamespot.com/api/search/?api_key=${encodeURIComponent(key)}&format=json&resources=volume&limit=10&query=${encodeURIComponent(q)}`,
        { headers: { 'User-Agent': UA } },
      )
      const data = await res.json()
      if (!res.ok || data.error !== 'OK') return json({ error: `Comic-Vine-Fehler: ${data.error ?? res.status}` }, 502)
      return json({ data: data.results })
    }

    if (service === 'animeschedule') {
      const token = animescheduleSecret()
      if (!token) return missing('AnimeSchedule')
      const res = await tfetch(
        `https://animeschedule.net/api/v3/anime?q=${encodeURIComponent(q)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
      const data = await res.json()
      if (!res.ok) return json({ error: `AnimeSchedule-Fehler (${res.status})` }, res.status)
      return json({ data })
    }

    if (service === 'metron') {
      const user = metronUser()
      const pass = metronPass()
      if (!user || !pass) return missing('Metron')
      const res = await tfetch(
        `https://metron.cloud/api/series/?name=${encodeURIComponent(q)}`,
        { headers: { Authorization: `Basic ${btoa(`${user}:${pass}`)}`, 'User-Agent': UA } },
      )
      const data = await res.json()
      if (!res.ok) return json({ error: `Metron-Fehler (${res.status})` }, res.status)
      return json({ data })
    }

    return json({ error: `Unbekannter Dienst: ${service}` }, 400)
  } catch (e) {
    const msg = e instanceof Error && e.name === 'TimeoutError' ? 'Quelle antwortet nicht (Zeitlimit)' : (e instanceof Error ? e.message : String(e))
    return json({ error: msg }, 504)
  }
})
