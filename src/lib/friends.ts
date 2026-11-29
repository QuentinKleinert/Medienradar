// Freundschaften über Konten: eigener Nutzername, Anfragen senden und
// beantworten, Freundesprofile lesen. Was Freunde sehen, liegt als
// Schnappschuss in `friend_profiles` – die Datenbank gibt ihn nur an
// Personen heraus, mit denen eine angenommene Freundschaft besteht.

import { create } from 'zustand'
import { localStateBelongsTo, useAuth } from './auth'
import { buildProfileSnapshot, type ProfileSnapshot } from './sharing'
import { useStore } from './store'
import { supabase } from './supabase'

export interface Friendship {
  id: string
  status: 'pending' | 'accepted'
  direction: 'ausgehend' | 'eingehend'
  userId: string
  handle: string | null
  displayName: string | null
  accent: string | null
  createdAt: string
}

interface FriendNetState {
  loaded: boolean
  handle: string | null
  friendships: Friendship[]
  error: string | null
}

const EMPTY: FriendNetState = { loaded: false, handle: null, friendships: [], error: null }

export const useFriendNet = create<FriendNetState>(() => ({ ...EMPTY }))

// ─── Nutzername ──────────────────────────────────────────────────────────

export const HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/

export function normalizeHandle(input: string): string {
  return input.trim().replace(/^@+/, '').toLowerCase()
}

// Vorschlag aus dem Anzeigenamen: „Quentin K.“ → „quentin_k“
export function suggestHandle(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20)
  return base.length >= 3 ? base : ''
}

let handleMetaKey = '' // zuletzt an den Server gemeldeter Name/Farbe

export type HandleResult = 'ok' | 'ungueltig' | 'vergeben' | 'fehler'

export async function saveHandle(input: string): Promise<{ result: HandleResult; error?: string }> {
  const handle = normalizeHandle(input)
  if (!HANDLE_PATTERN.test(handle)) return { result: 'ungueltig' }
  const p = useStore.getState().profile
  const { data, error } = await supabase.rpc('set_handle', {
    p_handle: handle,
    p_display_name: p.displayName.trim().slice(0, 40),
    p_accent: p.accent,
  })
  if (error) return { result: 'fehler', error: error.message }
  if (data !== 'ok') return { result: data as HandleResult }
  handleMetaKey = `${handle}|${p.displayName.trim()}|${p.accent}`
  useFriendNet.setState({ handle })
  scheduleFriendPublish(800)
  return { result: 'ok' }
}

// ─── Freundschaften laden und ändern ─────────────────────────────────────

let lastRefresh = 0
let publishedFor: string | null = null

export async function refreshFriendNet(): Promise<void> {
  const session = useAuth.getState().session
  if (!session) {
    useFriendNet.setState({ ...EMPTY })
    return
  }
  lastRefresh = Date.now()
  const [h, f] = await Promise.all([
    supabase
      .from('user_handles')
      .select('handle, display_name, accent')
      .eq('user_id', session.user.id)
      .maybeSingle(),
    supabase.rpc('list_friendships'),
  ])
  // Inzwischen abgemeldet oder Konto gewechselt → Ergebnis verwerfen
  if (useAuth.getState().session?.user.id !== session.user.id) return
  const error = h.error?.message ?? f.error?.message ?? null
  const handle = (h.data?.handle as string | undefined) ?? null
  if (h.data) handleMetaKey = `${h.data.handle}|${h.data.display_name ?? ''}|${h.data.accent ?? ''}`
  const rows = (f.data ?? []) as {
    id: string
    status: 'pending' | 'accepted'
    direction: 'ausgehend' | 'eingehend'
    user_id: string
    handle: string | null
    display_name: string | null
    accent: string | null
    created_at: string
  }[]
  useFriendNet.setState({
    loaded: true,
    error,
    handle: h.error ? useFriendNet.getState().handle : handle,
    friendships: f.error
      ? useFriendNet.getState().friendships
      : rows.map((r) => ({
          id: r.id,
          status: r.status,
          direction: r.direction,
          userId: r.user_id,
          handle: r.handle,
          displayName: r.display_name,
          accent: r.accent,
          createdAt: r.created_at,
        })),
  })
  // Einmal je Anmeldung den Schnappschuss für Freunde auffrischen
  if (handle && publishedFor !== session.user.id) {
    publishedFor = session.user.id
    scheduleFriendPublish(2500)
  }
}

export type SendResult =
  | 'gesendet'
  | 'bereits_gesendet'
  | 'bereits_befreundet'
  | 'angenommen'
  | 'nicht_gefunden'
  | 'selbst'
  | 'eigener_name_fehlt'
  | 'limit'
  | 'ungueltig'
  | 'fehler'

export async function sendFriendRequest(input: string): Promise<{ result: SendResult; handle: string; error?: string }> {
  const handle = normalizeHandle(input)
  if (!HANDLE_PATTERN.test(handle)) return { result: 'ungueltig', handle }
  const { data, error } = await supabase.rpc('send_friend_request', { p_handle: handle })
  if (error) return { result: 'fehler', handle, error: error.message }
  await refreshFriendNet()
  return { result: data as SendResult, handle }
}

