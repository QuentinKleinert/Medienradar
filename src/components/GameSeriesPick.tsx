// Spielereihe aufnehmen (z. B. FIFA + EA Sports FC als „FIFA / EA Sports FC“).
// Die Reihe ist ein Eintrag mit eigenem Status und eigener Bewertung; welche
// Teile man gespielt hat, kann man optional ankreuzen. Mit `containerId`
// werden bei einer vorhandenen Reihe nur Teile nachgetragen.

import { useEffect, useMemo, useState } from 'react'
import { fetchIgdbSeriesGames, searchIgdbSeries, type IgdbSeriesHit } from '../lib/api/proxied'
import { gameSeriesOf, importGameSeries, SERIES_SUCCESSORS, seriesKey } from '../lib/gameSeries'
import { useStore, useToasts } from '../lib/store'
import type { EntryStatus, Work } from '../lib/types'
import { Cover, Icon, Modal } from './ui'

type Loaded = IgdbSeriesHit & { games: Work[] | 'loading' | 'error' }

function span(games: Work[]): string {
  const ys = games.map((g) => g.year).filter((y): y is number => !!y)
  if (!ys.length) return ''
  const a = Math.min(...ys)
  const b = Math.max(...ys)
  return a === b ? String(a) : `${a}–${b}`
}

