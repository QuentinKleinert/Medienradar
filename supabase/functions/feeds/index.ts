// Medienradar: RSS-Abruf auf dem Server (umgeht CORS der Nachrichtenseiten).
// Der Client schickt die Feed-URLs, die Funktion liefert die Einträge zurück.
// Nur für angemeldete Nutzer – sonst wäre die Funktion ein offener Abruf-Proxy.
import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { XMLParser } from 'npm:fast-xml-parser@4.5.0'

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

// Die Signatur des Tokens hat das Supabase-Gateway bereits geprüft (verify_jwt)
function isSignedIn(req: Request): boolean {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const parts = token.split('.')
  if (parts.length !== 3) return false
  try {
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    while (b64.length % 4) b64 += '='
    const c = JSON.parse(atob(b64))
    return c.role === 'authenticated' && !!c.sub
  } catch {
    return false
  }
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' })

function stripHtml(s: unknown): string {
  if (typeof s !== 'string') return ''
  return s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()
}

interface FeedItem {
  feedUrl: string
  feedTitle: string
  title: string
  link: string
  description: string
  pubDate: string | null
}

function toIso(v: unknown): string | null {
  if (!v) return null
  const d = new Date(String(v))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

async function fetchFeed(url: string): Promise<{ items: FeedItem[]; error?: string }> {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return { items: [], error: 'Nur http(s)-URLs' }
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/.test(u.hostname) || !u.hostname.includes('.')) {
      return { items: [], error: 'Interne Adressen sind nicht erlaubt' }
    }
    const res = await fetch(url, {
      signal: AbortSignal.timeout(12000),
      headers: { 'User-Agent': 'MedienradarFeedReader/1.0 (personal project)', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
      redirect: 'follow',
    })
    if (!res.ok) return { items: [], error: `HTTP ${res.status}` }
    const xml = (await res.text()).slice(0, 3_000_000)
    const doc = parser.parse(xml)

    // RSS 2.0
    const channel = doc?.rss?.channel
    if (channel) {
      const feedTitle = stripHtml(channel.title) || url
      const raw = Array.isArray(channel.item) ? channel.item : channel.item ? [channel.item] : []
      return {
        items: raw.slice(0, 30).map((it: Record<string, unknown>) => ({
          feedUrl: url,
          feedTitle,
          title: stripHtml(it.title),
          link: typeof it.link === 'string' ? it.link : String((it.link as Record<string, unknown>)?.['@_href'] ?? ''),
          description: stripHtml(it.description ?? it['content:encoded']).slice(0, 600),
          pubDate: toIso(it.pubDate),
        })),
      }
    }
    // Atom
    const feed = doc?.feed
    if (feed) {
      const feedTitle = stripHtml(feed.title) || url
      const raw = Array.isArray(feed.entry) ? feed.entry : feed.entry ? [feed.entry] : []
      return {
        items: raw.slice(0, 30).map((it: Record<string, unknown>) => {
          const links = Array.isArray(it.link) ? it.link : [it.link]
          const alt = (links as Record<string, unknown>[]).find((l) => l?.['@_rel'] !== 'self') ?? links[0]
          return {
            feedUrl: url,
            feedTitle,
            title: stripHtml(it.title),
            link: String((alt as Record<string, unknown>)?.['@_href'] ?? ''),
            description: stripHtml(it.summary ?? it.content).slice(0, 600),
            pubDate: toIso(it.updated ?? it.published),
          }
        }),
      }
    }
    return { items: [], error: 'Kein RSS/Atom-Format erkannt' }
  } catch (e) {
    return { items: [], error: e instanceof Error ? e.message : String(e) }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405)
  if (!isSignedIn(req)) {
    return json({ error: 'Bitte melde dich an, um Nachrichten abzurufen.', needsLogin: true }, 401)
  }
  try {
    const { urls } = await req.json()
    if (!Array.isArray(urls) || urls.length === 0) return json({ error: 'urls fehlt' }, 400)
    const unique = [...new Set(urls.map(String))].slice(0, 12)
    const results = await Promise.all(unique.map(fetchFeed))
    const items = results.flatMap((r) => r.items)
    const errors = unique
      .map((u, i) => ({ url: u, error: results[i].error }))
      .filter((e) => e.error)
    return json({ items, errors, fetchedAt: new Date().toISOString() })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
