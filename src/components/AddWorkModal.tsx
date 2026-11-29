// Manuelle Erfassung (Konzept S. 3: „Fehlende Werke zunächst privat
// manuell erfassen“). Die Suche über die angebundenen Quellen läuft auf
// der Suchseite.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore, useToasts } from '../lib/store'
import type { EntryStatus, MediaType, Work } from '../lib/types'
import { MEDIA_TYPE_LABEL } from '../lib/types'
import { uid } from '../lib/utils'
import { Icon, Modal } from './ui'

export default function AddWorkModal({
  onClose,
  initialTitle = '',
}: {
  onClose: () => void
  initialTitle?: string
}) {
  const addToLibrary = useStore((s) => s.addToLibrary)
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()

  const [mTitle, setMTitle] = useState(initialTitle)
  const [mType, setMType] = useState<MediaType>('spiel')
  const [mYear, setMYear] = useState('')
  const [mGenres, setMGenres] = useState('')
  const [mImage, setMImage] = useState('')
  const [mStatus, setMStatus] = useState<EntryStatus>('geplant')

  function addManual() {
    if (!mTitle.trim()) return
    const work: Work = {
      id: uid('w_'),
      type: mType,
      title: mTitle.trim(),
      year: mYear ? Number(mYear) : undefined,
      genres: mGenres
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean),
      image: /^https?:\/\//.test(mImage.trim()) ? mImage.trim() : undefined,
      external: { source: 'manuell', attribution: 'Manuell erfasst (privat)' },
      unitLabel:
        mType === 'buch'
          ? 'Seiten'
          : mType === 'manga' || mType === 'comic'
            ? 'Bände'
            : mType === 'lightnovel' || mType === 'webnovel'
              ? 'Kapitel'
              : mType === 'visualnovel'
                ? 'Routen'
                : undefined,
    }
    const id = addToLibrary(work, mStatus)
    push(`„${work.title}“ manuell erfasst – bleibt privat`, true)
    onClose()
    navigate(`/werk/${id}`)
  }

  return (
    <Modal title="Werk manuell erfassen" onClose={onClose}>
      <div className="stack">
        <p className="muted">
          Für alles, was keine Quelle kennt. Der Eintrag bleibt privat in deiner Bibliothek.
        </p>
        <div className="grid cols-2">
          <label className="field">
            Titel *
            <input className="input" value={mTitle} onChange={(e) => setMTitle(e.target.value)} autoFocus />
          </label>
          <label className="field">
            Medientyp
            <select className="select" value={mType} onChange={(e) => setMType(e.target.value as MediaType)}>
              {Object.entries(MEDIA_TYPE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Jahr (leer = unbekannt)
            <input className="input" type="number" value={mYear} onChange={(e) => setMYear(e.target.value)} />
          </label>
          <label className="field">
            Genres (kommagetrennt)
            <input className="input" placeholder="Fantasy, RPG" value={mGenres} onChange={(e) => setMGenres(e.target.value)} />
          </label>
          <label className="field">
            Bild-URL (optional)
            <input className="input" placeholder="https://…" value={mImage} onChange={(e) => setMImage(e.target.value)} />
          </label>
          <label className="field">
            Startstatus
            <select className="select" value={mStatus} onChange={(e) => setMStatus(e.target.value as EntryStatus)}>
              <option value="geplant">Geplant</option>
              <option value="aktiv">Aktiv</option>
              <option value="pausiert">Pausiert</option>
              <option value="abgeschlossen">Abgeschlossen</option>
              <option value="gelegentlich">Gelegentlich</option>
            </select>
          </label>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn primary" onClick={addManual} disabled={!mTitle.trim()}>
            <Icon name="plus" size={15} /> Privat erfassen
          </button>
        </div>
      </div>
    </Modal>
  )
}
