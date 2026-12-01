// Medienradar: Figuren und Personen für Sammlungen – Besetzung von Filmen und
// Serien (TMDB), Personensuche (TMDB) und Spielfiguren (IGDB). Nur lesend, die
// Schlüssel bleiben auf dem Server.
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
type Rec = Record<string, unknown>

async function tmdb(path: string): Promise<Rec | null> {
  const key = secret(['TMDB_API_KEY', 'TMDB_KEY', 'TMDB_TOKEN', 'TMDB_READ_ACCESS_TOKEN'], /tmdb/i)
  if (!key) throw new Error('TMDB ist auf dem Server nicht eingerichtet.')
  const isToken = key.startsWith('eyJ')
  const sep = path.includes('?') ? '&' : '?'
  const r = await tfetch(`https://api.themoviedb.org/3${path}${isToken ? '' : `${sep}api_key=${encodeURIComponent(key)}`}`, {
    headers: isToken ? { Authorization: `Bearer ${key}` } : {},
  })
  return r.ok ? await r.json() : null
}

let igdbToken: { token: string; expires: number } | null = null
async function igdb(endpoint: string, body: string): Promise<unknown[]> {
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
  const r = await tfetch(`https://api.igdb.com/v4/${endpoint}`, {
    method: 'POST',
    headers: { 'Client-ID': id, Authorization: `Bearer ${igdbToken.token}`, 'Content-Type': 'text/plain' },
    body,
  })
  if (!r.ok) throw new Error(`IGDB-Fehler (${r.status})`)
  return await r.json()
}

const CHAR_FIELDS = 'fields name,mug_shot.image_id,url,games.name,games.total_rating_count;'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405)
  try {
    const body = await req.json()
    const q = String(body.query ?? '').slice(0, 100)

    // Besetzung: „movie_603“ / „tv_1396“ → Figuren mit Darsteller (bis 12 Werke)
    if (body.service === 'besetzung') {
      const keys = (Array.isArray(body.keys) ? body.keys : []).map(String).filter((k: string) => /^(movie|tv)_\d+$/.test(k)).slice(0, 12)
      const out: Record<string, unknown> = {}
      await Promise.all(
        keys.map(async (k: string) => {
          const [kind, id] = k.split('_')
          const d = await tmdb(kind === 'movie' ? `/movie/${id}/credits?language=de-DE` : `/tv/${id}/aggregate_credits?language=de-DE`)
          const cast = ((d?.cast as Rec[] | undefined) ?? []).slice(0, 80)
          out[k] = cast.map((c) => {
            const roles = (c.roles as { character?: string; episode_count?: number }[] | undefined) ?? []
            const main = [...roles].sort((a, b) => (b.episode_count ?? 0) - (a.episode_count ?? 0))[0]
            return { id: c.id, character: c.character ?? main?.character ?? '', actor: c.name, profile: c.profile_path, order: c.order, popularity: c.popularity }
          })
        }),
      )
      return json({ data: out })
    }

    // Schauspieler, Regie …
    if (body.service === 'personen') {
      if (q.length < 2) return json({ data: [] })
      const d = await tmdb(`/search/person?language=de-DE&include_adult=false&query=${encodeURIComponent(q)}`)
      return json({ data: ((d?.results as Rec[] | undefined) ?? []).slice(0, 12) })
    }

    // Spielfiguren nach Namen oder zu einem Spiel
    if (body.service === 'spielfiguren') {
      const game = Number(body.game)
      if (Number.isInteger(game) && game > 0) return json({ data: await igdb('characters', `${CHAR_FIELDS} where games = (${game}); limit 100;`) })
      const clean = q.replace(/["\;{}*]/g, '').trim()
      if (clean.length < 2) return json({ data: [] })
      return json({ data: await igdb('characters', `${CHAR_FIELDS} where name ~ *"${clean}"*; limit 30;`) })
    }

    return json({ error: 'Unbekannter Dienst' }, 400)
  } catch (e) {
    const msg = e instanceof Error && e.name === 'TimeoutError' ? 'Quelle antwortet nicht (Zeitlimit)' : e instanceof Error ? e.message : String(e)
    return json({ error: msg }, 504)
  }
})
