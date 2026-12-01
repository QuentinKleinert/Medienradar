// Eigene Seite je Kategorie (/bibliothek/anime, /bibliothek/filme …):
// große Cover-Galerie mit Kennzahlen, Suche, Status-, Bewertungs- und
// Genre-Filter. Gleiche Filterlogik wie die Bibliothek.

import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Stickers } from '../components/BadgeTile'
import WorkCard from '../components/WorkCard'
import YearFilter from '../components/YearFilter'
import { parseRange, rangeKey } from '../lib/years'
import { Cover, Empty, Icon } from '../components/ui'
import {
  categoryStats,
  filterRows,
  genresByCount,
  isPlannedRow,
  SORT_LABEL,
  sortRows,
  STATUS_CLS,
  TYPE_SEARCH,
  tileBadges,
  typeFromSlug,
  viaText,
  type Row,
} from '../lib/libraryView'
import { typePlural } from '../lib/sharing'
import { createCustomCollection } from '../lib/collections'
import { useStore, useToasts } from '../lib/store'
import type { EntryStatus, LibrarySort } from '../lib/types'
import { MEDIA_TYPE_LABEL, STATUS_LABEL } from '../lib/types'
import { episodeLabel, formatRating, nextEpisode, READ_SERIES_TYPES, safePrompt, seriesKindLabel } from '../lib/utils'

const VIEW_KEY = 'medienradar-kategorie-ansicht'
type View = 'galerie' | 'liste'

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'liste' ? 'liste' : 'galerie'
  } catch {
    return 'galerie'
  }
}

function GalleryTile({ entry, work, via }: Row) {
  const entries = useStore((s) => s.entries)
  const works = useStore((s) => s.works)
  const badges = tileBadges(work, entry, entries, works)
  const next = entry.status === 'aktiv' ? nextEpisode(work, entry) : undefined
  return (
    <Link to={`/werk/${work.id}`} className="gallery-tile" data-work-id={work.id}>
      <div className="gallery-cover">
        <Cover title={work.title} image={work.image} size="lg" />
        {entry.rating != null && <span className="gallery-rating">★ {formatRating(entry.rating)}{entry.ratingAuto ? ' Ø' : ''}</span>}
        {entry.favorite && (
          <span className="gallery-fav" title="Favorit">
            <Icon name="star" size={13} />
          </span>
        )}
        <span className={`gallery-status badge ${STATUS_CLS[entry.status]}`}>{STATUS_LABEL[entry.status]}</span>
      </div>
      <div className="gallery-title clamp-2">
        {work.title}
        <Stickers workId={work.id} />
      </div>
      {via && <div className="via-note clamp-2">{viaText(via)}</div>}
      <div className="gallery-meta">
        {work.year && <span>{work.year}</span>}
        {next && <span>Weiter: {episodeLabel(next)}</span>}
      </div>
      {badges.length > 0 && (
        <div className="gallery-badges">
          {badges.slice(0, 3).map((b, i) => (
            <span key={`${b.text}-${i}`} className={`badge ${b.cls}`} title={b.title}>{b.text}</span>
          ))}
          {badges.length > 3 && (
            <span className="badge neutral" title={badges.slice(3).map((b) => b.text).join(' · ')}>
              +{badges.length - 3}
            </span>
          )}
        </div>
      )}
    </Link>
  )
}

