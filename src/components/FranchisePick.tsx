// Franchise übernehmen (z. B. Marvel Cinematic Universe): Filme nach Phasen,
// Chips für ganze Sagas („Infinity Saga“ = Phase 1–3) oder einzelne Phasen,
// dazu einzelne Filme an-/abwählen. Wird eine eigene Filmreihe; später lassen
// sich über dieselbe Auswahl weitere Filme dazunehmen.

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  franchiseContainer,
  importFranchise,
  loadFranchise,
  type FranchiseFilm,
  type FranchiseTemplate,
} from '../lib/franchises'
import { useStore, useToasts } from '../lib/store'
import { Cover, Icon, Modal } from './ui'

function yearSpan(films: FranchiseFilm[]): string {
  const ys = films.map((f) => f.work.year).filter((y): y is number => !!y)
  if (!ys.length) return 'Termine offen'
  const a = Math.min(...ys)
  const b = Math.max(...ys)
  return a === b ? String(a) : `${a}–${b}`
}

export default function FranchisePick({
  template: t,
  onClose,
  onDone,
}: {
  template: FranchiseTemplate
  onClose: () => void
  onDone: (workId: string) => void
}) {
  const push = useToasts((s) => s.push)
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const [films, setFilms] = useState<FranchiseFilm[] | 'loading' | 'error'>('loading')
  const containerId = franchiseContainer(t)
  const [name, setName] = useState(() => (containerId ? works[containerId]?.title : undefined) ?? t.name)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  // Was schon in deiner Reihe steht bzw. bewusst weggelassen ist
  const already = useMemo(() => {
    const set = new Set<string>()
    if (!containerId) return set
    for (const e of Object.values(entries)) {
      if (e.parentWorkId === containerId) set.add(works[e.workId]?.external.id ?? '')
    }
    return set
  }, [containerId, entries, works])
  const excluded = useMemo(
    () => new Set((containerId ? entries[containerId]?.excludedParts : undefined)?.map((p) => p.key) ?? []),
    [containerId, entries],
  )

  useEffect(() => {
    let cancelled = false
    loadFranchise(t)
      .then((list) => {
        if (cancelled) return
        setFilms(list)
        // Neu: vorgeschlagene Saga vorauswählen; vorhandene Reihe: nur, was schon drin ist
        const saga = t.sagas.find((s) => s.label === t.defaultSaga)
        setSelected(
          new Set(
            containerId
              ? list.filter((f) => already.has(f.key)).map((f) => f.key)
              : list.filter((f) => !f.special && saga?.phases.includes(f.phase)).map((f) => f.key),
          ),
        )
      })
      .catch(() => !cancelled && setFilms('error'))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.id])

  const list = typeof films === 'object' ? films : []
  const phases = t.phases
    .map((p) => ({ label: p.label, films: list.filter((f) => f.phase === p.label) }))
    .filter((p) => p.films.length)

  // Wo steht ein Film schon? (eigene Kachel oder andere Reihe)
  function whereIs(key: string, on: boolean): string | undefined {
    const w = Object.values(works).find((x) => x.external.source === 'tmdb' && x.external.id === key)
    const e = w ? entries[w.id] : undefined
    if (!w || !e) return undefined
    if (e.parentWorkId && e.parentWorkId !== containerId && works[e.parentWorkId]) {
      return `steht in „${works[e.parentWorkId]!.title}“${on ? ' – wandert hierher' : ''}`
    }
    if (e.parentWorkId === containerId) return undefined
    return on ? 'schon in deiner Bibliothek – wird einsortiert' : 'schon in deiner Bibliothek'
  }

  const group = (labels: string[]) => list.filter((f) => !f.special && labels.includes(f.phase))
  const allOn = (fs: FranchiseFilm[]) => fs.length > 0 && fs.every((f) => selected.has(f.key))

  function toggleGroup(fs: FranchiseFilm[]) {
    setSelected((s) => {
      const next = new Set(s)
      if (allOn(fs)) fs.forEach((f) => !already.has(f.key) && next.delete(f.key))
      else fs.forEach((f) => next.add(f.key))
      return next
    })
  }

  function toggle(key: string) {
    if (already.has(key)) return
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const fresh = [...selected].filter((k) => !already.has(k)).length

  function save(status: 'abgeschlossen' | 'geplant') {
    if (busy || !fresh || typeof films !== 'object') return
    setBusy(true)
    const r = importFranchise(t, films, [...selected], name, status)
    const bits = [`„${name.trim() || t.name}“: ${r.added} ${r.added === 1 ? 'Film' : 'Filme'} ${containerId ? 'dazugenommen' : 'übernommen'}`]
    if (r.moved.length) bits.push(`${r.moved.length} aus anderen Reihen hierher verschoben`)
    if (r.emptied.length) bits.push(`leere Reihe ${r.emptied.map((x) => `„${x}“`).join(', ')} im Papierkorb`)
    push(bits.join(' · '), true)
    onDone(r.workId)
  }

  return (
    <Modal title={containerId ? `Weitere Filme aus dem ${t.name}` : `${t.name} übernehmen`} onClose={onClose} wide>
      <p className="faint" style={{ marginBottom: 12 }}>
        TMDB führt das {t.name} nicht als eine Filmreihe – hier sind alle Kinofilme nach Phasen.
        Wähle ganze Sagas oder Phasen und einzelne Filme; alles wird <strong>ein</strong> Eintrag in
        deiner Bibliothek, jeder Film behält eigenen Status und eigene Bewertung.
      </p>

      {films === 'loading' && (
        <p className="row faint" style={{ gap: 8 }}>
          <span className="spinner" /> Lädt die Filme von TMDB …
        </p>
      )}
      {films === 'error' && <p className="faint">TMDB ist gerade nicht erreichbar – bitte gleich noch einmal versuchen.</p>}

      {typeof films === 'object' && (
        <>
          <div className="row" style={{ gap: 6, marginBottom: 8 }}>
            {t.sagas.map((s) => {
              const fs = group(s.phases)
              return (
                <button key={s.label} className={`chip${allOn(fs) ? ' on' : ''}`} onClick={() => toggleGroup(fs)}>
                  {s.label}{' '}
                  <span className="chip-count">
                    {s.phases[0]}–{s.phases[s.phases.length - 1]!.replace('Phase ', '')} · {fs.length} Filme
                  </span>
                </button>
              )
            })}
          </div>
          <div className="row" style={{ gap: 6, marginBottom: 12 }}>
            {phases.map((p) => {
              const fs = group([p.label])
              if (!fs.length) return null
              return (
                <button key={p.label} className={`chip sm${allOn(fs) ? ' on' : ''}`} onClick={() => toggleGroup(fs)}>
                  {p.label} <span className="chip-count">{fs.length}</span>
                </button>
              )
            })}
          </div>

          <label className="field" style={{ marginBottom: 12 }}>
            Name der Reihe in deiner Bibliothek
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </label>

          <div className="stack pick-list" style={{ gap: 4 }}>
            {phases.map((p) => (
              <div key={p.label} className="stack" style={{ gap: 4 }}>
                <h4 className="pick-phase">
                  {p.label}
                  <span className="faint"> · {yearSpan(p.films)} · {p.films.filter((f) => selected.has(f.key)).length}/{p.films.length}</span>
                </h4>
                {p.films.map((f) => {
                  const on = selected.has(f.key)
                  const isIn = already.has(f.key)
                  const where = isIn ? undefined : whereIs(f.key, on)
                  return (
                    <button
                      key={f.key}
                      className={`extra-row pick${on ? ' on' : ''}${isIn ? ' locked' : ''}`}
                      onClick={() => toggle(f.key)}
                      aria-pressed={on}
                      disabled={isIn}
                    >
                      <span className={`checkbox${on ? ' on' : ''}`} aria-hidden>
                        {on && <Icon name="check" size={12} />}
                      </span>
                      <Cover title={f.work.title} image={f.work.image} size="sm" />
                      <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                        <span className="extra-title">{f.work.title}</span>
                        <div className="faint" style={{ fontSize: 12 }}>
                          {f.released ? f.work.year : f.date ? `erscheint ${f.work.year}` : 'angekündigt, Termin offen'}
                          {f.special ? ' · Special (kein Kinofilm)' : ''}
                          {isIn ? ' · schon in deiner Reihe' : ''}
                          {!isIn && excluded.has(f.key) ? ' · von dir weggelassen' : ''}
                          {where ? ` · ${where}` : ''}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            ))}
          </div>

          <div className="row between" style={{ marginTop: 14 }}>
            <span className="faint">
              {containerId
                ? fresh === 1
                  ? '1 neuer Film ausgewählt'
                  : `${fresh} neue Filme ausgewählt`
                : `${selected.size} von ${list.length} Filmen ausgewählt`}
              {containerId && (
                <>
                  {' · '}
                  <Link to={`/werk/${containerId}`} onClick={onClose}>
                    zu deiner Reihe
                  </Link>
                </>
              )}
            </span>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn" disabled={!fresh || busy} onClick={() => save('geplant')}>
                <Icon name="plus" size={14} /> Merken
              </button>
              <button className="btn primary" disabled={!fresh || busy} onClick={() => save('abgeschlossen')}>
                <Icon name="check" size={14} /> {busy ? 'Speichert …' : 'Kenne ich'}
              </button>
            </div>
          </div>
        </>
      )}
    </Modal>
  )
}
