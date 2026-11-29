// Freunde: Nutzername festlegen, Freunde per Nutzername anfragen, Anfragen
// beantworten und Profile von Freunden ansehen. Daneben bleibt der alte Weg
// über einen Profil-Link erhalten (auch ohne Konto nutzbar).

import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Empty, Icon } from '../components/ui'
import FriendActivity from '../components/FriendActivity'
import { useAuth } from '../lib/auth'
import {
  HANDLE_PATTERN,
  friendName,
  normalizeHandle,
  refreshFriendNet,
  removeFriendship,
  respondFriendRequest,
  saveHandle,
  sendFriendRequest,
  sendResultText,
  suggestHandle,
  useFriendNet,
  type Friendship,
} from '../lib/friends'
import {
  fetchProfile,
  isStrongToken,
  parseProfileToken,
  profileUrl,
} from '../lib/sharing'
import { useStore, useToasts } from '../lib/store'
import { copyText, formatDate, nowISO, safePrompt, uid } from '../lib/utils'

function Avatar({ name, accent, size = 46 }: { name: string; accent?: string | null; size?: number }) {
  return (
    <div
      className="cover"
      style={{
        width: size,
        height: size,
        flex: `0 0 ${size}px`,
        borderRadius: '50%',
        background: `linear-gradient(135deg, ${accent || '#34d2c8'}, #28667f)`,
        fontSize: Math.round(size * 0.41),
      }}
      aria-hidden
    >
      {name.replace(/^@/, '')[0]?.toUpperCase() ?? '?'}
    </div>
  )
}

// ─── Eigener Nutzername ──────────────────────────────────────────────────

