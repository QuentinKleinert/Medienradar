// Profil eines Freundes: seine Bibliothek mit Bewertungen (filter- und
// sortierbar), Sammlungen und geteilte Gedanken. Werke, die auch in der
// eigenen Bibliothek stehen, sind markiert.
//   /freunde/:id            – über einen Profil-Link gespeicherter Freund
//   /freunde/konto/:userId  – bestätigte Freundschaft über Konten

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ProfileView, { ownKey } from '../components/ProfileView'
import { Empty, Icon } from '../components/ui'
import { useAuth } from '../lib/auth'
import { fetchFriendProfile, friendName, removeFriendship, useFriendNet } from '../lib/friends'
import {
  fetchProfile,
  snapshotToCollection,
  type ProfileSnapshot,
  type SharedSnapshot,
} from '../lib/sharing'
import { useStore, useToasts } from '../lib/store'
import { formatDateTime } from '../lib/utils'

// Eigene Bibliothek als Vergleich (Typ + Titel bzw. Alternativtitel)
function useOwnKeys() {
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  return useMemo(() => {
    const set = new Set<string>()
    for (const e of Object.values(entries)) {
      const w = works[e.workId]
      if (!w) continue
      set.add(ownKey(w.type, w.title))
      for (const alt of w.altTitles ?? []) set.add(ownKey(w.type, alt))
    }
    return set
  }, [entries, works])
}

function useCopyCollection() {
  const addCollection = useStore((s) => s.addCollection)
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()
  return (c: SharedSnapshot) => {
    const copy = snapshotToCollection(c)
    addCollection(copy)
    push(`„${c.title}“ in deine Sammlungen kopiert`, true)
    navigate(`/sammlungen/${copy.id}`)
  }
}

export default function FriendProfile() {
  const { id } = useParams()
  const friend = useStore((s) => s.friends.find((f) => f.id === id))
  const updateFriend = useStore((s) => s.updateFriend)
  const ownKeys = useOwnKeys()
  const copyCollection = useCopyCollection()

  const [snap, setSnap] = useState<ProfileSnapshot | null | undefined>(undefined)
  const [updatedAt, setUpdatedAt] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)

  const token = friend?.token

  useEffect(() => {
    if (!token || !id) return
    let cancelled = false
    setSnap(undefined)
    setError(null)
    fetchProfile(token).then((r) => {
      if (cancelled) return
      if (r.error) setError(r.error)
      setSnap(r.snapshot ?? null)
      setUpdatedAt(r.updatedAt)
      if (r.snapshot) {
        updateFriend(id, {
          name: r.snapshot.displayName,
          works: r.snapshot.library.length,
          collections: r.snapshot.collections.length,
          accent: r.snapshot.accent,
        })
      }
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, id])

  if (!friend) {
    return (
      <Empty title="Freund nicht gefunden">
        <Link to="/freunde">Zurück zur Freundesliste</Link>
      </Empty>
    )
  }

  return (
    <>
      <div className="row between" style={{ marginBottom: 14 }}>
        <Link className="btn ghost sm" to="/freunde">← Alle Freunde</Link>
        {updatedAt && <span className="faint">Stand {formatDateTime(updatedAt)}</span>}
      </div>

      {snap === undefined && <p className="muted">Lädt das Profil von {friend.name} …</p>}

      {snap === null && (
        <Empty title={`Das Profil von ${friend.name} ist nicht erreichbar`}>
          {error
            ? `Abruf fehlgeschlagen: ${error}`
            : 'Der Link wurde widerrufen oder das Profil ist wieder privat. Bitte deinen Freund um seinen neuen Link.'}
        </Empty>
      )}

      {snap && (
        <>
          <ProfileView snap={snap} onCopyCollection={copyCollection} ownKeys={ownKeys} />
          <p className="faint" style={{ marginTop: 26 }}>
            <Icon name="info" size={12} /> Zu sehen ist nur, was {snap.displayName} für sein
            Profil freigegeben hat.
          </p>
        </>
      )}
    </>
  )
}

export function AccountFriendProfile() {
  const { userId } = useParams()
  const session = useAuth((s) => s.session)
  const loaded = useFriendNet((s) => s.loaded)
  const friendship = useFriendNet((s) =>
    s.friendships.find((f) => f.userId === userId && f.status === 'accepted'),
  )
  const ownKeys = useOwnKeys()
  const copyCollection = useCopyCollection()
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()

  const [snap, setSnap] = useState<ProfileSnapshot | null | undefined>(undefined)
  const [updatedAt, setUpdatedAt] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!userId || !session) return
    let cancelled = false
    setSnap(undefined)
    setError(null)
    fetchFriendProfile(userId).then((r) => {
      if (cancelled) return
      if (r.error) setError(r.error)
      setSnap(r.snapshot ?? null)
      setUpdatedAt(r.updatedAt)
    })
    return () => {
      cancelled = true
    }
  }, [userId, session?.user.id])

  if (!session) {
    return (
      <Empty title="Bitte anmelden">
        Profile von Freunden siehst du, wenn du angemeldet bist.{' '}
        <Link to="/einstellungen?tab=konto">Zur Anmeldung</Link>
      </Empty>
    )
  }

  const name = friendship ? friendName(friendship) : (snap?.displayName ?? 'Dein Freund')

  async function end() {
    if (!friendship) return
    if (!window.confirm(`Freundschaft mit ${name} beenden? Ihr seht danach eure Profile nicht mehr.`)) return
    const ok = await removeFriendship(friendship.id)
    push(ok ? `Freundschaft mit ${name} beendet` : 'Das hat nicht geklappt – bitte noch einmal versuchen')
    if (ok) navigate('/freunde')
  }

  return (
    <>
      <div className="row between" style={{ marginBottom: 14 }}>
        <Link className="btn ghost sm" to="/freunde">← Alle Freunde</Link>
        <div className="row" style={{ gap: 10 }}>
          {updatedAt && <span className="faint">Stand {formatDateTime(updatedAt)}</span>}
          {friendship && (
            <button className="btn ghost sm" onClick={end}>
              Freundschaft beenden
            </button>
          )}
        </div>
      </div>

      {snap === undefined && <p className="muted">Lädt das Profil von {name} …</p>}

      {snap === null && (
        <Empty
          title={
            error
              ? 'Profil konnte nicht geladen werden'
              : loaded && !friendship
                ? 'Ihr seid (noch) nicht befreundet'
                : `${name} hat noch nichts für Freunde freigegeben`
          }
        >
          {error
            ? `Abruf fehlgeschlagen: ${error}`
            : loaded && !friendship
              ? 'Profile sind erst sichtbar, wenn eine Freundschaftsanfrage angenommen wurde.'
              : 'Das Profil erscheint, sobald dein Freund die App einmal geöffnet hat und die Sichtbarkeit für Freunde eingeschaltet ist.'}
        </Empty>
      )}

      {snap && (
        <>
          <ProfileView snap={snap} onCopyCollection={copyCollection} ownKeys={ownKeys} />
          <p className="faint" style={{ marginTop: 26 }}>
            <Icon name="info" size={12} /> Zu sehen ist, was {snap.displayName} für Freunde
            freigegeben hat.
          </p>
        </>
      )}
    </>
  )
}
