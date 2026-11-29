// Medienradar: Groq-Proxy. Der API-Schlüssel bleibt auf dem Server (Secret),
// der Browser sieht ihn nie. Nur angemeldete Nutzer dürfen die KI verwenden,
// und jedes Konto hat ein Tageslimit.
// Das Modell wählt der Server selbst aus der Liste, die Groq aktuell anbietet –
// so bricht die KI nicht, wenn Groq ein Modell abschaltet oder umbenennt.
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

const DAILY_LIMIT = Number(Deno.env.get('AI_DAILY_LIMIT') ?? '40')

function groqKey(): string | undefined {
  const direct = Deno.env.get('GROQ_API_KEY')
  if (direct) return direct.trim()
  const all = Deno.env.toObject()
  const name = Object.keys(all).find((k) => /groq/i.test(k))
  return name ? all[name].trim() : undefined
}

// ── Verfügbare Modelle (eine Stunde zwischengespeichert) ──
let modelCache: { at: number; ids: string[] } | null = null

// Keine Chat-Modelle: Sprache, Bilder, Moderation, Einbettungen
const NOT_CHAT = /whisper|tts|speech|guard|embed|moderation|playai|orpheus|vision-preview|image|audio|transcri/i

async function listModels(key: string): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.at < 60 * 60 * 1000) return modelCache.ids
  const res = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Groq-Modellliste nicht abrufbar (${res.status}): ${body.slice(0, 200)}`)
  }
  const data = await res.json()
  const ids: string[] = (data.data ?? [])
    .filter((m: { id?: string; active?: boolean }) => m.id && m.active !== false)
    .map((m: { id: string }) => m.id)
    .filter((id: string) => !NOT_CHAT.test(id))
  modelCache = { at: Date.now(), ids }
  return ids
}

// Bevorzugte Modelle in dieser Reihenfolge; sonst das erste verfügbare
const PREFERENCE = [
  /gpt-oss-120b/i,
  /llama-3\.3-70b/i,
  /llama.*70b/i,
  /gpt-oss-20b/i,
  /qwen/i,
  /kimi/i,
  /llama/i,
  /gemma/i,
]

function ranked(ids: string[], wanted?: string): string[] {
  const out: string[] = []
  if (wanted && wanted !== 'auto' && ids.includes(wanted)) out.push(wanted)
  for (const re of PREFERENCE) {
    for (const id of ids) if (re.test(id) && !out.includes(id)) out.push(id)
  }
  for (const id of ids) if (!out.includes(id)) out.push(id)
  return out
}

// Die Signatur des Tokens hat das Supabase-Gateway bereits geprüft (verify_jwt)
function claims(req: Request): { role?: string; sub?: string } | null {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    while (b64.length % 4) b64 += '='
    return JSON.parse(atob(b64))
  } catch {
    return null
  }
}

interface Ask {
  messages: unknown[]
  maxTokens: number
  temperature: number
  wantJson: boolean
}

interface Answer {
  ok: boolean
  status: number
  content: string
  model: string
  error?: string
  usage?: unknown
}

// Ein Aufruf bei Groq. „Denkende“ Modelle (gpt-oss, qwen) verbrauchen einen
// Teil der Antwortlänge fürs Überlegen – deshalb wenig Denkaufwand und
// zusätzlicher Spielraum bei der Länge.
async function callGroq(key: string, model: string, ask: Ask, extraTokens = 0): Promise<Answer> {
  const reasoning = /gpt-oss|qwen|deepseek|kimi/i.test(model)
  const body: Record<string, unknown> = {
    model,
    messages: ask.messages,
    temperature: ask.temperature,
    max_tokens: Math.min(ask.maxTokens + (reasoning ? 1500 : 0) + extraTokens, 12000),
  }
  if (ask.wantJson) body.response_format = { type: 'json_object' }
  if (/gpt-oss/i.test(model)) body.reasoning_effort = 'low'

  const send = async (b: Record<string, unknown>) => {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(b),
      signal: AbortSignal.timeout(50000),
    })
    const data = await res.json().catch(() => ({}))
    return { res, data }
  }

  let { res, data } = await send(body)
  // Unbekannte Zusatzoption → ohne sie erneut versuchen
  if (!res.ok && /reasoning_effort|response_format/i.test(data?.error?.message ?? '')) {
    const { reasoning_effort: _a, response_format: _b, ...plain } = body
    ;({ res, data } = await send(plain))
  }
  return {
    ok: res.ok,
    status: res.status,
    content: data?.choices?.[0]?.message?.content ?? '',
    model,
    error: data?.error?.message,
    usage: data?.usage,
  }
}

// Probiert die Modelle der Reihe nach: Ist eines abgeschaltet, überlastet
// oder liefert nichts, kommt das nächste dran.
async function ask(key: string, wanted: string | undefined, a: Ask): Promise<Answer> {
  const order = ranked(await listModels(key), wanted).slice(0, 3)
  if (order.length === 0) return { ok: false, status: 502, content: '', model: '', error: 'Groq bietet gerade kein Chat-Modell an.' }
  let last: Answer | null = null
  for (const model of order) {
    let r = await callGroq(key, model, a)
    // Antwort leer, weil die Länge fürs Überlegen draufging → mehr Spielraum
    if (r.ok && !r.content.trim()) r = await callGroq(key, model, a, 2500)
    if (r.ok && r.content.trim()) return r
    last = r
    if (/does not exist|do not have access|decommission/i.test(r.error ?? '')) modelCache = null
    // Anfragefehler (z. B. ungültige Eingabe) nicht mit anderen Modellen wiederholen
    if (!r.ok && r.status === 400 && !/model|does not exist|decommission/i.test(r.error ?? '')) break
  }
  return last ?? { ok: false, status: 502, content: '', model: '', error: 'Keine Antwort von Groq.' }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405)

  const key = groqKey()
  if (!key) {
    return json(
      { error: 'Die KI ist noch nicht eingerichtet (Groq-Schlüssel fehlt auf dem Server).', missingSecret: true },
      503,
    )
  }

  try {
    const body = await req.json()
    if (body.ping) return json({ ok: true })

    // Modellliste (öffentliche Information, zwischengespeichert)
    if (body.models) {
      const ids = await listModels(key)
      return json({ models: ids, selected: ranked(ids)[0] ?? null })
    }

    const c = claims(req)
    if (!c || c.role !== 'authenticated' || !c.sub) {
      return json({ error: 'Bitte melde dich an, um die KI zu nutzen.', needsLogin: true }, 401)
    }

    const { messages, model, wantJson, max_tokens, temperature } = body
    if (!Array.isArray(messages) || messages.length === 0) {
      return json({ error: 'messages fehlt' }, 400)
    }

    // Tageszähler des Nutzers erhöhen (läuft mit dessen eigenem Token)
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
      return json(
        { error: `Tageslimit erreicht (${DAILY_LIMIT} KI-Anfragen pro Tag und Konto). Morgen geht es weiter.`, limit: true },
        429,
      )
    }

    const r = await ask(key, typeof model === 'string' ? model : undefined, {
      messages,
      maxTokens: Math.min(Number(max_tokens) || 1500, 6000),
      temperature: typeof temperature === 'number' ? temperature : 0.6,
      wantJson: !!wantJson,
    })

    if (!r.ok || !r.content.trim()) {
      const msg = r.status === 429
        ? 'Die KI ist gerade ausgelastet (Groq-Kontingent). Bitte in ein paar Minuten erneut versuchen.'
        : r.error ?? 'Die KI hat keine Antwort geliefert – bitte erneut versuchen.'
      return json({ error: msg }, r.ok ? 502 : r.status)
    }
    return json({
      content: r.content,
      model: r.model,
      usage: r.usage,
      usedToday: count,
      dailyLimit: DAILY_LIMIT,
    })
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
