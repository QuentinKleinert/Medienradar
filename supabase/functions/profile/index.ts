// Medienradar: öffentliches Profil als reiner Text (Markdown).
// Gedacht für KI-Assistenten wie ChatGPT, die keine JavaScript-Seiten lesen:
// GET .../functions/v1/profile?t=<Profil-Token>
// Ohne Anmeldung abrufbar – der Zugriff hängt allein am nicht erratbaren Token,
// das der Besitzer jederzeit widerrufen kann. Geliefert wird nur, was der
// Besitzer für sein Profil freigegeben hat.
import "jsr:@supabase/functions-js/edge-runtime.d.ts"

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'text/plain; charset=utf-8',
  'Cache-Control': 'public, max-age=120',
  'X-Robots-Tag': 'noindex, nofollow',
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'GET') return new Response('Nur GET', { status: 405, headers })

  const token = new URL(req.url).searchParams.get('t') ?? ''
  if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) {
    return new Response('Ungültiger Profil-Link.', { status: 400, headers })
  }

  try {
    const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/get_public_profile`, {
      method: 'POST',
      headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: token }),
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return new Response('Profil gerade nicht abrufbar.', { status: 502, headers })
    const rows = await res.json()
    const row = Array.isArray(rows) ? rows[0] : rows
    if (!row) {
      return new Response('Dieses Profil existiert nicht (mehr) oder der Link wurde widerrufen.', { status: 404, headers })
    }
    const text = typeof row.data?.text === 'string' ? row.data.text : ''
    if (!text) return new Response('Dieses Profil enthält keine Textfassung.', { status: 404, headers })
    return new Response(text, { status: 200, headers })
  } catch {
    return new Response('Profil gerade nicht abrufbar.', { status: 502, headers })
  }
})
