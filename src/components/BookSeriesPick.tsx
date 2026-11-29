// Buchreihe übernehmen (z. B. Harry Potter): Hauptbände sind vorausgewählt,
// Zusatzbände (z. B. „Cursed Child“) optional. Mit `containerId` werden bei
// einer vorhandenen Reihe nur weitere Bände dazugenommen.

import { useEffect, useMemo, useState } from 'react'
import { fetchBookSeries, resolveBook, type BookPart, type BookSeriesHit } from '../lib/api/bookseries'
import { bookSeriesQid, importBookSeries, isMainVolume, seriesLabel } from '../lib/bookSeries'
import { useStore, useToasts } from '../lib/store'
import type { EntryStatus } from '../lib/types'
import { Cover, Icon, Modal } from './ui'

export default function BookSeriesPick({
  hit: initialHit,
  containerId,
  onClose,
  onDone,
}: {
  hit?: BookSeriesHit
  containerId?: string
  onClose: () => void
  onDone: (workId: string) => void
}) {
  const push = useToasts((s) => s.push)
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const lang = useStore((s) => s.profile.titleLang ?? 'de')
  const container = containerId ? works[containerId] : undefined
  const [hit, setHit] = useState<BookSeriesHit | null | 'loading'>(initialHit ?? 'loading')
  const [covers, setCovers] = useState<Record<string, string | undefined>>({})
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  // Vorhandene Reihe: Bände von Wikidata nachladen
  useEffect(() => {
    if (initialHit || !container) return
    const qid = bookSeriesQid(container)
    if (!qid) return setHit(null)
    fetchBookSeries(qid)
      .then((h) => setHit(h))
      .catch(() => setHit(null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Was schon in deiner Reihe steht (über die Titel der Bände)
  const already = useMemo(() => {
    const set = new Set<string>()
    if (!containerId || typeof hit !== 'object' || !hit) return set
    const titles = new Set(
      Object.values(entries)
        .filter((e) => e.parentWorkId === containerId)
        .flatMap((e) => {
          const w = works[e.workId]
          return [w?.title, w?.titleDe, w?.titleEn].filter(Boolean) as string[]
        }),
    )
    for (const b of hit.books) if ((b.titleDe && titles.has(b.titleDe)) || (b.titleEn && titles.has(b.titleEn))) set.add(b.qid)
    return set
  }, [containerId, hit, entries, works])

  // Startauswahl + Cover laden
  useEffect(() => {
    if (typeof hit !== 'object' || !hit) return
    setName(container?.title ?? seriesLabel(hit, lang))
    setSelected(new Set(containerId ? [...already] : hit.books.filter(isMainVolume).map((b) => b.qid)))
    let cancelled = false
    for (const b of hit.books) {
      resolveBook(b).then((info) => !cancelled && setCovers((c) => ({ ...c, [b.qid]: info.image })))
    }
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hit])

  if (hit === 'loading' || !hit) {
    return (
      <Modal title="Bücher der Reihe" onClose={onClose}>
        {hit === 'loading' ? (
          <p className="row faint" style={{ gap: 8 }}>
            <span className="spinner" /> Lädt die Bände …
          </p>
        ) : (
          <p className="faint">Die Reihe konnte nicht geladen werden – füge Bücher über „Hinzufügen“ einzeln dazu.</p>
        )}
      </Modal>
    )
  }

  const h = hit
  const main = h.books.filter(isMainVolume)
  const extra = h.books.filter((b) => !isMainVolume(b))
  const title = (b: BookPart) => (lang === 'en' ? b.titleEn ?? b.titleDe : b.titleDe ?? b.titleEn) ?? ''
  const fresh = [...selected].filter((q) => !already.has(q))
  const allOn = (list: BookPart[]) => list.length > 0 && list.every((b) => selected.has(b.qid))

  function toggle(q: string) {
    if (already.has(q)) return
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(q)) n.delete(q)
      else n.add(q)
      return n
    })
  }
  function toggleGroup(list: BookPart[]) {
    setSelected((s) => {
      const n = new Set(s)
      if (allOn(list)) list.forEach((b) => !already.has(b.qid) && n.delete(b.qid))
      else list.forEach((b) => n.add(b.qid))
      return n
    })
  }

  async function save(status: EntryStatus) {
    if (busy || !fresh.length) return
    setBusy(true)
    try {
      const picked = h.books.filter((b) => selected.has(b.qid) && !already.has(b.qid))
      const r = await importBookSeries({ hit: h, selected: picked, name, status, containerId })
      push(
        containerId
          ? `${r.added} ${r.added === 1 ? 'Buch' : 'Bücher'} zur Reihe hinzugefügt`
          : `„${name.trim() || seriesLabel(h, lang)}“ als Buchreihe übernommen – ${r.added} ${r.added === 1 ? 'Buch' : 'Bücher'} als ein Eintrag`,
        true,
      )
      onDone(r.workId)
    } catch {
      push('Die Bücher konnten nicht übernommen werden – bitte gleich noch einmal versuchen')
      setBusy(false)
    }
  }

  const row = (b: BookPart) => {
    const on = selected.has(b.qid)
    const isIn = already.has(b.qid)
    return (
      <button
        key={b.qid}
        className={`extra-row pick${on ? ' on' : ''}${isIn ? ' locked' : ''}`}
        onClick={() => toggle(b.qid)}
        aria-pressed={on}
        disabled={isIn}
      >
        <span className={`checkbox${on ? ' on' : ''}`} aria-hidden>
          {on && <Icon name="check" size={12} />}
        </span>
        <Cover title={title(b)} image={covers[b.qid]} size="sm" />
        <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
          <span className="extra-title">{title(b)}</span>
          <div className="faint" style={{ fontSize: 12 }}>
            {isMainVolume(b) ? `Band ${b.order}` : b.order === 0.5 ? 'Vorgeschichte' : 'Zusatzband'}
            {b.year ? ` · ${b.year}` : ''}
            {b.author ? ` · ${b.author}` : ''}
            {isIn ? ' · schon in deiner Reihe' : ''}
          </div>
        </div>
      </button>
    )
  }

  return (
    <Modal title={containerId ? 'Weitere Bücher der Reihe' : `„${seriesLabel(h, lang)}“ übernehmen`} onClose={onClose} wide>
      <p className="faint" style={{ marginBottom: 12 }}>
        Die Reihe wird <strong>ein</strong> Eintrag in deiner Bibliothek – jedes Buch behält eigenen
        Status und eigene Bewertung. Zusatzbände nimmst du nur dazu, wenn du willst.
      </p>
      <div className="row" style={{ gap: 6, marginBottom: 10 }}>
        {main.length > 0 && (
          <button className={`chip sm${allOn(main) ? ' on' : ''}`} onClick={() => toggleGroup(main)}>
            Hauptbände <span className="chip-count">{main.length}</span>
          </button>
        )}
        {extra.length > 0 && (
          <button className={`chip sm${allOn(extra) ? ' on' : ''}`} onClick={() => toggleGroup(extra)}>
            Zusatzbände <span className="chip-count">{extra.length}</span>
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
        {main.length > 0 && <h4 className="pick-phase">Hauptbände</h4>}
        {main.map(row)}
        {extra.length > 0 && <h4 className="pick-phase">Zusatzbände (optional)</h4>}
        {extra.map(row)}
      </div>
      <div className="row between" style={{ marginTop: 14 }}>
        <span className="faint">
          {containerId ? `${fresh.length} neu ausgewählt` : `${selected.size} von ${h.books.length} ausgewählt`}
        </span>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" disabled={!fresh.length || busy} onClick={() => void save('geplant')}>
            <Icon name="plus" size={14} /> Merken
          </button>
          <button className="btn primary" disabled={!fresh.length || busy} onClick={() => void save('abgeschlossen')}>
            <Icon name="check" size={14} /> {busy ? 'Speichert …' : 'Gelesen'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
