// Konto & Cloud-Sync (F10): Supabase Auth mit E-Mail/Passwort und Google.
// Der lokale Zustand bleibt die Arbeitsgrundlage (offline nutzbar); wer
// angemeldet ist, bekommt ihn zusätzlich in der Cloud gesichert und kann
// ihn auf anderen Geräten laden.

import { create } from 'zustand'
import { deleteBackup, deleteBackupsOf, listBackups, readBackup, saveBackup } from './backup'
import { exportAllJSON, useStore, useToasts } from './store'
import { authLink, RECOVERY_KEY, supabase, type AuthLink, type Session } from './supabase'

// Beim Abgleich muss die Person entscheiden: Konto-Stand oder dieser Browser
export interface SyncChoice {
  remoteAt: string
  remoteWorks: number
  localWorks: number
}

interface AuthState {
  session: Session | null
  ready: boolean
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error'
  syncError?: string
  lastSyncedAt?: string
  remoteUpdatedAt?: string
  isAdmin: boolean // Betreiber: sieht die technische Einrichtung
  recovery: boolean // über „Passwort vergessen“ da → neues Passwort festlegen
  link: AuthLink | null // Ergebnis eines E-Mail-Links (Fehler, bestätigt …)
  choice: SyncChoice | null
  choiceOpen: boolean
  // Zuletzt angemeldetes Konto, dessen Daten noch hier liegen (Sitzung beendet)
  lastAccount: { userId: string; email?: string } | null
}

// „Passwort vergessen“: Der Link meldet technisch schon an. Bis das neue Passwort
// gespeichert ist, bleibt das Fenster offen (auch nach Neuladen und in anderen
// Tabs) und es wird nichts abgeglichen; Abbrechen meldet wieder ab.
function recoveryFor(): string | null {
  try {
    return localStorage.getItem(RECOVERY_KEY)
  } catch {
    return null
  }
}
export function setRecovery(on: boolean, userId?: string) {
  try {
    if (on) localStorage.setItem(RECOVERY_KEY, userId ?? useAuth.getState().session?.user.id ?? '')
    else localStorage.removeItem(RECOVERY_KEY)
  } catch {
    /* nur für diese Seite */
  }
  useAuth.setState({ recovery: on })
}

// Ohne neues Passwort abbrechen → auf diesem Gerät wieder abmelden. Die Daten in
// diesem Browser bleiben, wie sie vor dem Link waren.
export async function cancelRecovery(): Promise<void> {
  signingOut = true
  try {
    await supabase.auth.signOut({ scope: 'local' })
  } finally {
    signingOut = false
  }
  setRecovery(false)
}

export const useAuth = create<AuthState>(() => ({
  session: null,
  ready: false,
  syncStatus: 'idle',
  isAdmin: false,
  recovery: (authLink?.type === 'recovery' && !authLink.other) || !!recoveryFor(),
  link: authLink,
  choice: null,
  choiceOpen: false,
  lastAccount: null,
}))

// Gibt es zu der Adresse schon ein (bestätigtes) Konto, antwortet Supabase
// genauso wie bei einer neuen Anmeldung, verschickt aber nichts – erkennbar an
// der leeren Liste der Anmeldewege.
export async function signUpWithEmail(email: string, password: string) {
  const r = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: window.location.origin },
  })
  const exists = !r.error && !r.data.session && r.data.user?.identities?.length === 0
  return { ...r, exists }
}

export async function signInWithEmail(email: string, password: string) {
  return supabase.auth.signInWithPassword({ email, password })
}

export async function resendConfirmation(email: string) {
  return supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: window.location.origin } })
}

export async function signInWithGoogle() {
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  })
}

export async function sendPasswordReset(email: string) {
  return supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin,
  })
}

// Neues Passwort speichern (nach „Passwort vergessen“ oder in den Einstellungen)
export async function changePassword(password: string) {
  const r = await supabase.auth.updateUser({ password })
  if (!r.error) {
    setRecovery(false)
    void reconcile() // erst jetzt die Kontodaten laden
  }
  return r
}