export default function LibraryCategory() {
  const { kategorie } = useParams()
  const type = typeFromSlug(kategorie)
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const universes = useStore((s) => s.universes)
  const prefs = useStore((s) => s.libraryPrefs)
  const setPrefs = useStore((s) => s.setLibraryPrefs)
  const [params, setParams] = useSearchParams()
  const [view, setViewState] = useState<View>(readView)
  const navigate = useNavigate()
  const push = useToasts((s) => s.push)

  const q = params.get('q') ?? ''
  const status = params.get('status') as EntryStatus | null
  const genre = params.get('genre')
  const fav = params.get('fav') === '1'
  const minRating = params.get('ab')
  const yearKey = params.get('jahr') ?? ''
  const years = useMemo(() => parseRange(yearKey), [yearKey])

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value === null || value === '') next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  function setView(v: View) {
    setViewState(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      /* nur für diese Sitzung */
    }
  }

  const all = useMemo(() => (type ? filterRows(entries, works, { types: [type] }) : []), [entries, works, type])
  // „Geplant“ auch mit geplanter Staffel, geplantem Film/Buch der Reihe oder Vorhaben
  const withParts = prefs.plannedParts !== false
  const rows = useMemo(
    () =>
      type
        ? sortRows(
            filterRows(entries, works, { types: [type], q, status, genre, fav, minRating, plannedParts: withParts, years }, universes),
            prefs.sort,
          )
        : [],
    [entries, works, universes, type, q, status, genre, fav, minRating, prefs.sort, withParts, years],
  )
  const plannedCount = useMemo(
    () => all.filter((r) => isPlannedRow(r, entries, works, withParts)).length,
    [all, entries, works, withParts],
  )
  const statusCount = (st: EntryStatus) => (st === 'geplant' ? plannedCount : stats.byStatus[st])
  const stats = useMemo(() => categoryStats(all), [all])
  const genres = useMemo(() => genresByCount(all), [all])
  // Collage aus den bestbewerteten Covern
  const heroCovers = useMemo(
    () =>
      sortRows(all, 'bewertung')
        .filter((r) => r.work.image)
        .slice(0, 3)
        .map((r) => r.work),
    [all],
  )

  if (!type) {
    return (
      <Empty title="Diese Kategorie gibt es nicht">
        <Link to="/bibliothek">Zurück zur Bibliothek</Link>
      </Empty>
    )
  }

  const plural = typePlural(type)
  const filtersActive = !!(q || status || genre || fav || minRating || yearKey)

  return (
    <>
      <Link to="/bibliothek" className="btn ghost sm" style={{ marginBottom: 14 }}>
        ← Bibliothek
      </Link>

      <div className="cat-hero">
        {heroCovers.length > 0 && (
          <div className="cat-hero-covers" aria-hidden>
            {heroCovers.map((w, i) => (
              <img key={w.id} src={w.image} alt="" style={{ zIndex: 3 - i }} />
            ))}
          </div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 className="cat-title">{plural}</h1>
          <div className="cat-stats">
            <span className="cat-stat"><strong>{stats.total}</strong> {stats.total === 1 ? MEDIA_TYPE_LABEL[type] : plural}</span>
            {stats.avgRating != null && (
              <span className="cat-stat"><strong>★ {formatRating(Math.round(stats.avgRating * 10) / 10)}</strong> Ø Bewertung</span>
            )}
            {stats.byStatus.abgeschlossen > 0 && (
              <span className="cat-stat"><strong>{stats.byStatus.abgeschlossen}</strong> abgeschlossen</span>
            )}
            {stats.byStatus.aktiv > 0 && <span className="cat-stat"><strong>{stats.byStatus.aktiv}</strong> aktiv</span>}
            {stats.byStatus.geplant > 0 && <span className="cat-stat"><strong>{stats.byStatus.geplant}</strong> geplant</span>}
            {stats.favorites > 0 && <span className="cat-stat"><strong>{stats.favorites}</strong> Favoriten</span>}
          </div>
        </div>
        <div className="cat-hero-actions">
          <Link className="btn primary" to={`/suche?kat=${TYPE_SEARCH[type]}`}>
            <Icon name="plus" size={15} /> {MEDIA_TYPE_LABEL[type]} hinzufügen
          </Link>
          {type === 'film' && (
            <button
              className="btn"
              title="Eigene Reihe zusammenstellen – z. B. „James Bond – Daniel Craig“"
              onClick={() => {
                const name = safePrompt('Name der neuen Filmreihe (z. B. „James Bond – Daniel Craig“):', '')
                if (!name?.trim()) return
                const id = createCustomCollection(name.trim())
                push(`Filmreihe „${name.trim()}“ angelegt – füge jetzt über „Hinzufügen“ die Filme dazu`, true)
                navigate(`/werk/${id}`)
              }}
            >
              <Icon name="layers" size={15} /> Eigene Filmreihe
            </button>
          )}
          {type === 'spiel' && (
            <button
              className="btn"
              title="Eine ganze Spielereihe als einen Eintrag – z. B. „FIFA / EA Sports FC“. Bekannte Reihen findest du auch über die Suche."
              onClick={() => {
                const name = safePrompt('Name der Spielereihe (z. B. „FIFA / EA Sports FC“):', '')
                if (!name?.trim()) return
                const id = createCustomCollection(name.trim(), undefined, 'spiel')
                push(`Spielereihe „${name.trim()}“ angelegt – Status und Bewertung setzt du direkt dort`, true)
                navigate(`/werk/${id}`)
              }}
            >
              <Icon name="layers" size={15} /> Eigene Spielereihe
            </button>
          )}
          {type === 'buch' && (
            <button
              className="btn"
              title="Eine Buchreihe als einen Eintrag – bekannte Reihen (z. B. Harry Potter) findest du auch über die Suche"
              onClick={() => {
                const name = safePrompt('Name der Buchreihe (z. B. „Die Tribute von Panem“):', '')
                if (!name?.trim()) return
                const id = createCustomCollection(name.trim(), undefined, 'buch')
                push(`Buchreihe „${name.trim()}“ angelegt – füge jetzt über „Hinzufügen“ die Bücher dazu`, true)
                navigate(`/werk/${id}`)
              }}
            >
              <Icon name="layers" size={15} /> Eigene Buchreihe
            </button>
          )}
          {READ_SERIES_TYPES.includes(type) && (
            <button
              className="btn"
              title={`Mehrere Teile als einen Eintrag – Fortsetzungen und Ableger findest du auch auf der Seite eines ${MEDIA_TYPE_LABEL[type]} („${seriesKindLabel(type)} zusammenstellen“)`}
              onClick={() => {
                const kind = seriesKindLabel(type)
                const name = safePrompt(`Name der ${kind} (z. B. „Tokyo Ghoul“):`, '')
                if (!name?.trim()) return
                const id = createCustomCollection(name.trim(), undefined, type as 'manga' | 'lightnovel' | 'webnovel' | 'comic')
                push(`${kind} „${name.trim()}“ angelegt – füge jetzt über „Hinzufügen“ die Teile dazu`, true)
                navigate(`/werk/${id}`)
              }}
            >
              <Icon name="layers" size={15} /> Eigene {seriesKindLabel(type)}
            </button>
          )}
        </div>
      </div>

      {all.length === 0 ? (
        <Empty title={`Noch keine ${plural} in deiner Bibliothek`}>
          Über „{MEDIA_TYPE_LABEL[type]} hinzufügen“ findest du dein erstes Werk.
        </Empty>
      ) : (
        <>
          <input
            className="input"
            style={{ marginBottom: 12 }}
            placeholder={`In deinen ${plural} suchen …`}
            value={q}
            onChange={(e) => setParam('q', e.target.value || null)}
          />

          <div className="row" style={{ marginBottom: 12 }}>
            <button className={`chip${!status ? ' on' : ''}`} onClick={() => setParam('status', null)}>
              Alle <span className="chip-count">{stats.total}</span>
            </button>
            {(Object.keys(STATUS_LABEL) as EntryStatus[])
              .filter((st) => statusCount(st) > 0 || status === st)
              .map((st) => (
                <button
                  key={st}
                  className={`chip${status === st ? ' on' : ''}`}
                  onClick={() => setParam('status', status === st ? null : st)}
                >
                  {STATUS_LABEL[st]} <span className="chip-count">{statusCount(st)}</span>
                </button>
              ))}
            <button className={`chip${fav ? ' on' : ''}`} onClick={() => setParam('fav', fav ? null : '1')}>
              <Icon name="star" size={12} /> Favoriten
            </button>
          </div>

          <div className="row" style={{ marginBottom: 12 }}>
            <YearFilter value={years} onChange={(r) => setParam('jahr', rangeKey(r) || null)} />
          </div>

          <div className="card flat toolbar">
            <label className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <span className="faint">Sortieren</span>
              <select
                className="select"
                style={{ width: 'auto' }}
                value={prefs.sort}
                onChange={(e) => setPrefs({ sort: e.target.value as LibrarySort })}
              >
                {(Object.keys(SORT_LABEL) as LibrarySort[]).map((x) => (
                  <option key={x} value={x}>{SORT_LABEL[x]}</option>
                ))}
              </select>
            </label>
            <label className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <span className="faint">Bewertung</span>
              <select
                className="select"
                style={{ width: 'auto' }}
                value={minRating ?? ''}
                onChange={(e) => setParam('ab', e.target.value || null)}
              >
                <option value="">Alle</option>
                <option value="9">ab 9</option>
                <option value="8">ab 8</option>
                <option value="7">ab 7</option>
                <option value="6">ab 6</option>
                <option value="0">Noch unbewertet</option>
              </select>
            </label>
            {genres.length > 0 && (
              <label className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                <span className="faint">Genre</span>
                <select
                  className="select"
                  style={{ width: 'auto' }}
                  value={genre ?? ''}
                  onChange={(e) => setParam('genre', e.target.value || null)}
                >
                  <option value="">Alle</option>
                  {genres.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </label>
            )}
            <div className="row" style={{ gap: 4, marginLeft: 'auto', flexWrap: 'nowrap' }}>
              <button className={`chip${view === 'galerie' ? ' on' : ''}`} onClick={() => setView('galerie')}>
                Galerie
              </button>
              <button className={`chip${view === 'liste' ? ' on' : ''}`} onClick={() => setView('liste')}>
                Karten
              </button>
            </div>
          </div>

          {filtersActive && (
            <div className="row between" style={{ margin: '-4px 0 14px' }}>
              <span className="faint">
                {rows.length} von {stats.total} angezeigt
              </span>
              <button className="btn ghost sm" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                Filter zurücksetzen
              </button>
            </div>
          )}

          {rows.length === 0 ? (
            <Empty title="Keine Treffer">Passe Suche oder Filter an.</Empty>
          ) : view === 'galerie' ? (
            <div className="gallery">
              {rows.map((r) => (
                <GalleryTile key={r.entry.workId} {...r} />
              ))}
            </div>
          ) : (
            <div className="grid cards-auto">
              {rows.map(({ entry, work, via }) => (
                <WorkCard key={entry.workId} work={work} entry={entry} via={via} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  )
}
