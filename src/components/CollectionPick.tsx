// Filmreihe übernehmen – mit Auswahl: einzelne Filme an-/abwählen oder per
// Schauspieler-Chip nur dessen Filme (z. B. „James Bond – Daniel Craig“).

import { useEffect, useMemo, useState } from 'react'
import { fetchCollectionCast, type TmdbCollection } from '../lib/api/tmdb'
import { importFilmCollection } from '../lib/collections'
import { useToasts } from '../lib/store'
import { Cover, Icon, Modal } from './ui'

function baseName(name: string): string {
  return name.replace(/\s*(Filmreihe|Collection|Reihe)\s*$/i, '').trim() || name
}

export default function CollectionPick({
  collection: c,
  onClose,
  onDone,
}: {
  collection: TmdbCollection
  onClose: () => void
  onDone: (workId: string) => void
}) {
  const push = useToasts((s) => s.push)
  const keys = c.parts.map((p) => p.external.id ?? '')
  const [selected, setSelected] = useState<Set<string>>(() => new Set(keys))
  const [name, setName] = useState(c.name)
  const [actor, setActor] = useState<string | null>(null)
  const [cast, setCast] = useState<Record<string, string[]> | 'loading' | 'error'>('loading')
  const [busy, setBusy] = useState(false)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchCollectionCast(c.id)
      .then((r) => !cancelled && setCast(r))
      .catch(() => !cancelled && setCast('error'))
    return () => {
      cancelled = true
    }
  }, [c.id])

  // Hauptdarsteller (erstgenannte Rolle) mit Anzahl Filme
  const leads = useMemo(() => {
    if (typeof cast !== 'object') return []
    const count = new Map<string, number>()
    for (const k of keys) {
      const lead = cast[k]?.[0]
      if (lead) count.set(lead, (count.get(lead) ?? 0) + 1)
    }
    return [...count.entries()].filter(([, n]) => n >= 2 || count.size <= 6).sort((a, b) => b[1] - a[1])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cast])

  function pickActor(a: string | null) {
    setActor(a)
    setShowAll(false)
    if (!a || typeof cast !== 'object') {
      setSelected(new Set(keys))
      setName(c.name)
      return
    }
    setSelected(new Set(keys.filter((k) => cast[k]?.[0] === a)))
    setName(`${baseName(c.name)} – ${a}`)
  }

  function toggle(k: string) {
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })
    setActor(null)
  }

  async function save(status: 'abgeschlossen' | 'geplant') {
    if (!selected.size || busy) return
    setBusy(true)
    try {
      const r = await importFilmCollection(c.id, status, { onlyKeys: [...selected], name })
      push(
        `„${r.name}“ ${status === 'abgeschlossen' ? 'als gesehen eingetragen' : 'gemerkt'} – ${r.parts} ${r.parts === 1 ? 'Film' : 'Filme'} als ein Eintrag`,
        true,
      )
      onDone(r.workId)
    } catch {
      push('Die Filmreihe konnte nicht übernommen werden – bitte gleich noch einmal versuchen')
      setBusy(false)
    }
  }

  return (
    <Modal title={`„${c.name}“ übernehmen`} onClose={onClose} wide>
      <p className="faint" style={{ marginBottom: 12 }}>
        Wähle die Filme, die in deine Reihe sollen – oder nur die eines Schauspielers. Jeder
        Film behält eigenen Status und eigene Bewertung.
      </p>

      <div className="row" style={{ gap: 6, marginBottom: 12 }}>
        <span className="faint" style={{ marginRight: 2 }}>Nur mit:</span>
        {cast === 'loading' && (
          <span className="row" style={{ gap: 6 }}>
            <span className="spinner" /> <span className="faint">Lädt die Besetzung …</span>
          </span>
        )}
        {cast === 'error' && <span className="faint">Besetzung nicht verfügbar – Filme einzeln wählen.</span>}
        {typeof cast === 'object' && (
          <>
            <button className={`chip${!actor ? ' on' : ''}`} onClick={() => pickActor(null)}>
              Alle <span className="chip-count">{keys.length}</span>
            </button>
            {leads.map(([a, n]) => (
              <button key={a} className={`chip${actor === a ? ' on' : ''}`} onClick={() => pickActor(a)}>
                {a} <span className="chip-count">{n}</span>
              </button>
            ))}
          </>
        )}
      </div>

      <label className="field" style={{ marginBottom: 12 }}>
        Name der Reihe in deiner Bibliothek
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      </label>

      <div className="stack pick-list" style={{ gap: 4 }}>
        {c.parts.map((p, i) => {
          const k = keys[i]!
          // Mit Schauspieler-Chip nur dessen Filme zeigen (Rest auf Wunsch)
          if (actor && !showAll && !selected.has(k)) return null
          const on = selected.has(k)
          const lead = typeof cast === 'object' ? cast[k]?.[0] : undefined
          return (
            <button key={k} className={`extra-row pick${on ? ' on' : ''}`} onClick={() => toggle(k)} aria-pressed={on}>
              <span className={`checkbox${on ? ' on' : ''}`} aria-hidden>
                {on && <Icon name="check" size={12} />}
              </span>
              <Cover title={p.title} image={p.image} size="sm" />
              <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                <span className="extra-title">{p.title}</span>
                <div className="faint" style={{ fontSize: 12 }}>
                  {p.year ?? 'Termin offen'}
                  {lead ? ` · ${lead}` : ''}
                </div>
              </div>
            </button>
          )
        })}
        {actor && !showAll && (
          <button className="series-toggle" style={{ marginLeft: 0 }} onClick={() => setShowAll(true)}>
            ▸ Alle {keys.length} Filme der Reihe anzeigen (z. B. um weitere dazuzunehmen)
          </button>
        )}
      </div>

      <div className="row between" style={{ marginTop: 14 }}>
        <span className="faint">
          {selected.size} von {keys.length} Filmen ausgewählt
        </span>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" disabled={!selected.size || busy} onClick={() => void save('geplant')}>
            <Icon name="plus" size={14} /> Merken
          </button>
          <button className="btn primary" disabled={!selected.size || busy} onClick={() => void save('abgeschlossen')}>
            <Icon name="check" size={14} /> {busy ? 'Speichert …' : 'Kenne ich'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