// Fehlermeldungen des Anmeldedienstes verständlich machen
export function authErrorText(e: { message: string; code?: string; status?: number }): string {
  const m = e.message
  const c = e.code ?? ''
  if (c === 'invalid_credentials' || /invalid login credentials/i.test(m)) return 'E-Mail oder Passwort stimmt nicht.'
  if (c === 'email_not_confirmed' || /email not confirmed/i.test(m)) return 'Bitte bestätige zuerst deine E-Mail-Adresse (Link in der Bestätigungs-Mail, auch im Spam-Ordner nachsehen).'
  if (c === 'user_already_exists' || /already registered/i.test(m)) return 'Zu dieser E-Mail gibt es schon ein Konto – bitte anmelden.'
  if (c === 'same_password' || /should be different/i.test(m)) return 'Das ist dein bisheriges Passwort – bitte ein anderes wählen.'
  if (c === 'weak_password' || /password should be at least|weak/i.test(m)) return 'Das Passwort ist zu kurz oder zu einfach (mindestens 6 Zeichen).'
  if (c === 'over_email_send_rate_limit' || /email rate limit|only request this after/i.test(m))
    return 'Gerade wurde schon eine E-Mail verschickt. Bitte schau in dein Postfach (auch Spam) – eine neue geht erst nach einer Wartezeit, im Zweifel in einer Stunde.'
  if (c === 'reauthentication_needed' || /reauthentication/i.test(m)) return 'Zur Sicherheit bitte einmal ab- und wieder anmelden und es dann erneut versuchen.'
  if (c === 'session_not_found' || /session.*missing/i.test(m)) return 'Die Anmeldung ist abgelaufen – bitte den Link aus der E-Mail neu anfordern.'
  if (/rate limit|too many/i.test(m)) return 'Zu viele Versuche – bitte kurz warten.'
  if (c === 'validation_failed' || /invalid format|unable to validate email/i.test(m)) return 'Die E-Mail-Adresse sieht nicht richtig aus.'
  if (/provider is not enabled|unsupported provider/i.test(m)) return 'Die Anmeldung mit Google ist gerade nicht verfügbar – bitte E-Mail und Passwort nutzen.'
  if (/failed to fetch|network/i.test(m)) return 'Keine Verbindung – bitte prüfe dein Internet und versuch es noch einmal.'
  return m
}

// Link eines anderen Kontos: auf Wunsch dorthin wechseln. Erst sichern, was in
// diesem Konto noch nicht gespeichert ist.
export async function switchToLinkAccount(): Promise<string | null> {
  const link = useAuth.getState().link
  if (!link?.other) return null
  if (readMeta().dirty) await pushState()
  // vor dem Wechsel merken, damit nicht schon abgeglichen wird
  if (link.type === 'recovery') setRecovery(true, link.userId)
  const { error } = await supabase.auth.setSession(link.other)
  if (error) {
    setRecovery(false)
    return authErrorText(error)
  }
  useAuth.setState({ link: null })
  return null
}

export function authLinkErrorText(l: AuthLink): string {
  if (l.errorCode === 'otp_expired' || /expired|invalid/i.test(l.error ?? ''))
    return 'Dieser Link aus der E-Mail ist abgelaufen oder wurde schon benutzt. Links gelten nur einmal und nur für kurze Zeit – fordere einfach einen neuen an. (War es die Bestätigung deiner E-Mail? Dann versuch einfach, dich anzumelden.)'
  return `Der Link aus der E-Mail hat nicht funktioniert (${l.error}).`
}

// ─── Cloud-Sync ───────────────────────────────────────────────────────────
// Grundsatz: Der lokale Stand wird nie stillschweigend durch einen älteren
// ersetzt, ein neuerer Stand im Konto nie stillschweigend überschrieben, und
// Daten eines Kontos gelangen nie in ein anderes. Dafür merkt sich jeder
// Browser, zu welchem Konto die Daten gehören, welchen Stand er zuletzt gesehen
// hat und ob es seitdem Änderungen gab. Vor jedem Ersetzen wird gesichert.

const SYNC_KEY = 'medienradar-sync'

interface SyncMeta {
  syncedAt?: string // Zeitstempel des Konto-Stands, den dieser Browser zuletzt kannte
  dirty?: boolean // lokale Änderungen seit dem letzten Abgleich
  userId?: string // zu welchem Konto die lokalen Daten gehören
  email?: string // zum Vorausfüllen beim erneuten Anmelden
}

