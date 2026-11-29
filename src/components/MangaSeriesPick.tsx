// Manga- bzw. Light-Novel-Reihe übernehmen: Hauptteile (erster Teil und
// Fortsetzungen) sind vorausgewählt, Ableger und Nebengeschichten optional.
// Mit `containerId` werden bei einer vorhandenen Reihe nur Teile dazugenommen.

import { useEffect, useMemo, useState } from 'react'
import { importMangaSeries, loadMangaSeries, type MangaSeriesHit, type MangaSeriesPart } from '../lib/mangaSeries'
import { useStore, useToasts } from '../lib/store'
import type { EntryStatus, Work } from '../lib/types'
import { seriesKindLabel } from '../lib/utils'
import { Cover, Icon, Modal } from './ui'

const partKey = (w: Work) => `${w.external.source}:${w.external.id}`
// „1 Band“ statt „1 Bände“
const unitWord = (label: string, n: number) =>
  n === 1 ? ({ Bände: 'Band', Folgen: 'Folge', Seiten: 'Seite' } as Record<string, string>)[label] ?? label : label

export default function MangaSeriesPick({
  start,
  containerId,
  onClose,
  onDone,
}: {
  start: Work
  containerId?: string
  onClose: () => void
  onDone: (workId: string) => void
}) {
  const push = useToasts((s) => s.push)
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const container = containerId ? works[containerId] : undefined
  const [hit, setHit] = useState<MangaSeriesHit | null | 'loading'>('loading')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadMangaSeries(start)
      .then((h) => !cancelled && setHit(h))
      .catch(() => !cancelled && setHit(null))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Schon in dieser Reihe (über die AniList-ID)
  const already = useMemo(() => {
    const set = new Set<string>()
    if (!containerId || typeof hit !== 'object' || !hit) return set
    const inside = new Set(
      Object.values(entries)
        .filter((e) => e.parentWorkId === containerId && works[e.workId])
        .map((e) => partKey(works[e.workId]!)),
    )
    for (const p of hit.parts) if (inside.has(partKey(p.work))) set.add(partKey(p.work))
    return set
  }, [containerId, hit, entries, works])

  useEffect(() => {
    if (typeof hit !== 'object' || !hit) return
    setName(container?.title ?? hit.name)
    setSelected(new Set(containerId ? [...already] : hit.parts.filter((p) => p.main).map((p) => partKey(p.work))))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hit])

  const kind = seriesKindLabel(start.type)
  if (hit === 'loading' || !hit) {
    return (
      <Modal title={kind} onClose={onClose}>
        {hit === 'loading' ? (
          <p className="row faint" style={{ gap: 8 }}>
            <span className="spinner" /> Sucht Fortsetzungen und Ableger bei AniList …
          </p>
        ) : (
          <p className="faint">AniList antwortet gerade nicht – bitte gleich noch einmal versuchen.</p>
        )}
      </Modal>
    )
  }

  const h = hit
  const main = h.parts.filter((p) => p.main)
  const extra = h.parts.filter((p) => !p.main)
  const fresh = [...selected].filter((k) => !already.has(k))
  const allOn = (list: MangaSeriesPart[]) => list.length > 0 && list.every((p) => selected.has(partKey(p.work)))

  function toggle(k: string) {
    if (already.has(k)) return
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })
  }
  function toggleGroup(list: MangaSeriesPart[]) {
    setSelected((s) => {
      const n = new Set(s)
      if (allOn(list)) list.forEach((p) => !already.has(partKey(p.work)) && n.delete(partKey(p.work)))
      else list.forEach((p) => n.add(partKey(p.work)))
      return n
    })
  }

  function save(status: EntryStatus) {
    if (busy || !fresh.length) return
    setBusy(true)
    const picked = h.parts.filter((p) => selected.has(partKey(p.work)) && !already.has(partKey(p.work)))
    const r = importMangaSeries({ hit: h, selected: picked, name, status, containerId })
    push(
      containerId
        ? `${r.added} ${r.added === 1 ? 'Teil' : 'Teile'} zur Reihe hinzugefügt`
        : `„${name.trim() || h.name}“ als ${kind} übernommen – ${r.added} ${r.added === 1 ? 'Teil' : 'Teile'} als ein Eintrag`,
      true,
    )
    onDone(r.workId)
  }

  const row = (p: MangaSeriesPart) => {
    const k = partKey(p.work)
    const on = selected.has(k)
    const isIn = already.has(k)
    return (
      <button
        key={k}
        className={`extra-row pick${on ? ' on' : ''}${isIn ? ' locked' : ''}`}
        onClick={() => toggle(k)}
        aria-pressed={on}
        disabled={isIn}
      >
        <span className={`checkbox${on ? ' on' : ''}`} aria-hidden>
          {on && <Icon name="check" size={12} />}
        </span>
        <Cover title={p.work.title} image={p.work.image} size="sm" />
        <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
          <span className="extra-title">{p.work.title}</span>
          <div className="faint" style={{ fontSize: 12 }}>
            {p.main ? `Teil ${p.order}` : p.relation}
            {p.work.year ? ` · ${p.work.year}` : ''}
            {p.work.totalUnits ? ` · ${p.work.totalUnits} ${unitWord(p.work.unitLabel ?? 'Bände', p.work.totalUnits)}` : ''}
            {isIn ? ' · schon in deiner Reihe' : ''}
          </div>
        </div>
      </button>
    )
  }

  return (
    <Modal title={containerId ? 'Weitere Teile der Reihe' : `Als ${kind} übernehmen`} onClose={onClose} wide>
      <p className="faint" style={{ marginBottom: 12 }}>
        Die Reihe wird <strong>ein</strong> Eintrag in deiner Bibliothek – jeder Teil behält
        eigenen Status, Fortschritt und eigene Bewertung. Ableger nimmst du nur dazu, wenn du willst.
      </p>
      {main.length < 2 && !extra.length && (
        <p className="faint" style={{ marginBottom: 12 }}>
          AniList kennt zu „{start.title}“ keine Fortsetzungen oder Ableger. Weitere Teile fügst du
          in der Reihe über „Hinzufügen“ selbst dazu.
        </p>
      )}
      <div className="row" style={{ gap: 6, marginBottom: 10 }}>
        {main.length > 0 && (
          <button className={`chip sm${allOn(main) ? ' on' : ''}`} onClick={() => toggleGroup(main)}>
            Hauptreihe <span className="chip-count">{main.length}</span>
          </button>
        )}
        {extra.length > 0 && (
          <button className={`chip sm${allOn(extra) ? ' on' : ''}`} onClick={() => toggleGroup(extra)}>
            Ableger & Nebengeschichten <span className="chip-count">{extra.length}</span>
          </button>
        )}
      </div>
      {!containerId && (
        <label className="field" style={{ marginBottom: 12 }}>
          Name der Reihe in deiner Bibliothek
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </label>
      )}
      <div className="stack pick-list" style={{ gap: 4 }}>
        {main.length > 0 && <h4 className="pick-phase">Hauptreihe</h4>}
        {main.map(row)}
        {extra.length > 0 && <h4 className="pick-phase">Ableger & Nebengeschichten (optional)</h4>}
        {extra.map(row)}
      </div>
      <div className="row between" style={{ marginTop: 14 }}>
        <span className="faint">
          {containerId ? `${fresh.length} neu ausgewählt` : `${selected.size} von ${h.parts.length} ausgewählt`}
        </span>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" disabled={!fresh.length || busy} onClick={() => save('geplant')}>
            <Icon name="plus" size={14} /> Merken
          </button>
          <button className="btn primary" disabled={!fresh.length || busy} onClick={() => save('abgeschlossen')}>
            <Icon name="check" size={14} /> Gelesen
          </button>
        </div>
      </div>
    </Modal>
  )
}
