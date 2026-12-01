// Lokaler Testserver: verhält sich für die App wie Supabase (Anmeldung, E-Mail-
// Links, Cloud-Sync, Freunde, Teilen) – nur im Arbeitsspeicher, nur auf diesem
// Rechner. Zum Durchspielen mit mehreren Konten, ohne echte Daten zu berühren.
//   node dev/testserver.mjs          → http://127.0.0.1:54399
//   npm run dev -- --mode test --port 5174
// „Verschickte“ E-Mails: GET /__outbox · KI-Antwort vorgeben: POST /__ai
// Suchanfragen (media-proxy, feeds) gehen ohne Kontodaten an den echten Server.
import { createServer } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const PORT = 54399
const src = readFileSync(new URL('../src/lib/supabase.ts', import.meta.url), 'utf8')
const LIVE = src.match(/https:\/\/[a-z0-9]+\.supabase\.co/)[0]
const ANON = src.match(/eyJ[A-Za-z0-9._-]+/)[0]

// Zugangsdaten für die Testkonten (nur hier lokal gültig) beim ersten Start auswürfeln
const KONTEN = new URL('./testkonten.json', import.meta.url)
if (!existsSync(KONTEN)) {
  const pw = () => randomBytes(9).toString('base64url')
  const konto = (name) => ({ email: `${name}@test.local`, pw: pw(), neu: pw() })
  writeFileSync(KONTEN, JSON.stringify({ a: konto('anton'), b: konto('berta') }, null, 2))
}

const users = new Map() // id → {id,email,password,confirmed}
const sessions = new Map() // sessionId → {id,userId,refresh}
const otps = new Map() // token → {type,userId,at,used}
const outbox = []
const T = { user_state: [], public_profiles: [], shared_collections: [], friend_profiles: [], user_handles: [], friendships: [] }
const PK = { user_state: 'user_id', public_profiles: 'token', shared_collections: 'token', friend_profiles: 'owner', user_handles: 'user_id', friendships: 'id' }
const OWNER = { user_state: 'user_id', public_profiles: 'owner', shared_collections: 'owner', friend_profiles: 'owner', user_handles: 'user_id' }
let aiReply = { reply: 'Testantwort', actions: [] } // Liste = nacheinander
let aiCalls = []
let speech = { text: 'Testtext' }
let lastAudio = null
let tick = Date.now()
const now = () => new Date((tick = Math.max(Date.now(), tick + 1))).toISOString().replace('Z', '+00:00')

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = (u, sid) =>
  `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', session_id: sid, exp: Math.floor(Date.now() / 1000) + 3600 })}.dGVzdHNpZ25hdHVy`
const pub = (u, identities = [{ identity_id: u.id, provider: 'email' }]) => ({
  id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.confirmed ? now() : undefined,
  app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities, created_at: u.at,
})
const byMail = (m) => [...users.values()].find((u) => u.email === String(m).toLowerCase())
function grant(u) {
  const s = { id: randomUUID(), userId: u.id, refresh: randomUUID() }
  sessions.set(s.id, s)
  return { access_token: jwt(u, s.id), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: s.refresh, user: pub(u) }
}
function mail(u, type, redirect) {
  const token = randomUUID()
  otps.set(token, { type, userId: u.id, at: Date.now() })
  outbox.push({ to: u.email, type, link: `http://127.0.0.1:${PORT}/auth/v1/verify?token=${token}&type=${type}&redirect_to=${encodeURIComponent(redirect ?? '')}` })
}
function who(req) {
  const t = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '').split('.')[1]
  if (!t) return null
  try {
    const c = JSON.parse(Buffer.from(t, 'base64url').toString())
    return sessions.has(c.session_id) ? users.get(c.sub) ?? null : null
  } catch { return null }
}
const friends = (a, b) => T.friendships.some((f) => f.status === 'accepted' && ((f.requester === a && f.addressee === b) || (f.addressee === a && f.requester === b)))
function visible(table, row, uid, write) {
  if (!uid) return false
  if (table === 'friendships') return row.requester === uid || row.addressee === uid
  if (row[OWNER[table]] === uid) return true
  return !write && table === 'friend_profiles' && friends(uid, row.owner)
}