function readMeta(): SyncMeta {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY) ?? '{}') as SyncMeta
  } catch {
    return {}
  }
}

// Hält dieser Browser den Stand dieses Kontos? (erst nach dem Abgleich beim Anmelden)
export function localStateBelongsTo(userId: string): boolean {
  const meta = readMeta()
  return meta.userId === userId && !!meta.syncedAt
}

function writeMeta(patch: Partial<SyncMeta>) {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify({ ...readMeta(), ...patch }))
  } catch {
    /* Speicher nicht verfügbar → Abgleich fragt im Zweifel nach */
  }
}

function clearMeta() {
  try {
    localStorage.removeItem(SYNC_KEY)
  } catch {
    /* ignorieren */
  }
}

let pushTimer: ReturnType<typeof setTimeout> | null = null
let suppressPush = false
// Für welches Konto ist der Abgleich abgeschlossen? Vorher wird nie hochgeladen.
let readyFor: string | null = null

type Remote = { data: unknown; updated_at: string }

const failSync = (message: string) => {
  useAuth.setState({ syncStatus: 'error', syncError: message })
  return false
}

// update = nur, wenn im Konto noch der bekannte Stand liegt · insert = nur, wenn
// das Konto noch leer ist · force = nach ausdrücklicher Entscheidung
async function upload(session: Session, how: 'update' | 'insert' | 'force'): Promise<'ok' | 'konflikt' | 'fehler'> {
  useAuth.setState({ syncStatus: 'syncing', syncError: undefined })
  const payload = JSON.parse(exportAllJSON())
  const started = useStore.getState()
  const row = { user_id: session.user.id, data: payload }
  // Den Zeitstempel setzt die Datenbank (unabhängig von der Geräteuhr)
  const q =
    how === 'update'
      ? supabase.from('user_state').update({ data: payload }).eq('user_id', session.user.id).eq('updated_at', readMeta().syncedAt ?? '').select('updated_at')
      : how === 'insert'
        ? supabase.from('user_state').insert(row).select('updated_at')
        : supabase.from('user_state').upsert(row).select('updated_at')
  const { data, error } = await q
  if (error) {
    if (how === 'insert' && error.code === '23505') return 'konflikt' // inzwischen angelegt
    failSync(error.message)
    return 'fehler'
  }
  if (!data?.length) return 'konflikt'
  const updatedAt = (data[0] as { updated_at: string }).updated_at
  // Während des Hochladens weitergearbeitet? Dann bleibt der Rest „ungesichert“
  const changed = useStore.getState().entries !== started.entries || useStore.getState().collections !== started.collections
  writeMeta({ syncedAt: updatedAt, dirty: changed, userId: session.user.id, email: session.user.email })
  useAuth.setState({ syncStatus: 'synced', lastSyncedAt: updatedAt, remoteUpdatedAt: updatedAt })
  return 'ok'
}

// Speichert den lokalen Stand im Konto – nur nach abgeschlossenem Abgleich.
// Hat inzwischen ein anderes Gerät gespeichert, wird nachgefragt.
export async function pushState(): Promise<boolean> {
  const session = useAuth.getState().session
  if (!session) return false
  if (readyFor !== session.user.id) {
    if (useAuth.getState().choice) return false // Entscheidung steht noch aus
    await reconcile()
    return readyFor === session.user.id && useAuth.getState().syncStatus === 'synced'
  }
  const r = await upload(session, 'update')
  if (r === 'ok') return true
  if (r === 'fehler') return false
  readyFor = null
  await reconcile()
  return readyFor === session.user.id && useAuth.getState().syncStatus === 'synced'
}

async function fetchRemote(session: Session): Promise<{ ok: boolean; remote: Remote | null }> {
  const { data, error } = await supabase
    .from('user_state')
    .select('data, updated_at')
    .eq('user_id', session.user.id)
    .maybeSingle()
  if (error) {
    failSync(error.message)
    return { ok: false, remote: null }
  }
  if (data) useAuth.setState({ remoteUpdatedAt: data.updated_at })
  return { ok: true, remote: data }
}

