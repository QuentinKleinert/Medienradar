// Medienradar: Spracherkennung für den KI-Assistenten. Nimmt eine kurze Aufnahme
// entgegen und gibt den Text zurück (Whisper über Groq). Der Schlüssel bleibt auf
// dem Server, nur angemeldete Nutzer, gleiches Tageslimit wie die KI. Die
// Aufnahme wird nur durchgereicht und nicht gespeichert.
import "jsr:@supabase/functions-js/edge-runtime.d.ts"

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

const DAILY_LIMIT = Number(Deno.env.get('AI_DAILY_LIMIT') ?? '40')
const MAX_BYTES = 8 * 1024 * 1024 // gut 5 Minuten in Sprachqualität

function groqKey(): string | undefined {
  const direct = Deno.env.get('GROQ_API_KEY')
  if (direct) return direct.trim()
  const all = Deno.env.toObject()
  const name = Object.keys(all).find((k) => /groq/i.test(k))
  return name ? all[name].trim() : undefined
}

// Verfügbare Whisper-Modelle (eine Stunde zwischengespeichert)
let cache: { at: number; ids: string[] } | null = null
async function whisperModels(key: string): Promise<string[]> {
  if (cache && Date.now() - cache.at < 3600_000) return cache.ids
  const res = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error(`Groq-Modellliste nicht abrufbar (${res.status})`)
  const data = await res.json()
  const ids: string[] = (data.data ?? [])
    .filter((m: { id?: string; active?: boolean }) => m.id && m.active !== false && /whisper/i.test(m.id) && !/-en$/i.test(m.id))
    .map((m: { id: string }) => m.id)
  // schnelles, günstiges Modell zuerst
  ids.sort((a, b) => Number(/turbo/i.test(b)) - Number(/turbo/i.test(a)))
  cache = { at: Date.now(), ids }
  return ids
}

// Die Signatur des Tokens hat das Supabase-Gateway bereits geprüft (verify_jwt)
function claims(req: Request): { role?: string; sub?: string } | null {
  const parts = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').split('.')
  if (parts.length !== 3) return null
  try {
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    while (b64.length % 4) b64 += '='
    return JSON.parse(atob(b64))
  } catch {
    return null
  }
}

const EXT: [RegExp, string][] = [
  [/webm/, 'webm'],
  [/mp4|m4a|aac/, 'mp4'],
  [/ogg/, 'ogg'],
  [/wav/, 'wav'],
  [/mpeg|mp3/, 'mp3'],
]

// Hilft bei deutsch gesprochenen, aber englischen Titeln
const HINT =
  'Ich habe folgende Filme, Serien, Anime, Spiele und Bücher gesehen, gespielt oder gelesen: Oppenheimer, Interstellar, The Dark Knight, John Wick, Der Herr der Ringe: Die Gefährten, Breaking Bad, Attack on Titan, The Witcher 3, Elden Ring. Bewertung 8,5 von 10.'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405)
  const key = groqKey()
  if (!key) return json({ error: 'Die Spracherkennung ist noch nicht eingerichtet.', missingSecret: true }, 503)

  try {
    // Nur Auskunft, ob die Spracherkennung bereitsteht (öffentliche Information)
    if ((req.headers.get('content-type') ?? '').includes('application/json')) {
      const body = await req.json().catch(() => ({}))
      if (body.models) return json({ models: await whisperModels(key) })
      return json({ error: 'Aufnahme fehlt' }, 400)
    }

    const c = claims(req)
    if (!c || c.role !== 'authenticated' || !c.sub) {
      return json({ error: 'Bitte melde dich an, um die Spracheingabe zu nutzen.', needsLogin: true }, 401)
    }
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES + 20000) return json({ error: 'Die Aufnahme ist zu lang (höchstens etwa 5 Minuten).' }, 413)

    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File) || file.size < 500) return json({ error: 'Es kam keine Aufnahme an.' }, 400)
    if (file.size > MAX_BYTES) return json({ error: 'Die Aufnahme ist zu lang (höchstens etwa 5 Minuten).' }, 413)
    const ext = EXT.find(([re]) => re.test(file.type))?.[1]
    if (!ext) return json({ error: 'Dieses Aufnahmeformat wird nicht unterstützt.' }, 415)

    // Tageszähler des Nutzers (gemeinsam mit der KI, läuft mit dessen Token)
    const usage = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/bump_ai_usage`, {
      method: 'POST',
      headers: {
        apikey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
        Authorization: req.headers.get('Authorization') ?? '',
        'Content-Type': 'application/json',
      },
      body: '{}',
    })
    if (!usage.ok) return json({ error: 'Nutzungszähler nicht erreichbar – bitte später erneut versuchen.' }, 503)
    const count = Number(await usage.json())
    if (count > DAILY_LIMIT) {
      return json({ error: `Tageslimit erreicht (${DAILY_LIMIT} KI-Anfragen pro Tag und Konto). Morgen geht es weiter.`, limit: true }, 429)
    }

    const models = (await whisperModels(key)).slice(0, 2)
    if (!models.length) return json({ error: 'Groq bietet gerade keine Spracherkennung an.' }, 502)
    let last = 'Die Spracherkennung hat nicht geantwortet.'
    let status = 502
    for (const model of models) {
      const fd = new FormData()
      fd.append('file', new File([file], `aufnahme.${ext}`, { type: file.type.split(';')[0] }))
      fd.append('model', model)
      fd.append('language', 'de')
      fd.append('prompt', HINT)
      fd.append('temperature', '0')
      fd.append('response_format', 'json')
      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
        body: fd,
        signal: AbortSignal.timeout(50000),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) return json({ text: String(data.text ?? '').trim(), usedToday: count, dailyLimit: DAILY_LIMIT })
      status = res.status
      last =
        res.status === 429
          ? 'Die Spracherkennung ist gerade ausgelastet. Bitte in ein paar Minuten erneut versuchen.'
          : data?.error?.message ?? last
    }
    return json({ error: last }, status === 429 ? 429 : 502)
  } catch (e) {
    const msg = e instanceof Error && e.name === 'TimeoutError' ? 'Die Spracherkennung hat zu lange gebraucht – bitte kürzer aufnehmen.' : e instanceof Error ? e.message : String(e)
    return json({ error: msg }, 500)
  }
})
