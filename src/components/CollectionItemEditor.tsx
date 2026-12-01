// Eintrag einer Sammlung ändern: Name, der Text darunter (z. B. „Batman Begins“
// → „gesamte Batman-Trilogie“) und eine Begründung. Die Angaben aus der Suche
// bleiben gemerkt und lassen sich zurückholen.

import { useMemo, useState } from 'react'
import { titleKeys } from '../lib/searchRank'
import { useStore, useToasts } from '../lib/store'
import type { Collection, CollectionItem, Work } from '../lib/types'
import { normTitle } from '../lib/utils'
import { AutoTextarea, Icon, Modal } from './ui'

const FILLER = new Set(['with', 'from', 'eine', 'einer', 'marvel', 'marvels'])
// „PERSONA5 the Animation“ → persona, the, animation
const wordsOf = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).map((w) => w.replace(/(\p{L})\d+$/u, '$1'))

// Passende Werke aus der eigenen Bibliothek: die Reihe, zu der das Werk gehört
// („The Dark Knight Filmreihe“), und was ähnlich heißt („Persona 5 Royal“)
function ownWorks(part: string, works: Record<string, Work>, entries: ReturnType<typeof useStore.getState>['entries']): Work[] {
  const name = normTitle(part)
  if (!name) return []
  const first = wordsOf(part).find((w) => w.length >= 4 && !FILLER.has(w))
  const hits = Object.values(entries)
    .map((e) => works[e.workId])
    .filter((w): w is Work => !!w)
  const same = hits.filter((w) => titleKeys(w).includes(name))
  const series = same.map((w) => works[entries[w.id]?.parentWorkId ?? '']).filter((w): w is Work => !!w)
  const similar = first
    ? hits
        .filter((w) => wordsOf(w.title).includes(first))
        .sort((a, b) => Number(!!entries[b.id]?.favorite) - Number(!!entries[a.id]?.favorite) || (entries[b.id]?.rating ?? 0) - (entries[a.id]?.rating ?? 0))
    : []
  const seen = new Set<string>()
  return [...series, ...similar].filter((w) => {
    const k = normTitle(w.title)
    if (k === name || seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export default function CollectionItemEditor({
  c,
  item,
  patch,
  onClose,
}: {
  c: Collection
  item: CollectionItem
  patch: (fn: (c: Collection) => Collection) => void
  onClose: () => void
}) {
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const push = useToasts((s) => s.push)
  const [label, setLabel] = useState(item.label)
  const [sub, setSub] = useState(item.sublabel ?? '')
  const [reason, setReason] = useState(item.reason ?? '')
  const [tierId, setTierId] = useState(item.tierId ?? '')

  const source = item.original ?? { label: item.label, sublabel: item.sublabel }
  const changed = label.trim() !== source.label || sub.trim() !== (source.sublabel ?? '')

  // „Batman Begins · Christian Bale“: nur das Werk austauschen, der Rest bleibt
  const [part, ...rest] = (source.sublabel ?? '').split(' · ')
  const suggestions = useMemo(
    () =>
      item.refType === 'figur' && part
        ? ownWorks(part, works, entries)
            .map((w) => [w.title, ...rest].join(' · '))
            .slice(0, 5)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [item.refType, source.sublabel, works, entries],
  )

  function save() {
    const name = label.trim() || source.label
    const under = sub.trim() || undefined
    const isOriginal = name === source.label && under === (source.sublabel || undefined)
    patch((x) => {
      const items = x.items.map((i) =>
        i.id === item.id
          ? { ...i, label: name, sublabel: under, reason: reason.trim() || undefined, original: isOriginal ? undefined : source }
          : i,
      )
      const moved = items.find((i) => i.id === item.id)
      if (x.kind === 'tierlist' && moved && (moved.tierId ?? '') !== tierId) {
        // Andere Stufe: ans Ende setzen
        moved.position = Math.max(-1, ...items.filter((i) => i.id !== item.id && (i.tierId ?? '') === tierId).map((i) => i.position)) + 1
        moved.tierId = tierId || null
      }
      return { ...x, items }
    })
    onClose()
  }

  return (
    <Modal title="Eintrag ändern" onClose={onClose}>
      <form
        className="stack"
        style={{ gap: 14 }}
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <label className="field">
          Name
          <input className="input" value={label} maxLength={160} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label className="field">
          Text darunter
          <input
            className="input"
            value={sub}
            maxLength={240}
            placeholder={item.refType === 'figur' ? 'z. B. gesamte Batman-Trilogie' : 'z. B. Staffel 1–3'}
            onChange={(e) => setSub(e.target.value)}
          />
        </label>
        {suggestions.length > 0 && (
          <div>
            <p className="faint" style={{ marginBottom: 6 }}>Aus deiner Bibliothek:</p>
            <div className="row" style={{ gap: 6 }}>
              {suggestions.map((t) => (
                <button key={t} type="button" className={`chip sm${sub === t ? ' on' : ''}`} style={{ whiteSpace: 'normal', textAlign: 'left' }} onClick={() => setSub(t)}>
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}
        {changed && (
          <p className="faint">
            Aus der Suche: {source.label}
            {source.sublabel ? ` – ${source.sublabel}` : ''}{' '}
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setLabel(source.label)
                setSub(source.sublabel ?? '')
              }}
            >
              Zurücksetzen
            </button>
          </p>
        )}
        <label className="field">
          Begründung oder Anmerkung (optional)
          <AutoTextarea className="textarea" value={reason} placeholder={item.refType === 'figur' ? 'z. B. was dir an der Figur gefällt' : 'z. B. warum es hier steht'} onChange={(e) => setReason(e.target.value)} />
        </label>
        {c.kind === 'tierlist' && (
          <label className="field">
            Stufe
            <select className="select" value={tierId} onChange={(e) => setTierId(e.target.value)}>
              {c.tiers.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
              <option value="">Noch nicht eingeordnet</option>
            </select>
          </label>
        )}
        <div className="row between" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              patch((x) => ({ ...x, items: x.items.filter((i) => i.id !== item.id) }))
              push(`„${item.label}“ entfernt`)
              onClose()
            }}
          >
            <Icon name="trash" size={13} /> Entfernen
          </button>
          <button type="submit" className="btn primary">Speichern</button>
        </div>
      </form>
    </Modal>
  )
}