function quietly<T>(fn: () => T): T {
  suppressPush = true
  try {
    return fn()
  } finally {
    suppressPush = false
  }
}

function applyRemote(remote: Remote): boolean {
  const session = useAuth.getState().session
  const result = quietly(() => useStore.getState().importAll(JSON.stringify(remote.data)))
  if (result.ok) {
    writeMeta({ syncedAt: remote.updated_at, dirty: false, userId: session?.user.id, email: session?.user.email })
    useAuth.setState({ syncStatus: 'synced', lastSyncedAt: remote.updated_at })
  }
  return result.ok
}

// Konto-Stand von Hand laden (Einstellungen) – der bisherige wird gesichert
export async function pullState(): Promise<boolean> {
  const session = useAuth.getState().session
  if (!session) return false
  const { remote } = await fetchRemote(session)
  if (!remote) return false
  if (!localIsEmpty()) await saveBackup(exportAllJSON(), session.user.id, 'vor dem Laden des Konto-Stands')
  const ok = applyRemote(remote)
  if (ok) {
    readyFor = session.user.id
    pendingRemote = null
    useAuth.setState({ choice: null, choiceOpen: false })
  }
  return ok
}

// Eine Sicherung aus diesem Browser zurückholen
export async function restoreBackup(id: string): Promise<boolean> {
  const json = await readBackup(id)
  if (!json) return false
  const uid = useAuth.getState().session?.user.id ?? readMeta().userId
  if (!localIsEmpty()) await saveBackup(exportAllJSON(), uid, 'vor dem Wiederherstellen einer Sicherung')
  const ok = useStore.getState().importAll(json).ok // danach wie eine normale Änderung hochladen
  if (ok) await deleteBackup(id) // ist jetzt wieder der aktuelle Stand
  return ok
}

function schedulePush() {
  if (suppressPush) return
  writeMeta({ dirty: true })
  if (!useAuth.getState().session) return
  if (pushTimer) clearTimeout(pushTimer)
  pushTimer = setTimeout(() => {
    void pushState()
  }, 4000)
}

function isNewer(remoteAt: string, knownAt?: string): boolean {
  if (!knownAt) return true
  return Date.parse(remoteAt) > Date.parse(knownAt) + 500
}

