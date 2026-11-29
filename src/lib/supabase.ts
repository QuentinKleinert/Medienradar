// Supabase-Anbindung (Konto, Cloud-Sync, Edge Functions).
// Der „anon“-Schlüssel ist für den Browser bestimmt; private Daten schützt
// Row Level Security auf dem Server.

import { createClient, type Session } from '@supabase/supabase-js'

// Nur der lokale Testserver (npm run dev -- --mode test) setzt diese Werte –
// ausgeliefert wird immer das echte Projekt.
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || 'https://mqyucvgccfoauxclnoxn.supabase.co'
const SUPABASE_ANON_KEY: string =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1xeXVjdmdjY2ZvYXV4Y2xub3huIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ0OTMzNDAsImV4cCI6MjExMDA2OTM0MH0.FISMRXfsSYkHQIU8KnQb2LoZS8QQ9M5qTuSCuSqj4sc'

// ─── E-Mail-Links (Passwort vergessen, E-Mail bestätigen) ─────────────────
// Der Link kommt als #access_token=…&type=recovery zurück – oder, wenn er
// abgelaufen bzw. schon benutzt ist, als #error=…&error_code=otp_expired.
// Beides muss gelesen werden, bevor die Seitennavigation den Teil hinter „#“
// ersetzt; sonst verpufft der Link wortlos.

export const RECOVERY_KEY = 'medienradar-neues-passwort'

export interface AuthLink {
  type?: string // recovery, signup, magiclink, email_change …
  error?: string
  errorCode?: string
  email?: string
  userId?: string
  // Anmeldung eines anderen Kontos, als hier angemeldet ist – noch nicht übernommen
  other?: { access_token: string; refresh_token: string }
}

function tokenClaims(token: string): { sub?: string; email?: string } {
  try {
    const b64 = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))) as { sub?: string; email?: string }
  } catch {
    return {}
  }
}

// Wer ist in diesem Browser schon angemeldet?
function storedUser(): { id?: string; email?: string } {
  try {
    const ref = new URL(SUPABASE_URL).hostname.split('.')[0]
    const raw = JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`) ?? 'null') as { user?: { id?: string; email?: string } } | null
    return raw?.user ?? {}
  } catch {
    return {}
  }
}

function takeAuthLink(): AuthLink | null {
  const params = new URLSearchParams(window.location.hash.replace(/^#\/?/, ''))
  const search = new URLSearchParams(window.location.search)
  const get = (k: string) => params.get(k) ?? search.get(k)
  const clean = () => window.history.replaceState(null, '', `${window.location.pathname}#/einstellungen?tab=konto`)
  if (get('error') || get('error_code')) {
    clean()
    return { error: get('error_description') ?? get('error') ?? 'Fehler', errorCode: get('error_code') ?? undefined }
  }
  const token = params.get('access_token')
  if (!token) return null
  const link = tokenClaims(token)
  const current = storedUser()
  // Link eines anderen Kontos (z. B. weitergeleitet): nie stillschweigend
  // umsteigen – die App fragt nach (AuthDialogs)
  if (current.id && link.sub && current.id !== link.sub) {
    clean()
    return {
      type: params.get('type') ?? undefined,
      email: link.email,
      userId: link.sub,
      other: { access_token: token, refresh_token: params.get('refresh_token') ?? '' },
    }
  }
  // „Passwort vergessen“: schon vor der Anmeldung merken, damit auch andere offene
  // Tabs wissen, dass erst ein neues Passwort fällig ist
  if (params.get('type') === 'recovery' && link.sub) {
    try {
      localStorage.setItem(RECOVERY_KEY, link.sub)
    } catch {
      /* nur für diese Seite */
    }
  }
  return { type: params.get('type') ?? undefined, email: link.email, userId: link.sub }
}

export const authLink: AuthLink | null = takeAuthLink()

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

export type { Session }

// Kleiner Helfer für Edge-Function-Aufrufe mit sauberer Fehlermeldung
export async function invokeFunction<T>(
  name: string,
  body: unknown,
): Promise<{ data?: T; error?: string; missingSecret?: boolean; needsLogin?: boolean }> {
  try {
    const { data, error } = await supabase.functions.invoke(name, {
      body: body as Record<string, unknown>,
    })
    if (error) {
      // supabase-js versteckt den Response-Body bei non-2xx – versuchen zu lesen
      const ctx = (error as { context?: Response }).context
      if (ctx) {
        try {
          const parsed = await ctx.json()
          return {
            error: parsed.error ?? error.message,
            missingSecret: parsed.missingSecret,
            needsLogin: parsed.needsLogin,
          }
        } catch {
          /* ignorieren */
        }
      }
      return { error: error.message }
    }
    if (data && typeof data === 'object' && 'error' in data && (data as { error?: string }).error) {
      return {
        error: (data as { error: string }).error,
        missingSecret: (data as { missingSecret?: boolean }).missingSecret,
      }
    }
    return { data: data as T }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

// Welche Anmeldewege im Projekt aktiviert sind (öffentliche Information)
let authSettings: Promise<{ google: boolean }> | null = null
export function fetchAuthSettings(): Promise<{ google: boolean }> {
  authSettings ??= fetch(`${SUPABASE_URL}/auth/v1/settings`, {
    headers: { apikey: SUPABASE_ANON_KEY },
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => ({ google: !!d?.external?.google }))
    .catch(() => ({ google: false }))
  return authSettings
}
