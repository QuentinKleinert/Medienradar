// Öffentliche, schreibgeschützte Ansicht einer geteilten Sammlung
// (/s/:token) sowie die Vorschau „So sehen es andere“ (/s/vorschau/:id).
// Funktioniert ohne Anmeldung; gezeigt wird nur der Schnappschuss.

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import SnapshotBody from '../components/SnapshotBody'
import { Empty, Icon } from '../components/ui'
import {
  buildSnapshot,
  fetchShared,
  snapshotToCollection,
  type SharedSnapshot,
} from '../lib/sharing'
import { useStore, useToasts } from '../lib/store'
import { COLLECTION_KIND_LABEL } from '../lib/types'
import { formatDateTime } from '../lib/utils'

export default function SharedCollection() {
  const { token, id } = useParams()
  const navigate = useNavigate()
  const addCollection = useStore((s) => s.addCollection)
  const push = useToasts((s) => s.push)
  const isPreview = !!id

  // Vorschau: Schnappschuss direkt aus der lokalen Sammlung bauen
  const local = useStore((s) => (id ? s.collections.find((c) => c.id === id) : undefined))
  const works = useStore((s) => s.works)
  const ownerName = useStore((s) => s.profile.displayName)
  const previewSnapshot = useMemo(
    () => (local ? buildSnapshot(local, works, ownerName || 'Jemand') : undefined),
    [local, works, ownerName],
  )

  const [remote, setRemote] = useState<SharedSnapshot | null | undefined>(undefined)
  const [updatedAt, setUpdatedAt] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (isPreview || !token) return
    let cancelled = false
    setRemote(undefined)
    setError(null)
    fetchShared(token).then((r) => {
      if (cancelled) return
      if (r.error) setError(r.error)
      setRemote(r.snapshot ?? null)
      setUpdatedAt(r.updatedAt)
    })
    return () => {
      cancelled = true
    }
  }, [token, isPreview])

  const snap = isPreview ? previewSnapshot : remote

  if (!isPreview && remote === undefined) {
    return <p className="muted">Lädt geteilte Sammlung …</p>
  }

  if (!snap) {
    return (
      <Empty title={isPreview ? 'Sammlung nicht gefunden' : 'Dieser Link funktioniert nicht (mehr)'}>
        {error
          ? `Abruf fehlgeschlagen: ${error}`
          : isPreview
            ? 'Die Sammlung existiert nicht mehr.'
            : 'Der Link ist ungültig oder wurde vom Besitzer widerrufen.'}
      </Empty>
    )
  }

  function copyToMine() {
    if (!snap) return
    const copy = snapshotToCollection(snap)
    addCollection(copy)
    push(`„${snap.title}“ in deine Sammlungen kopiert`, true)
    navigate(`/sammlungen/${copy.id}`)
  }

  return (
    <>
      {isPreview && (
        <div className="card flat" style={{ marginBottom: 16, borderColor: 'rgba(167,139,218,.45)' }}>
          <div className="row between">
            <span className="row" style={{ gap: 8 }}>
              <Icon name="eye" size={15} />
              <span className="muted">
                Vorschau: Genau das sehen andere über den Link – sonst nichts aus deiner Bibliothek.
              </span>
            </span>
            <Link className="btn sm" to={`/sammlungen/${id}`}>← Zurück zum Bearbeiten</Link>
          </div>
        </div>
      )}

      <div className="page-head">
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="badge violet">{COLLECTION_KIND_LABEL[snap.kind]}</span>
            <span className="faint">
              geteilt von <strong style={{ color: 'var(--text-dim)' }}>{snap.ownerName}</strong>
              {updatedAt && <> · Stand {formatDateTime(updatedAt)}</>}
            </span>
          </div>
          <h1 style={{ marginTop: 8 }}>{snap.title}</h1>
          {snap.description && <p className="sub" style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{snap.description}</p>}
        </div>
        {!isPreview && (
          <button className="btn primary" onClick={copyToMine}>
            <Icon name="plus" size={14} /> In meine Sammlungen kopieren
          </button>
        )}
      </div>

      <SnapshotBody snap={snap} />

      {!isPreview && (
        <p className="faint" style={{ marginTop: 22 }}>
          Geteilt über Medienradar. Der Besitzer kann den Link jederzeit widerrufen;
          eine Kopie in deinen Sammlungen bleibt davon unberührt.
        </p>
      )}
    </>
  )
}