// Inhaltsvergleich unabhängig von der Schlüsselreihenfolge (die Datenbank
// sortiert JSON-Schlüssel um)
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    return `{${Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

function sameContent(remoteData: unknown): boolean {
  try {
    const remote = (remoteData ?? {}) as Record<string, unknown>
    const local = JSON.parse(exportAllJSON()) as Record<string, unknown>
    return (['entries', 'collections', 'universes', 'newsSubs', 'friends', 'profile'] as const).every(
      (k) =>
        stable(remote[k] ?? (k === 'friends' ? [] : undefined)) ===
        stable(local[k] ?? (k === 'friends' ? [] : undefined)),
    )
  } catch {
    return false
  }
}

function localIsEmpty(): boolean {
  const st = useStore.getState()
  return Object.keys(st.entries).length === 0 && st.collections.length === 0
}

// Abmelden – nur auf diesem Gerät (scope 'local'); „global“ beendet bewusst alle
// Sitzungen. Sind die Daten sicher im Konto, wird dieser Browser geleert – so
// sieht die nächste Person am selben Gerät nichts davon.
let signingOut = false

export async function signOut(scope: 'local' | 'global' = 'local'): Promise<{ cleared: boolean; error?: string }> {
  if (pushTimer) clearTimeout(pushTimer)
  const userId = useAuth.getState().session?.user.id
  const meta = readMeta()
  let safe = !!userId && meta.userId === userId && !!meta.syncedAt && !meta.dirty
  if (!safe && userId) safe = (await pushState()) && !readMeta().dirty
  signingOut = true
  try {
    const { error } = await supabase.auth.signOut({ scope })
    // Auf allen Geräten: ohne Verbindung hat der Server nichts beendet
    if (error && scope === 'global') return { cleared: false, error: authErrorText(error) }
  } finally {
    signingOut = false
  }
  setRecovery(false)
  if (!safe) return { cleared: false }
  quietly(() => useStore.getState().resetAll())
  clearMeta()
  await deleteBackupsOf(userId)
  useAuth.setState({ lastAccount: null })
  return { cleared: true }
}

let initialized = false
let lastFocusCheck = 0

function rememberAccount() {
  const meta = readMeta()
  useAuth.setState({ lastAccount: meta.userId ? { userId: meta.userId, email: meta.email } : null })
}

export function initAuth() {
  if (initialized) return
  initialized = true

  supabase.auth.getSession().then(({ data }) => {
    useAuth.setState({ session: data.session, ready: true })
    rememberAccount()
    if (data.session) {
      if (authLink?.type === 'recovery' && !authLink.other) setRecovery(true)
      else if (recoveryFor() && recoveryFor() !== data.session.user.id) setRecovery(false) // galt einem anderen Konto
      if (authLink?.type === 'signup' && !authLink.other) useToasts.getState().push('E-Mail bestätigt – du bist angemeldet')
      void reconcile()
    } else {
      setRecovery(false)
    }
  })

  supabase.auth.onAuthStateChange((event, session) => {
    const before = useAuth.getState().session
    useAuth.setState({ session, ready: true })
    if (session && recoveryFor() === session.user.id) useAuth.setState({ recovery: true })
    if (event === 'PASSWORD_RECOVERY') setRecovery(true, session?.user.id)
    // Neu angemeldet – oder ein anderes Konto als eben noch
    if (session && before?.user.id !== session.user.id) {
      // setTimeout: Supabase-Aufrufe nicht direkt im Auth-Callback ausführen
      setTimeout(() => void reconcile(), 0)
    }
    if (event === 'SIGNED_OUT') {
      readyFor = null
      if (pushTimer) clearTimeout(pushTimer)
      setRecovery(false)
      rememberAccount()
      useAuth.setState({
        syncStatus: 'idle',
        syncError: undefined,
        lastSyncedAt: undefined,
        remoteUpdatedAt: undefined,
        isAdmin: false,
        choice: null,
        choiceOpen: false,
      })
      // Kurz warten: Wurde in einem anderen Tab bewusst abgemeldet, räumt der auf
      if (before && !signingOut)
        setTimeout(() => {
          rememberAccount()
          if (!useAuth.getState().session && readMeta().userId)
            useToasts.getState().push('Du wurdest abgemeldet – deine Daten sind noch da. Bitte melde dich wieder an.')
        }, 1500)
    }
  })

  // Änderungen am lokalen Zustand → verzögert in die Cloud
  useStore.subscribe((state, prev) => {
    if (
      state.works !== prev.works ||
      state.entries !== prev.entries ||
      state.collections !== prev.collections ||
      state.news !== prev.news ||
      state.newsSubs !== prev.newsSubs ||
      state.friends !== prev.friends ||
      state.feedSources !== prev.feedSources ||
      state.profile !== prev.profile ||
      state.spoilerProfile !== prev.spoilerProfile ||
      state.feedConfig !== prev.feedConfig ||
      state.universes !== prev.universes ||
      state.libraryPrefs !== prev.libraryPrefs ||
      state.savedFilters !== prev.savedFilters
    ) {
      schedulePush()
    }
  })

  // Zweiter Tab: dessen Änderungen übernehmen, sonst überschriebe der ältere
  // Tab beim nächsten Speichern alles
  window.addEventListener('storage', (e) => {
    if (e.key === 'medienradar-v1' && e.newValue) void quietly(() => useStore.persist.rehydrate())
    if (e.key === SYNC_KEY && !useAuth.getState().session) rememberAccount()
    // In einem anderen Tab gespeichert, abgebrochen oder begonnen
    if (e.key === RECOVERY_KEY) {
      useAuth.setState({ recovery: !!e.newValue })
      if (!e.newValue) void reconcile()
    }
  })

  const again = () => {
    const session = useAuth.getState().session
    if (!session) return
    if (readyFor !== session.user.id) {
      if (!useAuth.getState().choice) void reconcile()
    } else if (readMeta().dirty) void pushState()
  }
  window.addEventListener('online', again)

  // Zurück im Tab (z. B. nach Nutzung auf einem anderen Gerät): neueren
  // Stand aus dem Konto holen, sofern hier nichts Ungesichertes liegt.
  document.addEventListener('visibilitychange', () => {
    const session = useAuth.getState().session
    if (document.visibilityState !== 'visible' || !session) return
    if (Date.now() - lastFocusCheck < 60_000) return
    lastFocusCheck = Date.now()
    if (readyFor !== session.user.id || readMeta().dirty) return again()
    void (async () => {
      const { remote } = await fetchRemote(session)
      const meta = readMeta()
      if (meta.dirty || meta.userId !== session.user.id) return
      if (!remote || !isNewer(remote.updated_at, meta.syncedAt)) return
      await keepIfSmaller(remote, session.user.id)
      if (readMeta().dirty) return
      if (applyRemote(remote)) {
        useToasts.getState().push('Neuerer Stand aus deinem Konto geladen')
      }
    })()
  })
}

async function loadAdminFlag() {
  const { data, error } = await supabase.rpc('is_app_admin')
  useAuth.setState({ isAdmin: !error && data === true })
}

function suggestDisplayName() {
  const st = useStore.getState()
  if (st.profile.displayName.trim()) return
  const email = useAuth.getState().session?.user.email ?? ''
  const base = email.split('@')[0]?.replace(/[._\-+]+/g, ' ').trim() ?? ''
  if (!base) return
  const name = base
    .split(' ')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ')
    .slice(0, 24)
  st.setProfile({ displayName: name })
}

// Lokalen Stand und Konto-Stand zusammenbringen – beim Anmelden und bei
// jedem Start mit bestehender Anmeldung.
let running: { userId: string; done: Promise<void> } | null = null
let pendingRemote: Remote | null = null

const worksIn = (entries: unknown) =>
  Object.values((entries ?? {}) as Record<string, { parentWorkId?: string }>).filter((e) => !e.parentWorkId).length

// Enthält der Konto-Stand weniger Werke als dieser Browser, vorsichtshalber sichern
async function keepIfSmaller(remote: Remote, uid: string): Promise<void> {
  if (worksIn((remote.data as { entries?: unknown } | null)?.entries) < worksIn(useStore.getState().entries))
    await saveBackup(exportAllJSON(), uid, 'im Konto lagen weniger Werke als in diesem Browser')
}

export function reconcile(): Promise<void> {
  const session = useAuth.getState().session
  if (!session || readyFor === session.user.id) return Promise.resolve()
  // Erst das neue Passwort (gilt auch für andere offene Tabs)
  if (useAuth.getState().recovery || recoveryFor() === session.user.id) return Promise.resolve()
  // Je Anmeldung nur einmal gleichzeitig (Auth-Ereignisse können doppelt kommen)
  if (running?.userId === session.user.id) return running.done
  const done = doReconcile(session).finally(() => {
    if (running?.done === done) running = null
  })
  running = { userId: session.user.id, done }
  return done
}

async function doReconcile(session: Session): Promise<void> {
  const uid = session.user.id
  // Inzwischen abgemeldet oder Konto gewechselt → Ergebnis verwerfen
  const stale = () => useAuth.getState().session?.user.id !== uid
  const ready = () => {
    readyFor = uid
    pendingRemote = null
    useAuth.setState({ choice: null, choiceOpen: false, lastAccount: { userId: uid, email: session.user.email } })
    void listBackups(uid).then((list) => {
      if (list.some((b) => b.userId === uid && b.unsaved))
        useToasts.getState().push('Es gibt eine Sicherung mit Änderungen, die noch nicht in deinem Konto waren – siehe Einstellungen → Konto')
    })
  }
  useAuth.setState({ syncStatus: 'syncing', syncError: undefined })
  void loadAdminFlag()
  const { ok, remote } = await fetchRemote(session)
  if (stale() || !ok) return // Abruf gescheitert → nichts riskieren, später erneut

  // 0) Hier liegen Daten eines ANDEREN Kontos: beiseitelegen, nie hochladen
  const before = readMeta()
  if (before.userId && before.userId !== uid) {
    // Was schon im anderen Konto liegt, muss nicht zusätzlich hier bleiben
    if (!localIsEmpty() && (before.dirty || !before.syncedAt)) {
      const saved = await saveBackup(exportAllJSON(), before.userId, 'ein anderes Konto hat sich in diesem Browser angemeldet', true)
      if (stale()) return
      if (!saved) {
        failSync('In diesem Browser liegen ungesicherte Daten eines anderen Kontos. Bitte melde dich zuerst mit diesem Konto an oder exportiere sie unter Import & Export.')
        return
      }
    }
    quietly(() => useStore.getState().resetAll())
    clearMeta()
  }
  const meta = readMeta()
  const sameUser = meta.userId === uid

  // 1) Konto ist noch leer → lokalen Stand (z. B. aus der Gastnutzung) sichern
  if (!remote) {
    suggestDisplayName()
    const r = await upload(session, 'insert')
    if (stale()) return
    if (r === 'ok') ready()
    else if (r === 'konflikt') await doReconcile(session)
    return
  }

  // 2) Hier liegt nichts Eigenes → Konto-Stand einfach laden
  if (localIsEmpty() && !(sameUser && meta.dirty)) {
    if (applyRemote(remote)) ready()
    quietly(suggestDisplayName)
    return
  }

  // 3) Dieser Browser kennt den Konto-Stand bereits
  if (sameUser && !isNewer(remote.updated_at, meta.syncedAt)) {
    writeMeta({ email: session.user.email })
    ready()
    if (meta.dirty) await pushState()
    else useAuth.setState({ syncStatus: 'synced', lastSyncedAt: remote.updated_at })
    return
  }

  // 4) Im Konto liegt ein neuerer Stand und hier wurde nichts geändert → laden
  if (sameUser && !meta.dirty) {
    await keepIfSmaller(remote, uid)
    if (stale()) return
    if (applyRemote(remote)) {
      ready()
      useToasts.getState().push('Neuerer Stand aus deinem Konto geladen')
    }
    return
  }

  // 5) Inhaltlich identisch (z. B. erster Start nach einem Update) → nichts zu tun
  if (sameContent(remote.data)) {
    writeMeta({ syncedAt: remote.updated_at, dirty: false, userId: uid, email: session.user.email })
    ready()
    useAuth.setState({ syncStatus: 'synced', lastSyncedAt: remote.updated_at })
    return
  }

  // 6) Beides hat sich geändert (oder die lokalen Daten stammen aus der
  //    Gastnutzung) → die Person entscheiden lassen; bis dahin nichts hochladen
  pendingRemote = remote
  useAuth.setState({
    syncStatus: 'idle',
    choice: {
      remoteAt: remote.updated_at,
      remoteWorks: worksIn((remote.data as { entries?: unknown } | null)?.entries),
      localWorks: worksIn(useStore.getState().entries),
    },
    choiceOpen: true,
  })
}

// Antwort auf die Frage oben. In beiden Fällen bleibt der andere Stand als
// Sicherung in diesem Browser liegen.
export async function answerChoice(pick: 'konto' | 'browser'): Promise<boolean> {
  const session = useAuth.getState().session
  const remote = pendingRemote
  if (!session || !remote) return false
  const uid = session.user.id
  const backup =
    pick === 'konto'
      ? await saveBackup(exportAllJSON(), uid, 'Stand dieses Browsers (Konto-Stand wurde geladen)')
      : await saveBackup(JSON.stringify(remote.data), uid, 'Konto-Stand (durch diesen Browser ersetzt)')
  if (!backup && !window.confirm('Eine Sicherung des anderen Stands war nicht möglich. Trotzdem fortfahren? Er geht dann verloren.')) return false
  let ok: boolean
  if (pick === 'konto') {
    ok = applyRemote(remote)
  } else {
    // Nur ersetzen, was eben gezeigt wurde – nicht einen noch neueren Stand
    writeMeta({ syncedAt: remote.updated_at, userId: uid, email: session.user.email })
    const r = await upload(session, 'update')
    if (r === 'konflikt') {
      pendingRemote = null
      useAuth.setState({ choice: null, choiceOpen: false })
      await reconcile()
      return false
    }
    ok = r === 'ok'
  }
  if (!ok) return false
  readyFor = uid
  pendingRemote = null
  useAuth.setState({ choice: null, choiceOpen: false, lastAccount: { userId: uid, email: session.user.email } })
  quietly(suggestDisplayName)
  return true
}
