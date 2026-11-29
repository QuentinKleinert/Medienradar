// Stöbern ohne Suchbegriff (Kategorie gewählt oder „Mehr →“): lange Liste je
// Kategorie, lädt beim Scrollen automatisch weiter (bis etwa 1000 Titel).
// Was schon in deiner Bibliothek ist, ist markiert – auf Wunsch ausgeblendet.

import { useEffect, useRef, useState } from 'react'
import { BROWSE, browseSorts, browseState, filterKey, loadNextPage, type BrowseFilter, type BrowseSort, type BrowseState } from '../lib/browse'
import { useEndless } from '../lib/endless'
import { genrePhrase } from '../lib/genres'
import type { PopularCategory } from '../lib/popular'
import type { Work } from '../lib/types'
import { hasRange, rangePhrase } from '../lib/years'
import { Cover, Icon } from './ui'

const SORT_KEY = 'medienradar-stoebern-sortierung'
const HIDE_KEY = 'medienradar-stoebern-ausblenden'

// Gemerkte Sortierung – mit Jahresfilter gibt es „Läuft gerade“ nicht
function readSort(cat: PopularCategory, f: BrowseFilter): BrowseSort {
  const ok = browseSorts(cat, f)
  try {
    const all = JSON.parse(localStorage.getItem(SORT_KEY) ?? '{}') as Record<string, BrowseSort>
    const s = all[cat]
    if (s && ok.some((x) => x.key === s)) return s
  } catch {
    /* egal */
  }
  return cat === 'serien' && !hasRange(f.range) && !f.genres?.length ? 'laeuft' : 'beliebt'
}

export default function BrowseGrid({
  category,
  filter,
  libraryId,
  onOpen,
  onClear,
}: {
  category: PopularCategory
  filter: BrowseFilter
  libraryId: (w: Work) => string | undefined
  onOpen: (w: Work) => void
  onClear: () => void
}) {
  const def = BROWSE[category]
  const { range, genres } = filter
  const rk = filterKey(filter)
  const filtered = hasRange(range) || !!genres?.length
  // „Filme · Action + Komödie · aus 2015“
  const phrase = [genres?.length ? genrePhrase(genres) : '', hasRange(range) ? rangePhrase(range) : ''].filter(Boolean).join(' · ')
  const [sort, setSort] = useState<BrowseSort>(() => readSort(category, filter))
  const [state, setState] = useState<BrowseState>(() => browseState(category, readSort(category, filter), filter))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hideOwned, setHideOwned] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === '1'
    } catch {
      return false
    }
  })
  const sentinel = useRef<HTMLDivElement>(null)
  // Welche Liste gerade zu sehen ist (späte Antworten einer alten Liste verwerfen)
  const current = useRef('')
  current.current = `${category}:${sort}:${rk}`

  // Kategorie oder Filter gewechselt → deren Stand übernehmen
  useEffect(() => {
    const s = readSort(category, filter)
    setSort(s)
    setState(browseState(category, s, filter))
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, rk])

  function more() {
    if (loading) return
    setLoading(true)
    setError(null)
    // Ergebnis nur übernehmen, wenn noch dieselbe Liste zu sehen ist
    const want = `${category}:${sort}:${rk}`
    loadNextPage(category, sort, filter)
      .then((st) => {
        if (current.current === want) setState(st)
      })
      .catch((e: Error & { missingSecret?: boolean }) =>
        setError(e.missingSecret ? `${def.source} ist auf dem Server noch nicht eingerichtet.` : 'Konnte nicht weiterladen – gleich noch einmal versuchen.'),
      )
      .finally(() => setLoading(false))
  }

  // Erste Seite sofort
  useEffect(() => {
    if (!state.works.length && state.hasMore && !loading && !error) more()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, sort, rk, state.works.length, loading])

  // Endlos scrollen: kurz vor dem Ende die nächste Seite holen
  useEndless(sentinel, state.hasMore && !loading && !error, more, [state, sort, category, rk])

  function chooseSort(s: BrowseSort) {
    setSort(s)
    setState(browseState(category, s, filter))
    setError(null)
    try {
      const all = JSON.parse(localStorage.getItem(SORT_KEY) ?? '{}') as Record<string, BrowseSort>
      localStorage.setItem(SORT_KEY, JSON.stringify({ ...all, [category]: s }))
    } catch {
      /* egal */
    }
  }

  function toggleHide() {
    setHideOwned((v) => {
      try {
        localStorage.setItem(HIDE_KEY, v ? '0' : '1')
      } catch {
        /* egal */
      }
      return !v
    })
  }

  const owned = state.works.filter((w) => libraryId(w)).length
  const shown = hideOwned ? state.works.filter((w) => !libraryId(w)) : state.works

  return (
    <section style={{ marginTop: 20 }}>
      <div className="browse-head">
        <div>
          <h2>
            {def.title}
            {phrase ? ` · ${phrase}` : ''}
          </h2>
          <p className="faint" style={{ marginTop: 2 }}>
            {state.works.length ? `${state.works.length} geladen` : loading || state.hasMore ? 'Lädt …' : 'Nichts gefunden'}
            {owned ? ` · ${owned} davon in deiner Bibliothek` : ''} · Quelle: {def.source} · lädt beim Scrollen weiter
          </p>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {browseSorts(category, filter).map((s) => (
            <button key={s.key} className={`chip sm${sort === s.key ? ' on' : ''}`} onClick={() => chooseSort(s.key)}>
              {s.label}
            </button>
          ))}
          <button className={`chip sm${hideOwned ? ' on' : ''}`} onClick={toggleHide} title="Was schon in deiner Bibliothek ist, nicht anzeigen">
            <Icon name="eyeOff" size={11} /> Vorhandene ausblenden
          </button>
        </div>
      </div>

      <div className="poster-grid">
        {shown.map((w, i) => {
          const inLib = libraryId(w)
          return (
            <button
              key={`${w.external.source}:${w.external.id}`}
              className={`poster${inLib ? ' owned' : ''}`}
              onClick={() => onOpen(w)}
              title={inLib ? 'Schon in deiner Bibliothek' : undefined}
            >
              <span className="poster-cover">
                <Cover title={w.title} image={w.image} size="lg" />
                {inLib && (
                  <span className="poster-owned">
                    <Icon name="check" size={11} /> In Bibliothek
                  </span>
                )}
                {!hideOwned && <span className="poster-rank">{i + 1}</span>}
              </span>
              <span className="poster-title clamp-2">{w.title}</span>
              {w.year && <span className="faint" style={{ fontSize: 11.5 }}>{w.year}</span>}
            </button>
          )
        })}
      </div>

      <div ref={sentinel} className="browse-foot">
        {loading && (
          <span className="row" style={{ gap: 8 }}>
            <span className="spinner" /> <span className="muted">Lädt weitere …</span>
          </span>
        )}
        {error && (
          <span className="row" style={{ gap: 8 }}>
            <span className="muted">{error}</span>
            <button className="btn sm" onClick={more}>Erneut versuchen</button>
          </span>
        )}
        {!loading && !error && state.hasMore && state.works.length > 0 && (
          <button className="btn sm ghost" onClick={more}>Weitere laden</button>
        )}
        {!state.hasMore && state.works.length > 0 && (
          <span className="faint">Ende der Liste – {state.works.length} Titel</span>
        )}
        {!state.hasMore && !loading && !error && state.works.length === 0 && (
          <span className="row" style={{ gap: 8 }}>
            <span className="muted">
              {filtered ? `Für „${phrase}“ hat ${def.source} hier nichts.` : 'Hier gibt es gerade nichts.'}
            </span>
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