function HandleCard() {
  const handle = useFriendNet((s) => s.handle)
  const loaded = useFriendNet((s) => s.loaded)
  const displayName = useStore((s) => s.profile.displayName)
  const push = useToasts((s) => s.push)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (loaded && !handle) setValue(suggestHandle(displayName))
  }, [loaded, handle, displayName])

  async function save() {
    setError(null)
    const h = normalizeHandle(value)
    if (!HANDLE_PATTERN.test(h)) {
      setError('3–20 Zeichen: Kleinbuchstaben, Ziffern oder Unterstrich (z. B. quentin_k).')
      return
    }
    setBusy(true)
    const r = await saveHandle(h)
    setBusy(false)
    if (r.result === 'ok') {
      setEditing(false)
      push(`Dein Nutzername ist jetzt @${h}`)
    } else if (r.result === 'vergeben') setError(`@${h} ist schon vergeben – probier eine Variante.`)
    else if (r.result === 'ungueltig') setError('3–20 Zeichen: Kleinbuchstaben, Ziffern oder Unterstrich.')
    else setError(`Speichern fehlgeschlagen${r.error ? `: ${r.error}` : ''}`)
  }

  if (!loaded) {
    return (
      <div className="card">
        <h3 style={{ marginBottom: 6 }}>Dein Nutzername</h3>
        <p className="muted">Lädt …</p>
      </div>
    )
  }

  const showForm = !handle || editing

  return (
    <div className="card">
      <h3 style={{ marginBottom: 6 }}>Dein Nutzername</h3>
      {showForm ? (
        <>
          <p className="faint" style={{ marginBottom: 12 }}>
            {handle
              ? 'Neuer Nutzername – bestehende Freundschaften bleiben erhalten.'
              : 'Unter diesem Namen können dich Freunde hinzufügen. Er lässt sich nicht durchsuchen – man muss ihn genau kennen.'}
          </p>
          <form
            className="row"
            style={{ flexWrap: 'nowrap' }}
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <div className="handle-input">
              <span>@</span>
              <input
                className="input"
                placeholder="dein_name"
                value={value}
                maxLength={21}
                onChange={(e) => setValue(e.target.value.toLowerCase().replace(/\s/g, '_'))}
                aria-label="Nutzername"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <button className="btn primary" type="submit" disabled={busy || !value.trim()}>
              {busy ? 'Speichert …' : 'Festlegen'}
            </button>
            {editing && (
              <button className="btn ghost" type="button" onClick={() => setEditing(false)}>
                Abbrechen
              </button>
            )}
          </form>
          {error && <p style={{ color: 'var(--red)', fontSize: 13, marginTop: 8 }}>{error}</p>}
        </>
      ) : (
        <>
          <div className="handle-display">@{handle}</div>
          <p className="faint" style={{ margin: '6px 0 12px' }}>
            Sag Freunden diesen Namen – sie geben ihn bei „Freund hinzufügen“ ein.
          </p>
          <div className="row" style={{ gap: 6 }}>
            <button
              className="btn sm primary"
              onClick={async () => {
                if (await copyText(`@${handle}`)) push('Nutzername kopiert')
              }}
            >
              <Icon name="link" size={13} /> Kopieren
            </button>
            <button
              className="btn sm"
              onClick={() => {
                setValue(handle!)
                setEditing(true)
              }}
            >
              Ändern
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// ─── Freund hinzufügen (Nutzername oder Profil-Link) ─────────────────────

function AddFriendCard({ myToken }: { myToken: string | null }) {
  const session = useAuth((s) => s.session)
  const handle = useFriendNet((s) => s.handle)
  const friends = useStore((s) => s.friends)
  const addFriend = useStore((s) => s.addFriend)
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)

  async function addByLink(token: string) {
    if (token === myToken) {
      setMsg({ text: 'Das ist dein eigenes Profil.', ok: false })
      return
    }
    const existing = friends.find((f) => f.token === token)
    if (existing) {
      navigate(`/freunde/${existing.id}`)
      return
    }
    setBusy(true)
    const r = await fetchProfile(token)
    setBusy(false)
    if (r.error) {
      setMsg({ text: `Profil konnte nicht abgerufen werden: ${r.error}`, ok: false })
      return
    }
    if (!r.snapshot) {
      setMsg({ text: 'Unter diesem Link gibt es kein Profil (mehr). Vielleicht wurde er widerrufen.', ok: false })
      return
    }
    const id = uid('fr_')
    addFriend({
      id,
      name: r.snapshot.displayName,
      token,
      addedAt: nowISO(),
      works: r.snapshot.library.length,
      collections: r.snapshot.collections.length,
      accent: r.snapshot.accent,
    })
    setInput('')
    push(`${r.snapshot.displayName} hinzugefügt`)
    navigate(`/freunde/${id}`)
  }

  async function submit() {
    setMsg(null)
    const token = parseProfileToken(input)
    if (token) return addByLink(token)
    if (!session) {
      setMsg({ text: 'Freunde per Nutzername hinzufügen geht mit Konto. Ohne Konto: Profil-Link einfügen.', ok: false })
      return
    }
    setBusy(true)
    const r = await sendFriendRequest(input)
    setBusy(false)
    const ok = r.result === 'gesendet' || r.result === 'angenommen'
    setMsg({ text: sendResultText(r.result, r.handle, r.error), ok })
    if (ok) setInput('')
  }

  const needsHandle = !!session && !handle

  return (
    <div className="card">
      <h3 style={{ marginBottom: 6 }}>Freund hinzufügen</h3>
      <p className="faint" style={{ marginBottom: 12 }}>
        {session
          ? 'Gib den Nutzernamen deines Freundes ein. Er bekommt eine Anfrage; sobald er annimmt, seht ihr gegenseitig eure Profile.'
          : 'Füge den Profil-Link ein, den dir dein Freund geschickt hat. Mit Konto geht es auch per Nutzername.'}
      </p>
      <form
        className="row"
        style={{ flexWrap: 'nowrap' }}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <input
          className="input"
          placeholder={session ? '@nutzername oder Profil-Link' : 'Profil-Link einfügen …'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-label="Nutzername oder Profil-Link des Freundes"
          autoComplete="off"
          spellCheck={false}
        />
        <button className="btn primary" type="submit" disabled={!input.trim() || busy}>
          <Icon name="plus" size={14} /> {busy ? 'Moment …' : 'Hinzufügen'}
        </button>
      </form>
      {needsHandle && !msg && (
        <p className="faint" style={{ marginTop: 8 }}>
          Tipp: Lege zuerst links deinen eigenen Nutzernamen fest – sonst kann niemand
          deine Anfrage zuordnen.
        </p>
      )}
      {msg && (
        <p style={{ color: msg.ok ? 'var(--green)' : 'var(--red)', fontSize: 13, marginTop: 8 }}>{msg.text}</p>
      )}
    </div>
  )
}

// ─── Offene Anfragen ─────────────────────────────────────────────────────

function Requests({ list }: { list: Friendship[] }) {
  const push = useToasts((s) => s.push)
  const [busy, setBusy] = useState<string | null>(null)
  const incoming = list.filter((f) => f.status === 'pending' && f.direction === 'eingehend')
  const outgoing = list.filter((f) => f.status === 'pending' && f.direction === 'ausgehend')
  if (!incoming.length && !outgoing.length) return null

  async function act(f: Friendship, what: 'annehmen' | 'ablehnen' | 'zurueckziehen') {
    setBusy(f.id)
    const ok =
      what === 'zurueckziehen' ? await removeFriendship(f.id) : await respondFriendRequest(f.id, what === 'annehmen')
    setBusy(null)
    const name = friendName(f)
    if (!ok) push('Das hat nicht geklappt – bitte noch einmal versuchen')
    else if (what === 'annehmen') push(`Du bist jetzt mit ${name} befreundet`)
    else if (what === 'ablehnen') push(`Anfrage von ${name} abgelehnt`)
    else push(`Anfrage an ${name} zurückgezogen`)
  }

  return (
    <section style={{ marginBottom: 24 }}>
      <h2 style={{ marginBottom: 12 }}>Anfragen</h2>
      <div className="grid tiles-auto">
        {incoming.map((f) => (
          <div key={f.id} className="card flat request-card incoming">
            <div className="row" style={{ gap: 12, flexWrap: 'nowrap' }}>
              <Avatar name={friendName(f)} accent={f.accent} size={42} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <strong>{friendName(f)}</strong>
                <div className="faint">
                  {f.handle ? `@${f.handle} · ` : ''}möchte mit dir befreundet sein
                </div>
              </div>
            </div>
            <div className="row" style={{ marginTop: 12, gap: 6 }}>
              <button className="btn sm primary" disabled={busy === f.id} onClick={() => act(f, 'annehmen')}>
                <Icon name="check" size={13} /> Annehmen
              </button>
              <button className="btn sm ghost" disabled={busy === f.id} onClick={() => act(f, 'ablehnen')}>
                Ablehnen
              </button>
            </div>
          </div>
        ))}
        {outgoing.map((f) => (
          <div key={f.id} className="card flat request-card">
            <div className="row" style={{ gap: 12, flexWrap: 'nowrap' }}>
              <Avatar name={friendName(f)} accent={f.accent} size={42} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <strong>{friendName(f)}</strong>
                <div className="faint">
                  {f.handle ? `@${f.handle} · ` : ''}wartet auf Antwort seit {formatDate(f.createdAt.slice(0, 10))}
                </div>
              </div>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button className="btn sm ghost" disabled={busy === f.id} onClick={() => act(f, 'zurueckziehen')}>
                Zurückziehen
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

// ─── Seite ───────────────────────────────────────────────────────────────

export default function Friends() {
  const linkFriends = useStore((s) => s.friends)
  const updateFriend = useStore((s) => s.updateFriend)
  const removeFriend = useStore((s) => s.removeFriend)
  const profile = useStore((s) => s.profile)
  const session = useAuth((s) => s.session)
  const friendships = useFriendNet((s) => s.friendships)
  const netError = useFriendNet((s) => s.error)
  const push = useToasts((s) => s.push)

  const [gone, setGone] = useState<Record<string, boolean>>({})
  const [ending, setEnding] = useState<string | null>(null)

  const myToken = profile.publicProfile && isStrongToken(profile.profileToken) ? profile.profileToken : null
  const accepted = friendships.filter((f) => f.status === 'accepted')
  const total = accepted.length + linkFriends.length

  // Beim Öffnen: Anfragen neu laden, Link-Profile auf Erreichbarkeit prüfen
  useEffect(() => {
    if (session) void refreshFriendNet()
    let cancelled = false
    void (async () => {
      for (const f of useStore.getState().friends) {
        const r = await fetchProfile(f.token)
        if (cancelled) return
        if (r.error) continue // Netzproblem → nichts ändern
        if (!r.snapshot) {
          setGone((g) => ({ ...g, [f.id]: true }))
          continue
        }
        updateFriend(f.id, {
          name: r.snapshot.displayName,
          works: r.snapshot.library.length,
          collections: r.snapshot.collections.length,
          accent: r.snapshot.accent,
        })
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id])

  async function endFriendship(f: Friendship) {
    if (!window.confirm(`Freundschaft mit ${friendName(f)} beenden? Ihr seht danach eure Profile nicht mehr.`)) return
    setEnding(f.id)
    const ok = await removeFriendship(f.id)
    setEnding(null)
    push(ok ? `Freundschaft mit ${friendName(f)} beendet` : 'Das hat nicht geklappt – bitte noch einmal versuchen')
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Freunde</h1>
          <p className="sub">
            Schau dir an, was deine Freunde geschaut, gelesen und gespielt haben, wie sie
            es bewertet haben – und ihre Tierlisten und Rankings.
          </p>
        </div>
      </div>

      <div className="grid cols-2" style={{ alignItems: 'start', marginBottom: 22 }}>
        {session ? (
          <HandleCard />
        ) : (
          <div className="card">
            <h3 style={{ marginBottom: 6 }}>Mit Konto geht mehr</h3>
            <p className="faint" style={{ marginBottom: 12 }}>
              Mit einem kostenlosen Konto bekommst du einen Nutzernamen, kannst Freunde
              anfragen und dein Profil nur für Freunde freigeben.
            </p>
            <Link className="btn primary" to="/einstellungen?tab=konto">Anmelden oder registrieren</Link>
          </div>
        )}
        <AddFriendCard myToken={myToken} />
      </div>

      {netError && session && (
        <p style={{ color: 'var(--red)', fontSize: 13, marginBottom: 14 }}>
          Freundesliste konnte nicht geladen werden: {netError}
        </p>
      )}

      {session && <Requests list={friendships} />}

      {session && <FriendActivity />}

      <h2 style={{ marginBottom: 12 }}>Deine Freunde ({total})</h2>
      {total === 0 ? (
        <Empty title="Noch keine Freunde">
          {session
            ? 'Gib oben den Nutzernamen eines Freundes ein – oder schick ihm deinen.'
            : 'Füge oben den Profil-Link eines Freundes ein.'}
        </Empty>
      ) : (
        <div className="grid tiles-auto">
          {accepted.map((f) => (
            <div key={f.id} className="card flat">
              <div className="row" style={{ gap: 12, flexWrap: 'nowrap' }}>
                <Avatar name={friendName(f)} accent={f.accent} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong>{friendName(f)}</strong>
                  <div className="faint">{f.handle ? `@${f.handle}` : 'Freund'}</div>
                </div>
              </div>
              <div className="row" style={{ marginTop: 12 }}>
                <Link className="btn sm primary" to={`/freunde/konto/${f.userId}`}>
                  <Icon name="eye" size={13} /> Profil ansehen
                </Link>
                <button className="btn ghost sm" disabled={ending === f.id} onClick={() => endFriendship(f)}>
                  Beenden
                </button>
              </div>
            </div>
          ))}
          {linkFriends.map((f) => (
            <div key={f.id} className="card flat">
              <div className="row" style={{ gap: 12, flexWrap: 'nowrap' }}>
                <Avatar name={f.name} accent={f.accent} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong>{f.name}</strong>
                  <div className="faint">
                    {gone[f.id]
                      ? 'Profil nicht mehr erreichbar'
                      : `${f.works ?? 0} Werke · ${f.collections ?? 0} Sammlungen`}
                  </div>
                </div>
                <span className="badge outline" title="Über einen Profil-Link gespeichert">Link</span>
              </div>
              <div className="row" style={{ marginTop: 12 }}>
                <Link className="btn sm primary" to={`/freunde/${f.id}`}>
                  <Icon name="eye" size={13} /> Profil ansehen
                </Link>
                <button
                  className="btn ghost sm"
                  onClick={() => {
                    removeFriend(f.id)
                    push(`${f.name} aus deiner Liste entfernt`)
                  }}
                >
                  Entfernen
                </button>
              </div>
              <div className="faint" style={{ marginTop: 8 }}>Gespeichert am {formatDate(f.addedAt.slice(0, 10))}</div>
            </div>
          ))}
        </div>
      )}

      <div className="grid cols-2" style={{ marginTop: 22, alignItems: 'start' }}>
        <div className="card flat">
          <div className="row" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <Icon name="info" size={15} />
            <div className="faint" style={{ flex: 1 }}>
              <p>
                <strong>Was sehen Freunde?</strong> Sobald eine Anfrage angenommen ist, sehen
                beide das Profil des anderen: Bibliothek mit Bewertungen und alle
                Sammlungen auf „Nur Freunde“ oder „Öffentlich“. Was genau, legst du unter{' '}
                <Link to="/profil">Mein Profil</Link> fest – dort kannst du die Sichtbarkeit
                für Freunde auch ganz ausschalten.
              </p>
              <p style={{ marginTop: 6 }}>
                Beendest du eine Freundschaft, ist der Zugriff sofort für beide weg.
                Private Notizen sieht nie jemand.
              </p>
            </div>
          </div>
        </div>

        <div className="card flat">
          <strong style={{ fontSize: 14 }}>Alternativ: per Profil-Link</strong>
          <p className="faint" style={{ margin: '4px 0 10px' }}>
            Für Leute ohne Konto: Ein Profil-Link zeigt dein Profil allen, die ihn haben –
            ohne Anfrage. Sammlungen auf „Nur Freunde“ sind darin nicht enthalten.
          </p>
          {myToken && session ? (
            <div className="row" style={{ gap: 6 }}>
              <button
                className="btn sm"
                onClick={async () => {
                  const url = profileUrl(myToken)
                  if (await copyText(url)) push('Dein Profil-Link ist kopiert')
                  else if (safePrompt('Link zum Kopieren:', url) === null)
                    push('Kopieren nicht möglich – Link unter „Mein Profil“ öffnen')
                }}
              >
                <Icon name="link" size={13} /> Meinen Profil-Link kopieren
              </button>
              <Link className="btn sm ghost" to="/profil">Einstellungen →</Link>
            </div>
          ) : (
            <Link className="btn sm" to={session ? '/profil' : '/einstellungen?tab=konto'}>
              {session ? 'Profil-Link einrichten' : 'Anmelden'}
            </Link>
          )}
        </div>
      </div>
    </>
  )
}