const RPC = {
  bump_ai_usage: () => 1,
  is_app_admin: () => false,
  get_public_profile: (_, a) => T.public_profiles.filter((r) => r.token === a.p_token).map(({ data, updated_at }) => ({ data, updated_at })),
  get_shared_collection: (_, a) => T.shared_collections.filter((r) => r.token === a.p_token).map(({ title, data, updated_at }) => ({ title, data, updated_at })),
  list_friendships: (u) =>
    T.friendships.filter((f) => f.requester === u.id || f.addressee === u.id).map((f) => {
      const other = f.requester === u.id ? f.addressee : f.requester
      const h = T.user_handles.find((x) => x.user_id === other)
      return { id: f.id, status: f.status, direction: f.requester === u.id ? 'ausgehend' : 'eingehend', user_id: other, handle: h?.handle ?? null, display_name: h?.display_name ?? null, accent: h?.accent ?? null, created_at: f.created_at }
    }),
  set_handle: (u, a) => {
    const h = String(a.p_handle ?? '').trim().toLowerCase()
    if (!/^[a-z0-9_]{3,20}$/.test(h)) return 'ungueltig'
    if (T.user_handles.some((x) => x.handle === h && x.user_id !== u.id)) return 'vergeben'
    const row = T.user_handles.find((x) => x.user_id === u.id)
    const v = { user_id: u.id, handle: h, display_name: (a.p_display_name ?? '').slice(0, 40), accent: a.p_accent ?? null }
    if (row) Object.assign(row, v)
    else T.user_handles.push({ ...v, created_at: now() })
    return 'ok'
  },
  send_friend_request: (u, a) => {
    if (!T.user_handles.some((x) => x.user_id === u.id)) return 'eigener_name_fehlt'
    const t = T.user_handles.find((x) => x.handle === String(a.p_handle ?? '').trim().toLowerCase())
    if (!t) return 'nicht_gefunden'
    if (t.user_id === u.id) return 'selbst'
    const ex = T.friendships.find((f) => (f.requester === u.id && f.addressee === t.user_id) || (f.addressee === u.id && f.requester === t.user_id))
    if (ex) {
      if (ex.status === 'accepted') return 'bereits_befreundet'
      if (ex.requester === u.id) return 'bereits_gesendet'
      ex.status = 'accepted'
      return 'angenommen'
    }
    T.friendships.push({ id: randomUUID(), requester: u.id, addressee: t.user_id, status: 'pending', created_at: now() })
    return 'gesendet'
  },
  respond_friend_request: (u, a) => {
    const i = T.friendships.findIndex((f) => f.id === a.p_id && f.addressee === u.id && f.status === 'pending')
    if (i < 0) return 'nicht_gefunden'
    if (a.p_accept) T.friendships[i].status = 'accepted'
    else T.friendships.splice(i, 1)
    return 'ok'
  },
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
  const q = url.searchParams
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' }
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { ...cors, 'Content-Type': 'application/json', ...headers })
    res.end(body === undefined ? '' : typeof body === 'string' && headers['Content-Type'] ? body : JSON.stringify(body))
  }
  const fail = (status, code, msg) => send(status, { code: status, error_code: code, msg }, { 'x-sb-error-code': code })
  if (req.method === 'OPTIONS') return send(204)
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? (() => { try { return JSON.parse(raw) } catch { return {} } })() : {}
  const me = who(req)
  const p = url.pathname

  if (p === '/__outbox') return send(200, outbox)
  if (p === '/__ai') { aiReply = body; aiCalls = []; return send(200, 'ok') }
  if (p === '/__aicalls') return send(200, aiCalls)
  if (p === '/__speech') { speech = body; return send(200, 'ok') }
  if (p === '/__audio') return send(200, lastAudio)
  if (p === '/__state') return send(200, { users: [...users.values()].map((u) => ({ email: u.email, confirmed: u.confirmed, sessions: [...sessions.values()].filter((s) => s.userId === u.id).length, entries: Object.keys(T.user_state.find((r) => r.user_id === u.id)?.data?.entries ?? {}).length, titel: Object.values(T.user_state.find((r) => r.user_id === u.id)?.data?.works ?? {}).map((w) => w.title) })), friendships: T.friendships.length, profiles: T.friend_profiles.length, shared: T.shared_collections.length, public: T.public_profiles.length })
  if (p === '/__reset') { users.clear(); sessions.clear(); otps.clear(); outbox.length = 0; for (const k in T) T[k] = []; return send(200, 'ok') }
  if (p === '/__expire') { for (const o of otps.values()) o.used = true; return send(200, 'ok') }

  // ── Anmeldung ──
  if (p === '/auth/v1/settings') return send(200, { external: { google: false, email: true }, mailer_autoconfirm: false })
  if (p === '/auth/v1/signup') {
    if ((body.password ?? '').length < 6) return fail(422, 'weak_password', 'Password should be at least 6 characters.')
    const ex = byMail(body.email)
    if (ex?.confirmed) return send(200, pub({ ...ex, id: randomUUID() }, []))
    const u = ex ?? { id: randomUUID(), email: String(body.email).toLowerCase(), password: body.password, confirmed: false, at: now() }
    users.set(u.id, u)
    mail(u, 'signup', q.get('redirect_to'))
    return send(200, pub(u))
  }
  if (p === '/auth/v1/resend' || p === '/auth/v1/recover') {
    const u = byMail(body.email)
    const type = p.endsWith('recover') ? 'recovery' : 'signup'
    if (u?.lastMail && Date.now() - u.lastMail < 3000) return fail(429, 'over_email_send_rate_limit', 'For security purposes, you can only request this after 60 seconds.')
    if (u) { u.lastMail = Date.now(); mail(u, type, q.get('redirect_to')) }
    return send(200, {})
  }
  if (p === '/auth/v1/token') {
    if (q.get('grant_type') === 'password') {
      const u = byMail(body.email)
      if (!u || u.password !== body.password) return fail(400, 'invalid_credentials', 'Invalid login credentials')
      if (!u.confirmed) return fail(400, 'email_not_confirmed', 'Email not confirmed')
      return send(200, grant(u))
    }
    const s = [...sessions.values()].find((x) => x.refresh === body.refresh_token)
    if (!s) return fail(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found')
    const u = users.get(s.userId)
    return send(200, { access_token: jwt(u, s.id), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: s.refresh, user: pub(u) })
  }
  if (p === '/auth/v1/verify') {
    const o = otps.get(q.get('token'))
    const back = q.get('redirect_to') || 'http://localhost:5174'
    if (!o || o.used) return send(303, undefined, { Location: `${back}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=` })
    o.used = true
    const u = users.get(o.userId)
    u.confirmed = true
    const g = grant(u)
    return send(303, undefined, { Location: `${back}#access_token=${g.access_token}&expires_at=${g.expires_at}&expires_in=3600&refresh_token=${g.refresh_token}&token_type=bearer&type=${o.type}` })
  }
  if (p === '/auth/v1/user') {
    if (!me) return fail(403, 'session_not_found', 'Session from session_id claim in JWT does not exist')
    if (req.method === 'PUT') {
      if (body.password === me.password) return fail(422, 'same_password', 'New password should be different from the old password.')
      if (body.password && body.password.length < 6) return fail(422, 'weak_password', 'Password should be at least 6 characters.')
      if (body.password) me.password = body.password
    }
    return send(200, pub(me))
  }
  if (p === '/auth/v1/logout') {
    const t = JSON.parse(Buffer.from((req.headers.authorization ?? '..').split('.')[1] ?? '', 'base64url').toString() || '{}')
    for (const s of [...sessions.values()]) if (q.get('scope') === 'local' ? s.id === t.session_id : s.userId === t.sub) sessions.delete(s.id)
    return send(204)
  }

  // ── Datenbank ──
  if (p.startsWith('/rest/v1/rpc/')) {
    const fn = RPC[p.slice(13)]
    if (!fn) return send(404, { message: 'unbekannt' })
    if (!me && !p.includes('get_')) return send(400, { message: 'Nicht angemeldet' })
    return send(200, fn(me, body))
  }
  if (p.startsWith('/rest/v1/')) {
    const t = p.slice(9)
    if (!T[t]) return send(404, { message: 'Tabelle fehlt: ' + t })
    const match = (r) =>
      [...q].every(([k, v]) => {
        if (['select', 'on_conflict', 'columns', 'limit', 'order'].includes(k)) return true
        if (v.startsWith('eq.')) return String(r[k]) === v.slice(3)
        if (v.startsWith('in.')) return v.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(r[k]))
        return true
      })
    const prefer = req.headers.prefer ?? ''
    const out = (rows, status = 200) => {
      if ((req.headers.accept ?? '').includes('pgrst.object')) return rows.length === 1 ? send(status, rows[0]) : send(406, { code: 'PGRST116', message: 'no rows', details: `Results contain ${rows.length} rows` })
      return send(status, rows)
    }
    const uid = me?.id
    if (req.method === 'GET') return out(T[t].filter((r) => visible(t, r, uid, false) && match(r)))
    if (!uid) return send(401, { code: '42501', message: 'row-level security' })
    if (req.method === 'PATCH') {
      const rows = T[t].filter((r) => visible(t, r, uid, true) && match(r))
      for (const r of rows) Object.assign(r, body, { updated_at: now() })
      return prefer.includes('return=representation') ? out(rows) : send(204)
    }
    if (req.method === 'DELETE') {
      T[t] = T[t].filter((r) => !(visible(t, r, uid, true) && match(r)))
      return send(204)
    }
    if (req.method === 'POST') {
      const key = q.get('on_conflict') || PK[t]
      const rows = []
      for (const row of Array.isArray(body) ? body : [body]) {
        if (OWNER[t] && row[OWNER[t]] !== uid) return send(403, { code: '42501', message: 'new row violates row-level security policy' })
        const ex = T[t].find((r) => r[key] === row[key])
        if (ex && !prefer.includes('merge-duplicates')) return send(409, { code: '23505', message: 'duplicate key' })
        if (ex && !visible(t, ex, uid, true)) return send(403, { code: '42501', message: 'row-level security' })
        const r = ex ? Object.assign(ex, row, { updated_at: now() }) : { ...row, created_at: now(), updated_at: now() }
        if (!ex) T[t].push(r)
        rows.push(r)
      }
      return prefer.includes('return=representation') ? out(rows, 201) : send(201)
    }
  }

  // ── Server-Funktionen ──
  if (p === '/functions/v1/ai') {
    if (body.ping) return send(200, { ok: true })
    if (body.models) return send(200, { models: ['test'], selected: 'test' })
    if (!me) return send(401, { error: 'Bitte melde dich an, um die KI zu nutzen.', needsLogin: true })
    aiCalls.push({ max_tokens: body.max_tokens, sys: body.messages[0].content.length, user: body.messages.at(-1).content })
    const next = Array.isArray(aiReply) ? (aiReply.length > 1 ? aiReply.shift() : aiReply[0]) : aiReply
    if (next?.error) return send(next.status ?? 502, { error: next.error })
    return send(200, { content: JSON.stringify(next) })
  }
  if (p === '/functions/v1/speech') {
    if (!me) return send(401, { error: 'Bitte melde dich an, um die Spracheingabe zu nutzen.', needsLogin: true })
    lastAudio = { typ: req.headers['content-type']?.split(';')[0], bytes: raw.length, teil: raw.match(/Content-Type: ([^\r\n]+)/)?.[1] }
    return speech.error ? send(502, speech) : send(200, speech)
  }
  if (p === '/functions/v1/profile') {
    const r = T.public_profiles.find((x) => x.token === q.get('t'))
    return r ? send(200, r.data.text, { 'Content-Type': 'text/plain; charset=utf-8' }) : send(404, { error: 'nicht gefunden' })
  }
  if (p === '/functions/v1/media-proxy' || p === '/functions/v1/import-lookup' || p === '/functions/v1/figuren') {
    try {
      const r = await fetch(LIVE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` }, body: raw })
      return send(r.status, await r.json())
    } catch { return send(502, { error: 'nicht erreichbar' }) }
  }
  if (p.startsWith('/functions/v1/')) return send(503, { error: 'im Testserver nicht vorhanden' })
  send(404, { message: 'unbekannt: ' + p })
}).listen(PORT, '127.0.0.1', () => console.log(`Testserver: http://127.0.0.1:${PORT}`))
