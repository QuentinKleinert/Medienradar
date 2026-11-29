// Medienradar: Sammel-Nachschlagen für den Import (viele Titel je Anfrage).
// Nur lesende Abfragen an TMDB und IGDB; die Schlüssel bleiben auf dem Server.
import "jsr:@supabase/functions-js/edge-runtime.d.ts"

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

function secret(names: string[], pattern: RegExp): string | undefined {
  for (const n of names) {
    const v = Deno.env.get(n)
    if (v) return v.trim()
  }
  const all = Deno.env.toObject()
  const name = Object.keys(all).find((k) => pattern.test(k))
  return name ? all[name].trim() : undefined
}

const tfetch = (url: string, init: RequestInit = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(9000) })

async function tmdb(path: string): Promise<Record<string, unknown> | null> {
  const key = secret(['TMDB_API_KEY', 'TMDB_KEY', 'TMDB_TOKEN', 'TMDB_READ_ACCESS_TOKEN'], /tmdb/i)
  if (!key) throw new Error('TMDB ist auf dem Server nicht eingerichtet.')
  const isToken = key.startsWith('eyJ')
  const sep = path.includes('?') ? '&' : '?'
  const url = `https://api.themoviedb.org/3${path}${isToken ? '' : `${sep}api_key=${encodeURIComponent(key)}`}`
  for (let i = 0; i < 3; i++) {
    const r = await tfetch(url, { headers: isToken ? { Authorization: `Bearer ${key}` } : {} })
    if (r.status === 429) {
      await new Promise((x) => setTimeout(x, 1200 * (i + 1)))
      continue
    }
    return r.ok ? await r.json() : null
  }
  throw new Error('TMDB ist gerade ausgelastet (429)')
}

let igdbToken: { token: string; expires: number } | null = null
async function igdb(body: string): Promise<unknown[]> {
  const id = secret(['TWITCH_CLIENT_ID'], /twitch.*id|igdb.*id/i)
  const sec = secret(['TWITCH_CLIENT_SECRET'], /twitch.*secret|igdb.*secret/i)
  if (!id || !sec) throw new Error('IGDB ist auf dem Server nicht eingerichtet.')
  if (!igdbToken || igdbToken.expires < Date.now() + 60000) {
    const r = await tfetch(
      `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(id)}&client_secret=${encodeURIComponent(sec)}&grant_type=client_credentials`,
      { method: 'POST' },
    )
    if (!r.ok) throw new Error(`Twitch-Anmeldung fehlgeschlagen (${r.status})`)
    const d = await r.json()
    igdbToken = { token: d.access_token, expires: Date.now() + d.expires_in * 1000 }
  }
  for (let i = 0; i < 4; i++) {
    const r = await tfetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: { 'Client-ID': id, Authorization: `Bearer ${igdbToken.token}`, 'Content-Type': 'text/plain' },
      body,
    })
    if (r.status === 429) {
      await new Promise((x) => setTimeout(x, 900 * (i + 1)))
      continue
    }
    if (!r.ok) throw new Error(`IGDB-Fehler (${r.status})`)
    return await r.json()
  }
  throw new Error('IGDB ist gerade ausgelastet (429)')
}

const GAME_FIELDS =
  'name,first_release_date,genres.name,themes.name,summary,cover.image_id,url,involved_companies.company.name,involved_companies.developer,total_rating_count,alternative_names.name'

type Rec = Record<string, unknown>
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : [])
// Einzelabruf hat `genres` statt `genre_ids` – wie ein Suchtreffer ausgeben
const asHit = (d: Rec | null, kind: 'movie' | 'tv'): Rec | null =>
  d && { ...d, media_type: kind, genre_ids: ((d.genres as { id: number }[] | undefined) ?? []).map((g) => g.id) }

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405)
  try {
    const body = await req.json()
    const lang = body.lang === 'en' ? 'en-US' : 'de-DE'

    // IMDb-Nummern → Film/Serie
    if (body.service === 'imdb') {
      const ids = list(body.ids, 20).map(String).filter((x) => /^tt\d{5,10}$/.test(x))
      const out: Record<string, unknown> = {}
      await Promise.all(
        ids.map(async (id) => {
          const d = await tmdb(`/find/${id}?external_source=imdb_id&language=de-DE`)
          const hit = (d?.movie_results as Rec[] | undefined)?.[0] ?? (d?.tv_results as Rec[] | undefined)?.[0] ?? null
          out[id] = hit
        }),
      )
      return json({ data: out })
    }

    // TMDB-Nummern („movie_603“, „tv_1396“)
    if (body.service === 'tmdb') {
      const keys = list(body.keys, 20).map(String).filter((x) => /^(movie|tv)_\d+$/.test(x))
      const out: Record<string, unknown> = {}
      await Promise.all(
        keys.map(async (k) => {
          const [kind, id] = k.split('_') as ['movie' | 'tv', string]
          out[k] = asHit(await tmdb(`/${kind}/${id}?language=de-DE`), kind)
        }),
      )
      return json({ data: out })
    }

    // Titel → je bis zu 12 Treffer (Film, Serie oder beides)
    if (body.service === 'titel') {
      const items = list(body.items, 20) as { q?: unknown; year?: unknown; kind?: unknown }[]
      const out = await Promise.all(
        items.map(async (it) => {
          const q = encodeURIComponent(String(it.q ?? '').slice(0, 120))
          if (!q) return []
          const year = Number(it.year)
          const kind = it.kind === 'movie' || it.kind === 'tv' ? it.kind : 'multi'
          const y = Number.isInteger(year) && year > 1870 && year < 2100 ? year : undefined
          const field = kind === 'tv' ? 'first_air_date_year' : 'year'
          const ask = async (withYear: boolean) => {
            const d = await tmdb(
              `/search/${kind}?language=${lang}&include_adult=false&query=${q}${withYear && y && kind !== 'multi' ? `&${field}=${y}` : ''}`,
            )
            return ((d?.results as Rec[] | undefined) ?? [])
              .map((r) => (kind === 'multi' ? r : { ...r, media_type: kind }))
              .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
              .slice(0, 12)
          }
          // Mit Jahr kommt manches nicht (andere Veröffentlichung) → dann ohne
          const first = await ask(true)
          return first.length || !y ? first : await ask(false)
        }),
      )
      return json({ data: out })
    }

    // Spieletitel, die genau so heißen (bis 10 je Anfrage)
    if (body.service === 'spiele') {
      const names = list(body.names, 10)
        .map((n) => String(n).replace(/["\;{}*]/g, '').trim().slice(0, 100))
        .filter(Boolean)
      if (!names.length) return json({ data: [] })
      const cond = names.map((n) => `name ~ "${n}" | alternative_names.name ~ "${n}"`).join(' | ')
      const data = await igdb(`fields ${GAME_FIELDS}; where (${cond}) & version_parent = null & game_type = (0,4,8,9,10,11); limit 200;`)
      return json({ data })
    }

    return json({ error: 'Unbekannter Dienst' }, 400)
  } catch (e) {
    const msg = e instanceof Error && e.name === 'TimeoutError' ? 'Quelle antwortet nicht (Zeitlimit)' : e instanceof Error ? e.message : String(e)
    return json({ error: msg }, 504)
  }
})