export default function GameSeriesPick({
  initial,
  containerId,
  onClose,
  onDone,
}: {
  initial?: IgdbSeriesHit
  containerId?: string
  onClose: () => void
  onDone: (workId: string) => void
}) {
  const push = useToasts((s) => s.push)
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const container = containerId ? works[containerId] : undefined

  // Ausgangsreihen: die gefundene bzw. die der vorhandenen Reihe
  const start: IgdbSeriesHit[] = useMemo(() => {
    if (container) {
      return (gameSeriesOf(container) ?? []).map((s) => ({
        key: s.key,
        kind: s.kind,
        id: s.id,
        name: container.seriesSources?.find((x) => x.key === s.key)?.name ?? container.title,
        count: 0,
      }))
    }
    return initial ? [initial] : []
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [series, setSeries] = useState<Loaded[]>(start.map((s) => ({ ...s, games: 'loading' })))
  const [name, setName] = useState(container?.title ?? start.map((s) => s.name).join(' / '))
  const [nameTouched, setNameTouched] = useState(!!container)
  const [played, setPlayed] = useState<Set<string>>(new Set())
  const [showParts, setShowParts] = useState(!!container)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<IgdbSeriesHit[]>([])

  // Spiele je Reihe laden
  useEffect(() => {
    for (const s of series) {
      if (s.games !== 'loading') continue
      fetchIgdbSeriesGames(s)
        .then((games) => {
          setSeries((list) => list.map((x) => (x.key === s.key ? { ...x, games } : x)))
          // Schon in deiner Bibliothek → gilt als gespielt (vorausgewählt)
          const st = useStore.getState()
          const known = games
            .filter((g) => {
              const w = Object.values(st.works).find((x) => x.external.source === 'igdb' && x.external.id === g.external.id)
              return w && st.entries[w.id]
            })
            .map((g) => g.external.id ?? '')
          if (known.length) setPlayed((p) => new Set([...p, ...known]))
        })
        .catch(() => setSeries((list) => list.map((x) => (x.key === s.key ? { ...x, games: 'error' } : x))))
    }
  }, [series])

  // Namen der Reihe automatisch zusammensetzen, solange du ihn nicht änderst
  useEffect(() => {
    if (!nameTouched) setName(series.map((s) => s.name).join(' / '))
  }, [series, nameTouched])

  // Weitere Reihe suchen
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      setHits([])
      return
    }
    let cancelled = false
    const t = setTimeout(() => {
      searchIgdbSeries(q)
        .then((h) => !cancelled && setHits(h.slice(0, 6)))
        .catch(() => undefined)
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [query])

  function addSeries(h: IgdbSeriesHit) {
    if (series.some((s) => s.key === h.key)) return
    setSeries((list) => [...list, { ...h, games: 'loading' }])
    setQuery('')
    setHits([])
  }
  function removeSeries(key: string) {
    setSeries((list) => list.filter((s) => s.key !== key))
  }

  const successors = series
    .flatMap((s) => SERIES_SUCCESSORS[s.key] ?? [])
    .filter((x) => !series.some((s) => s.key === seriesKey(x)))
    .filter((x, i, arr) => arr.findIndex((y) => seriesKey(y) === seriesKey(x)) === i)

  // Was schon unter der vorhandenen Reihe steht
  const already = useMemo(() => {
    const set = new Set<string>()
    if (!containerId) return set
    for (const e of Object.values(entries)) if (e.parentWorkId === containerId) set.add(works[e.workId]?.external.id ?? '')
    return set
  }, [containerId, entries, works])

  const loaded = series.filter((s): s is Loaded & { games: Work[] } => Array.isArray(s.games))
  const total = loaded.reduce((n, s) => n + s.games.length, 0)
  const loading = series.some((s) => s.games === 'loading')
  const newPlayed = [...played].filter((k) => !already.has(k))

  function toggle(key: string) {
    if (already.has(key)) return
    setPlayed((p) => {
      const next = new Set(p)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function save(status: EntryStatus) {
    if (!loaded.length || loading) return
    const r = importGameSeries({ containerId, name, series: loaded, playedKeys: [...played], status })
    push(
      containerId
        ? `${r.parts} ${r.parts === 1 ? 'Teil' : 'Teile'} zur Reihe hinzugefügt`
        : `„${name.trim()}“ als Spielereihe aufgenommen${r.parts ? ` – ${r.parts} gespielte ${r.parts === 1 ? 'Teil' : 'Teile'} eingetragen` : ''}`,
      true,
    )
    onDone(r.workId)
  }

  return (
    <Modal title={containerId ? 'Gespielte Teile eintragen' : 'Spielereihe aufnehmen'} onClose={onClose} wide>
      {!containerId && (
        <p className="faint" style={{ marginBottom: 12 }}>
          Die ganze Reihe wird <strong>ein</strong> Eintrag in deiner Bibliothek – mit eigenem Status
          und eigener Bewertung. Einzelne Teile musst du nicht angeben.
        </p>
      )}

      {!containerId && (
        <>
          <div className="row" style={{ gap: 6, marginBottom: 8 }}>
            {series.map((s) => (
              <span key={s.key} className="chip on" style={{ cursor: 'default' }}>
                {s.name}
                <span className="chip-count">
                  {Array.isArray(s.games) ? `${s.games.length} Spiele · ${span(s.games)}` : s.games === 'loading' ? 'lädt …' : 'Fehler'}
                </span>
                {series.length > 1 && (
                  <button className="chip-x" onClick={() => removeSeries(s.key)} aria-label={`${s.name} entfernen`}>
                    <Icon name="x" size={11} />
                  </button>
                )}
              </span>
            ))}
            {successors.map((x) => (
              <button
                key={seriesKey(x)}
                className="chip"
                title={x.note}
                onClick={() => addSeries({ key: seriesKey(x), kind: x.kind, id: x.id, name: x.name, count: 0 })}
              >
                <Icon name="plus" size={11} /> {x.name} <span className="chip-count">{x.note}</span>
              </button>
            ))}
          </div>
          <div className="search-box" style={{ marginBottom: 6 }}>
            <Icon name="search" size={16} />
            <input
              placeholder="Weitere Reihe dazunehmen (z. B. „EA Sports FC“)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Weitere Reihe suchen"
            />
          </div>
          {hits.length > 0 && (
            <div className="row" style={{ gap: 6, marginBottom: 10 }}>
              {hits
                .filter((h) => !series.some((s) => s.key === h.key))
                .map((h) => (
                  <button key={h.key} className="chip sm" onClick={() => addSeries(h)}>
                    <Icon name="plus" size={11} /> {h.name}
                  </button>
                ))}
            </div>
          )}

          <label className="field" style={{ margin: '10px 0 12px' }}>
            Name in deiner Bibliothek
            <input
              className="input"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setNameTouched(true)
              }}
              maxLength={120}
            />
          </label>
        </>
      )}

      {!containerId && (
        <button className="series-toggle" style={{ marginLeft: 0, marginBottom: 8 }} onClick={() => setShowParts((v) => !v)}>
          {showParts ? '▾' : '▸'} Welche Teile hast du gespielt? (optional{played.size ? ` · ${played.size} ausgewählt` : ''})
        </button>
      )}

      {showParts && (
        <div className="stack pick-list" style={{ gap: 4 }}>
          {loading && (
            <p className="row faint" style={{ gap: 8 }}>
              <span className="spinner" /> Lädt die Spiele von IGDB …
            </p>
          )}
          {/* Neueste Reihe und neueste Teile zuerst (EA Sports FC vor FIFA) */}
          {[...loaded]
            .sort((a, b) => Math.max(0, ...b.games.map((g) => g.year ?? 0)) - Math.max(0, ...a.games.map((g) => g.year ?? 0)))
            .map((s) => (
            <div key={s.key} className="stack" style={{ gap: 4 }}>
              {loaded.length > 1 && (
                <h4 className="pick-phase">
                  {s.name}
                  <span className="faint"> · {span(s.games)}</span>
                </h4>
              )}
              {[...s.games].reverse().map((g) => {
                const k = g.external.id ?? ''
                const on = played.has(k)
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
                    <Cover title={g.title} image={g.image} size="sm" />
                    <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                      <span className="extra-title">{g.title}</span>
                      <div className="faint" style={{ fontSize: 12 }}>
                        {g.year ?? 'Termin offen'}
                        {isIn ? ' · schon eingetragen' : ''}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}

      <div className="row between" style={{ marginTop: 14 }}>
        <span className="faint">
          {loading ? 'Lädt …' : `${total} Hauptspiele${containerId ? ` · ${newPlayed.length} neu ausgewählt` : ''}`}
        </span>
        <div className="row" style={{ gap: 8 }}>
          {containerId ? (
            <button className="btn primary" disabled={!newPlayed.length || loading} onClick={() => save('abgeschlossen')}>
              <Icon name="check" size={14} /> Eintragen
            </button>
          ) : (
            <>
              <button className="btn" disabled={!loaded.length || loading} onClick={() => save('geplant')}>
                <Icon name="plus" size={14} /> Merken
              </button>
              <button className="btn" disabled={!loaded.length || loading} onClick={() => save('aktiv')} title="Du spielst die Reihe immer noch (z. B. jedes Jahr den neuen Teil)">
                Spiele ich
              </button>
              <button className="btn primary" disabled={!loaded.length || loading} onClick={() => save('abgeschlossen')}>
                <Icon name="check" size={14} /> Kenne ich
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