export function sendResultText(result: SendResult, handle: string, error?: string): string {
  switch (result) {
    case 'gesendet':
      return `Anfrage an @${handle} gesendet. Sobald sie angenommen ist, seht ihr eure Profile.`
    case 'bereits_gesendet':
      return `Du hast @${handle} schon eine Anfrage geschickt – sie wartet noch auf Antwort.`
    case 'bereits_befreundet':
      return `Mit @${handle} bist du schon befreundet.`
    case 'angenommen':
      return `@${handle} hatte dich schon angefragt – ihr seid jetzt befreundet.`
    case 'nicht_gefunden':
      return `Niemand heißt @${handle}. Achte auf die genaue Schreibweise – Nutzernamen lassen sich nicht durchsuchen.`
    case 'selbst':
      return 'Das ist dein eigener Nutzername.'
    case 'eigener_name_fehlt':
      return 'Lege zuerst deinen eigenen Nutzernamen fest.'
    case 'limit':
      return 'Du hast schon 30 offene Anfragen. Warte, bis einige beantwortet sind.'
    case 'ungueltig':
      return 'Nutzernamen bestehen aus 3–20 Kleinbuchstaben, Ziffern oder Unterstrichen.'
    default:
      return `Anfrage fehlgeschlagen${error ? `: ${error}` : ''}`
  }
}

export async function respondFriendRequest(id: string, accept: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('respond_friend_request', { p_id: id, p_accept: accept })
  await refreshFriendNet()
  return !error && data === 'ok'
}

// Freundschaft beenden bzw. eigene Anfrage zurückziehen
export async function removeFriendship(id: string): Promise<boolean> {
  const { error } = await supabase.from('friendships').delete().eq('id', id)
  await refreshFriendNet()
  return !error
}

export function friendName(f: Pick<Friendship, 'displayName' | 'handle'>): string {
  return f.displayName?.trim() || (f.handle ? `@${f.handle}` : 'Unbekannt')
}

// ─── Profil für Freunde ──────────────────────────────────────────────────

export async function fetchFriendProfile(
  userId: string,
): Promise<{ snapshot?: ProfileSnapshot; updatedAt?: string; error?: string }> {
  const { data, error } = await supabase
    .from('friend_profiles')
    .select('data, updated_at')
    .eq('owner', userId)
    .maybeSingle()
  if (error) return { error: error.message }
  if (!data) return {}
  return { snapshot: data.data as ProfileSnapshot, updatedAt: data.updated_at as string }
}

let friendTimer: ReturnType<typeof setTimeout> | null = null
let friendRetries = 0

export function scheduleFriendPublish(delay = 5000) {
  if (friendTimer) clearTimeout(friendTimer)
  friendTimer = setTimeout(() => void publishFriendProfile(), delay)
}

export async function publishFriendProfile(): Promise<{ ok: boolean; error?: string }> {
  const session = useAuth.getState().session
  const { handle } = useFriendNet.getState()
  const profile = useStore.getState().profile
  // Ohne Nutzernamen kann niemand befreundet sein → nichts zu veröffentlichen
  if (!session || !handle || profile.friendsVisible === false) return { ok: false }
  // Erst veröffentlichen, wenn dieser Browser den Konto-Stand hat – sonst
  // könnte ein frisches Gerät kurz ein leeres Profil hochladen.
  if (!localStateBelongsTo(session.user.id)) {
    if (friendRetries++ < 20) scheduleFriendPublish(4000)
    return { ok: false }
  }
  friendRetries = 0
  const snap = { ...buildProfileSnapshot('freunde'), handle }
  const { error } = await supabase
    .from('friend_profiles')
    .upsert({ owner: session.user.id, data: snap }, { onConflict: 'owner' })
  if (error) return { ok: false, error: error.message }
  // Name und Farbe beim Nutzernamen aktuell halten (erscheinen in Anfragen)
  const key = `${handle}|${profile.displayName.trim()}|${profile.accent}`
  if (key !== handleMetaKey) {
    const r = await supabase.rpc('set_handle', {
      p_handle: handle,
      p_display_name: profile.displayName.trim().slice(0, 40),
      p_accent: profile.accent,
    })
    if (!r.error && r.data === 'ok') handleMetaKey = key
  }
  return { ok: true }
}

export async function unpublishFriendProfile(): Promise<{ ok: boolean; error?: string }> {
  const session = useAuth.getState().session
  if (!session) return { ok: true }
  if (friendTimer) clearTimeout(friendTimer)
  const { error } = await supabase.from('friend_profiles').delete().eq('owner', session.user.id)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

let started = false

export function initFriendSync() {
  if (started) return
  started = true

  if (useAuth.getState().session) void refreshFriendNet()
  useAuth.subscribe((state, prev) => {
    const id = state.session?.user.id
    if (id === prev.session?.user.id) return
    // Konto gewechselt: nichts vom vorherigen Konto stehen lassen
    useFriendNet.setState({ ...EMPTY })
    publishedFor = null
    handleMetaKey = ''
    if (id) void refreshFriendNet()
    else {
      if (friendTimer) clearTimeout(friendTimer)
      publishedFor = null
      handleMetaKey = ''
      useFriendNet.setState({ ...EMPTY })
    }
  })

  // Änderungen an Bibliothek, Sammlungen oder Profil → Freundesprofil nachziehen
  useStore.subscribe((state, prev) => {
    if (!useAuth.getState().session || !useFriendNet.getState().handle) return
    if (state.profile.friendsVisible === false) return
    if (
      state.entries === prev.entries &&
      state.works === prev.works &&
      state.collections === prev.collections &&
      state.profile === prev.profile &&
      // folgt die Profil-Anordnung der Bibliothek, zählt auch deren Ansicht
      !(state.profile.profileSectionsMode === 'bibliothek' && state.libraryPrefs !== prev.libraryPrefs)
    )
      return
    scheduleFriendPublish(5000)
  })

  // Zurück im Tab → neue Anfragen abholen
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !useAuth.getState().session) return
    if (Date.now() - lastRefresh < 60_000) return
    void refreshFriendNet()
  })
}
