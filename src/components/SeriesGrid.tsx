// Filmreihen stöbern („Nur Reihen“ ohne Suchbegriff): bekannte, angesagte oder
// bestbewertete Reihen, mit Jahr- und Genrefilter, lädt beim Scrollen weiter.

import { useEffect, useRef, useState } from 'react'
import type { TmdbCollection } from '../lib/api/tmdb'
import { filterKey, loadMoreSeries, SERIES_SORTS, seriesState, type BrowseFilter, type SeriesSort, type SeriesState } from '../lib/browse'
import { useEndless } from '../lib/endless'
import { genrePhrase } from '../lib/genres'
import { hasRange, rangePhrase } from '../lib/years'
import { Cover, Icon } from './ui'

export default function SeriesGrid({
  filter,
  libraryId,
  onOpen,
  onClear,
}: {
  filter: BrowseFilter
  libraryId: (c: TmdbCollection) => string | undefined
  onOpen: (c: TmdbCollection) => void
  onClear: () => void
}) {
  const { range, genres } = filter
  const fk = filterKey(filter)
  const filtered = hasRange(range) || !!genres?.length
  const phrase = [genres?.length ? genrePhrase(genres) : '', hasRange(range) ? rangePhrase(range) : ''].filter(Boolean).join(' · ')
  const [sort, setSort] = useState<SeriesSort>('beliebt')
  const [state, setState] = useState<SeriesState>(() => seriesState('beliebt', filter))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hideOwned, setHideOwned] = useState(false)
  const sentinel = useRef<HTMLDivElement>(null)
  const current = useRef('')
  current.current = `${sort}:${fk}`

  useEffect(() => {
    setState(seriesState(sort, filter))
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, fk])

  function more() {
    if (loading) return
    setLoading(true)
    setError(null)
    const want = `${sort}:${fk}`
    loadMoreSeries(sort, filter)
      .then((st) => current.current === want && setState(st))
      .catch((e: Error & { missingSecret?: boolean }) =>
        setError(e.missingSecret ? 'TMDB ist auf dem Server noch nicht eingerichtet.' : 'Konnte nicht weiterladen – gleich noch einmal versuchen.'),
      )
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (!state.list.length && state.hasMore && !loading && !error) more()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, fk, state.list.length, loading])

  useEndless(sentinel, state.hasMore && !loading && !error, more, [state, sort, fk])

  const owned = state.list.filter((c) => libraryId(c)).length
  const shown = hideOwned ? state.list.filter((c) => !libraryId(c)) : state.list
  return (
    <section style={{ marginTop: 20 }}>
      <div className="browse-head">
        <div>
          <h2>
            Filmreihen
            {phrase ? ` · ${phrase}` : ''}
          </h2>
          <p className="faint" style={{ marginTop: 2 }}>
            {state.list.length ? `${state.list.length} geladen` : loading || state.hasMore ? 'Lädt …' : 'Nichts gefunden'}
            {owned ? ` · ${owned} davon in deiner Bibliothek` : ''} · Quelle: TMDB · lädt beim Scrollen weiter
          </p>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {SERIES_SORTS.map((s) => (
            <button key={s.key} className={`chip sm${sort === s.key ? ' on' : ''}`} onClick={() => setSort(s.key)}>
              {s.label}
            </button>
          ))}
          <button className={`chip sm${hideOwned ? ' on' : ''}`} onClick={() => setHideOwned((v) => !v)} title="Was schon in deiner Bibliothek ist, nicht anzeigen">
            <Icon name="eyeOff" size={11} /> Vorhandene ausblenden
          </button>
        </div>
      </div>

      <div className="poster-grid">
        {shown.map((c) => {
          const inLib = libraryId(c)
          const years = c.parts.map((p) => p.year).filter((y): y is number => !!y)
          return (
            <button key={c.id} className={`poster${inLib ? ' owned' : ''}`} onClick={() => onOpen(c)} title={inLib ? 'Schon in deiner Bibliothek' : c.parts.map((p) => p.title).join(' · ')}>
              <span className="poster-cover">
                <Cover title={c.name} image={c.image} size="lg" />
                {inLib && (
                  <span className="poster-owned">
                    <Icon name="check" size={11} /> In Bibliothek
                  </span>
                )}
                <span className="poster-rank">{c.parts.length} Filme</span>
              </span>
              <span className="poster-title clamp-2">{c.name.replace(/\s*(Filmreihe|Collection)\s*$/i, '')}</span>
              {years.length > 0 && (
                <span className="faint" style={{ fontSize: 11.5 }}>
                  {Math.min(...years)}–{Math.max(...years)}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <div ref={sentinel} className="browse-foot">
        {loading && (
          <span className="row" style={{ gap: 8 }}>
            <span className="spinner" /> <span className="muted">{state.list.length ? 'Lädt weitere …' : 'Sucht die Reihen zusammen …'}</span>
          </span>
        )}
        {error && (
          <span className="row" style={{ gap: 8 }}>
            <span className="muted">{error}</span>
            <button className="btn sm" onClick={more}>Erneut versuchen</button>
          </span>
        )}
        {!loading && !error && state.hasMore && state.list.length > 0 && (
          <button className="btn sm ghost" onClick={more}>Weitere laden</button>
        )}
        {!state.hasMore && state.list.length > 0 && <span className="faint">Ende der Liste – {state.list.length} Reihen</span>}
        {!state.hasMore && !loading && !error && state.list.length === 0 && (
          <span className="row" style={{ gap: 8 }}>
            <span className="muted">{filtered ? `Für „${phrase}“ gibt es hier keine Filmreihen.` : 'Hier gibt es gerade nichts.'}</span>
            {filtered && (
              <button className="btn sm" onClick={onClear}>
                Filter aufheben
              </button>
            )}
          </span>
        )}
      </div>
    </section>
  )
}
