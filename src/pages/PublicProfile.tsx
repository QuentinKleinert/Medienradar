// Öffentliche Profilansicht (/p/:token). Funktioniert ohne Anmeldung;
// gezeigt wird nur der Schnappschuss, den der Besitzer freigegeben hat.

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ProfileView, { ownKey } from '../components/ProfileView'
import { Empty, Icon } from '../components/ui'
import {
  fetchProfile,
  snapshotToCollection,
  type ProfileSnapshot,
  type SharedSnapshot,
} from '../lib/sharing'
import { useStore, useToasts } from '../lib/store'
import { formatDateTime, nowISO, uid } from '../lib/utils'

export default function PublicProfile() {
  const { token } = useParams()
  const navigate = useNavigate()
  const addCollection = useStore((s) => s.addCollection)
  const friends = useStore((s) => s.friends)
  const addFriend = useStore((s) => s.addFriend)
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const ownKeys = useMemo(() => {
    const set = new Set<string>()
    for (const e of Object.values(entries)) {
      const w = works[e.workId]
      if (w) set.add(ownKey(w.type, w.title))
    }
    return set
  }, [entries, works])
  const push = useToasts((s) => s.push)
  const [snap, setSnap] = useState<ProfileSnapshot | null | undefined>(undefined)
  const [updatedAt, setUpdatedAt] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    setSnap(undefined)
    setError(null)
    fetchProfile(token).then((r) => {
      if (cancelled) return
      if (r.error) setError(r.error)
      setSnap(r.snapshot ?? null)
      setUpdatedAt(r.updatedAt)
    })
    return () => {
      cancelled = true
    }
  }, [token])

  if (snap === undefined) return <p className="muted">Lädt Profil …</p>

  if (!snap) {
    return (
      <Empty title="Dieses Profil ist nicht (mehr) erreichbar">
        {error
          ? `Abruf fehlgeschlagen: ${error}`
          : 'Der Link ist ungültig oder wurde vom Besitzer widerrufen.'}
      </Empty>
    )
  }

  function copyCollection(c: SharedSnapshot) {
    const copy = snapshotToCollection(c)
    addCollection(copy)
    push(`„${c.title}“ in deine Sammlungen kopiert`, true)
    navigate(`/sammlungen/${copy.id}`)
  }

  const saved = friends.find((f) => f.token === token)
  const isMine = useStore.getState().profile.profileToken === token

  return (
    <>
      {!isMine && (
      <div className="card flat" style={{ marginBottom: 16, padding: 12 }}>
        <div className="row between">
          <span className="muted">
            {saved
              ? `${snap.displayName} ist in deiner Freundesliste.`
              : `Speichere ${snap.displayName} als Freund, dann findest du das Profil jederzeit wieder.`}
          </span>
          {saved ? (
            <Link className="btn sm" to={`/freunde/${saved.id}`}>Zum Freundesprofil →</Link>
          ) : (
            <button
              className="btn sm primary"
              onClick={() => {
                if (!token) return
                const id = uid('fr_')
                addFriend({
                  id,
                  name: snap.displayName,
                  token,
                  addedAt: nowISO(),
                  works: snap.library.length,
                  collections: snap.collections.length,
                  accent: snap.accent,
                })
                push(`${snap.displayName} als Freund gespeichert`)
                navigate(`/freunde/${id}`)
              }}
            >
              <Icon name="plus" size={13} /> Als Freund speichern
            </button>
          )}
        </div>
      </div>
      )}

      <ProfileView
        snap={snap}
        onCopyCollection={isMine ? undefined : copyCollection}
        ownKeys={isMine ? undefined : ownKeys}
      />
      <p className="faint" style={{ marginTop: 26 }}>
        Geteilt über Medienradar{updatedAt && <> · Stand {formatDateTime(updatedAt)}</>}. Zu
        sehen ist nur, was {snap.displayName} freigegeben hat.
      </p>
    </>
  )
}
