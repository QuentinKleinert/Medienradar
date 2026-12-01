// Bibliothek (F01): Filtern nach Medientyp, Genre, Status, Bewertung und
// Favoriten; sortieren (Bewertung, A–Z, Jahr …); wahlweise nach Kategorie
// gruppiert mit Überschriften (Anime, Serien, Filme …) und als Karten- oder
// Cover-Ansicht. Die gewählte Ansicht merkt sich die App.

import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Stickers } from '../components/BadgeTile'
import StatusSectionsEditor from '../components/StatusSectionsEditor'
import WorkCard from '../components/WorkCard'
import YearFilter from '../components/YearFilter'
import { parseRange, rangeKey } from '../lib/years'
import { SECTION_DEFS, sectionPrefOf, type SectionPref, type SectionStatus } from '../lib/statusSections'
import { Cover, Empty, Icon } from '../components/ui'
import {
  CATEGORY_ORDER,
  countByType,
  filterRows,
  genresByCount,
  isPlannedRow,
  SORT_LABEL,
  sortRows,
  STATUS_CLS,
  TYPE_SLUG,
  viaText,
  type Row,
} from '../lib/libraryView'
import { typePlural } from '../lib/sharing'
import { useStore, useToasts } from '../lib/store'
import type { EntryStatus, LibrarySort, MediaType } from '../lib/types'
import { STATUS_LABEL } from '../lib/types'
import { formatRating, isSubEntry, plannedParts, safePrompt, scopeLabel, shelfType, waitingReason } from '../lib/utils'

function PosterTile({ entry, work, via, note }: Row & { note?: { text: string; cls: string } }) {
  const scope = scopeLabel(work, entry)
  return (
    <Link to={`/werk/${work.id}`} className="poster" data-work-id={work.id} style={{ color: 'inherit', textDecoration: 'none' }}>
      <Cover title={work.title} image={work.image} size="lg" />
      <span className="poster-title clamp-2">
        {entry.favorite && <span style={{ color: 'var(--amber)' }}>★ </span>}
        {work.title}
        <Stickers workId={work.id} />
      </span>
      <span className="row" style={{ gap: 4 }}>
        <span className={`badge ${STATUS_CLS[entry.status]}`}>{STATUS_LABEL[entry.status]}</span>
        {entry.rating != null && <span className="badge amber">★ {formatRating(entry.rating)}{entry.ratingAuto ? ' Ø' : ''}</span>}
      </span>
      {/* Über Verknüpftes gefunden: Suche „Neagley“ → Reacher */}
      {via && <span className="via-note clamp-2">{viaText(via)}</span>}
      {/* Unter „Geplant“ / „Warten“: was geplant ist bzw. worauf du wartest */}
      {note && <span className={`${note.cls} clamp-2`} title={note.text}>{note.text}</span>}
      {scope && <span className="faint" style={{ lineHeight: 1.3 }}>{scope}</span>}
    </Link>
  )
}

export default function Library() {
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const universes = useStore((s) => s.universes)
  const savedFilters = useStore((s) => s.savedFilters)
  const saveFilter = useStore((s) => s.saveFilter)
  const removeSavedFilter = useStore((s) => s.removeSavedFilter)
  const prefs = useStore((s) => s.libraryPrefs)
  const setPrefs = useStore((s) => s.setLibraryPrefs)
  const push = useToasts((s) => s.push)
  const [params, setParams] = useSearchParams()

  const q = params.get('q') ?? ''
  // Mehrere Kategorien gleichzeitig möglich: ?typ=anime,film
  const types = (params.get('typ') ?? '').split(',').filter(Boolean) as MediaType[]
  const type = types.length === 1 ? types[0]! : null
  const status = params.get('status') as EntryStatus | null
  const genre = params.get('genre')
  const fav = params.get('fav') === '1'
  const warten = params.get('warten') === '1'
  const minRating = params.get('ab') // '9' … '6' oder '0' = unbewertet
  // Erscheinungsjahr: ?jahr=2015, ?jahr=2010-2019, ?jahr=-1979
  const yearKey = params.get('jahr') ?? ''
  const years = useMemo(() => parseRange(yearKey), [yearKey])

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value === null || value === '') next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  // Genres der gewählten Kategorien (bzw. aller)
  const allGenres = useMemo(
    () => genresByCount(filterRows(entries, works, { types })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, works, types.join(',')],
  )

  const typeCounts = useMemo(() => countByType(entries, works), [entries, works])

  function toggleType(t: MediaType) {
    const next = types.includes(t) ? types.filter((x) => x !== t) : [...types, t]
    setParam('typ', next.length ? CATEGORY_ORDER.filter((x) => next.includes(x)).join(',') : null)
  }

  // „Geplant“ zeigt auch Werke mit geplanter Staffel, geplantem Film/Buch der
  // Reihe oder eigenem Vorhaben (abschaltbar)
  const withParts = prefs.plannedParts !== false
  const filtered = useMemo(
    () =>
      sortRows(
        filterRows(entries, works, { q, types, status, genre, fav, warten, minRating, plannedParts: withParts, years }, universes),
        prefs.sort,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, works, universes, q, types.join(','), status, genre, fav, warten, minRating, prefs.sort, withParts, yearKey],
  )
  // Davon nur teilweise geplant (für den Hinweis beim Filter „Geplant“)
  const partlyPlanned = status === 'geplant' ? filtered.filter((r) => r.entry.status !== 'geplant').length : 0

  // Anzahl ohne untergeordnete Ableger (die stehen unter ihrer Serie)
  const topLevelCount = useMemo(
    () => Object.values(entries).filter((e) => !isSubEntry(e, entries)).length,
    [entries],
  )

  // Gruppierung nach Kategorie – nur sinnvoll, wenn nicht genau ein Typ gewählt ist
  const grouped = prefs.grouped && !type

  // Eigene Abschnitte je Status (nur ohne Status-Filter – sonst doppelt gemoppelt)
  const sectionPref = (st: SectionStatus): SectionPref => sectionPrefOf(prefs.statusSections, st, prefs.activeTop)
  const sectionsOn = grouped && !status && !warten
  const enabled = SECTION_DEFS.filter((d) => sectionsOn && sectionPref(d.status).mode !== 'aus')
  const sectioned = new Set(enabled.map((d) => d.status))

  // Worauf gewartet wird (eigener Wartegrund oder Neues angekündigt)
  const waitingOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of filtered) {
      const w = waitingReason(r.work, r.entry)
      if (w) m.set(r.entry.workId, w)
    }
    return m
  }, [filtered])
  const waitOn = sectioned.has('warten')

  // Gehört eine Zeile in diesen Abschnitt? Ist „Warten“ an, steht Wartendes nur dort
  function inSection(st: SectionStatus, r: Row): boolean {
    const waiting = waitingOf.has(r.entry.workId)
    if (st === 'warten') return waiting
    if (waitOn && waiting) return false
    if (st === 'geplant') return isPlannedRow(r, entries, works, withParts)
    return r.entry.status === st
  }

  const groups = useMemo(() => {
    if (!grouped) return []
    // Auf Wunsch stehen Titel aus den Status-Abschnitten nicht noch einmal in der Kategorie
    // (teilweise Geplantes bleibt – das Werk selbst hat ja einen anderen Status)
    const rest = prefs.statusOnlyThere
      ? filtered.filter(
          (r) => !enabled.some((d) => (d.status === 'warten' ? waitingOf.has(r.entry.workId) : r.entry.status === d.status)),
        )
      : filtered
    return CATEGORY_ORDER.map((t) => ({
      type: t,
      rows: rest.filter((r) => shelfType(r.work, r.entry) === t),
    })).filter((g) => g.rows.length > 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grouped, filtered, waitingOf, prefs.statusOnlyThere, [...sectioned].join(',')])
  const [sectionsOpen, setSectionsOpen] = useState(false)

  // Abschnitt(e) eines Status: ein Block oder je Kategorie
  function renderSection(d: (typeof SECTION_DEFS)[number]) {
    const rows = filtered.filter((r) => inSection(d.status, r))
    if (!rows.length) return []
    const head = (label: string, n: number) => (
      <div className="row between" style={{ marginBottom: 12 }}>
        <h2>
          <span className={`active-dot ${d.dot}`} aria-hidden /> {label}{' '}
          <span className="faint" style={{ fontWeight: 500 }}>· {n}</span>
        </h2>
      </div>
    )
    if (sectionPref(d.status).mode === 'zusammen') {
      return [
        <section key={d.status} className="active-top" style={{ marginBottom: 26 }}>
          {head(d.title, rows.length)}
          {renderRows(rows, d.status)}
        </section>,
      ]
    }
    return CATEGORY_ORDER.map((t) => ({ t, rows: rows.filter((r) => shelfType(r.work, r.entry) === t) }))
      .filter((g) => g.rows.length)
      .map((g) => (
        <section key={`${d.status}-${g.t}`} className="active-top" style={{ marginBottom: 26 }}>
          {head(`${d.short} · ${typePlural(g.t)}`, g.rows.length)}
          {renderRows(g.rows, d.status)}
        </section>
      ))
  }

  const activeFilterCount = [types.length ? 'typ' : null, status, genre, fav || null, warten || null, minRating, yearKey || null].filter(Boolean).length

  // In „Geplant“ zeigt die Cover-Ansicht, was geplant ist (z. B. „Staffel 4
  // geplant“) – sonst wäre unklar, warum ein abgeschlossenes Werk dort steht;
  // in „Warten“, worauf du wartest
  function renderRows(rows: Row[], context?: SectionStatus | null) {
    const noteOf = (r: Row) => {
      if (context === 'warten') {
        const w = waitingReason(r.work, r.entry)
        return w ? { text: w, cls: 'poster-wait' } : undefined
      }
      if (context !== 'geplant' || r.entry.status === 'geplant') return undefined
      const text = plannedParts(r.work, r.entry, entries, works).map((p) => p.badge).join(' · ')
      return text ? { text, cls: 'poster-plan' } : undefined
    }
    return prefs.view === 'cover' ? (
      <div className="poster-grid">
        {rows.map((r) => (
          <PosterTile key={r.entry.workId} {...r} note={noteOf(r)} />
        ))}
      </div>
    ) : (
      <div className="grid cards-auto">
        {rows.map(({ entry, work, via }) => (
          <WorkCard key={entry.workId} work={work} entry={entry} via={via} />
        ))}
      </div>
    )
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Bibliothek</h1>
          <p className="sub">
            {topLevelCount} {topLevelCount === 1 ? 'Werk' : 'Werke'}
            {filtered.length !== topLevelCount && ` · ${filtered.length} angezeigt`}
          </p>
        </div>
        <span className="row" style={{ gap: 8 }}>
          <Link className="btn" to="/import" title="Listen aus Notizen, Dateien oder anderen Diensten übernehmen">
            <Icon name="upload" size={15} /> Importieren
          </Link>
          <Link className="btn primary" to="/suche">
            <Icon name="search" size={15} /> Werk suchen
          </Link>
        </span>
      </div>

      <input
        className="input"
        style={{ marginBottom: 14 }}
        placeholder="In der Bibliothek suchen: Titel, Alternativtitel, Person, Reihe, Tag …"
        value={q}
        onChange={(e) => setParam('q', e.target.value || null)}
      />

      <div className="row" style={{ marginBottom: 10 }}>
        <span className="faint" style={{ width: 70 }}>Kategorie</span>
        <button className={`chip${!types.length ? ' on' : ''}`} onClick={() => setParam('typ', null)}>Alle</button>
        {CATEGORY_ORDER.map((t) => (
          <button
            key={t}
            className={`chip${types.includes(t) ? ' on' : ''}${typeCounts[t] ? '' : ' is-empty'}`}
            onClick={() => toggleType(t)}
            title={typeCounts[t] ? `${typeCounts[t]} in deiner Bibliothek – mehrere Kategorien gleichzeitig wählbar` : 'Noch nichts eingetragen'}
          >
            {typePlural(t)}
            {typeCounts[t] ? <span className="chip-count">{typeCounts[t]}</span> : null}
          </button>
        ))}
        {type && (
          <Link className="btn sm primary" to={`/bibliothek/${TYPE_SLUG[type]}`} style={{ marginLeft: 'auto' }}>
            {typePlural(type)}-Seite öffnen <Icon name="arrowRight" size={13} />
          </Link>
        )}
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="faint" style={{ width: 70 }}>Status</span>
        <button className={`chip${!status && !warten ? ' on' : ''}`} onClick={() => { const n = new URLSearchParams(params); n.delete('status'); n.delete('warten'); setParams(n, { replace: true }) }}>Alle</button>
        {(Object.keys(STATUS_LABEL) as EntryStatus[]).map((s) => (
          <button key={s} className={`chip${status === s ? ' on' : ''}`} onClick={() => setParam('status', status === s ? null : s)}>
            {STATUS_LABEL[s]}
          </button>
        ))}
        <button
          className={`chip${warten ? ' on' : ''}`}
          onClick={() => setParam('warten', warten ? null : '1')}
          title="Eigener Wartegrund – oder alles gesehen und Neues ist angekündigt"
        >
          <Icon name="clock" size={12} /> Warten
        </button>
        <button className={`chip${fav ? ' on' : ''}`} onClick={() => setParam('fav', fav ? null : '1')}>
          <Icon name="star" size={12} /> Favoriten
        </button>
      </div>
      {status === 'geplant' && (partlyPlanned > 0 || !withParts) && (
        <p className="faint planned-note">
          {withParts
            ? `Inklusive ${partlyPlanned} ${partlyPlanned === 1 ? 'Werk' : 'Werken'}, in denen du einen Teil geplant hast (Staffel, Film, Buch oder Vorhaben).`
            : 'Nur ganz geplante Werke.'}{' '}
          <button className="link-btn" onClick={() => setPrefs({ plannedParts: !withParts })}>
            {withParts ? 'Nur ganz geplante zeigen' : 'Auch geplante Teile zeigen'}
          </button>
        </p>
      )}
      {allGenres.length > 0 && (
        <div className="row" style={{ marginBottom: 14 }}>
          <span className="faint" style={{ width: 70 }}>Genre</span>
          {allGenres.slice(0, 18).map((g) => (
            <button key={g} className={`chip${genre === g ? ' on' : ''}`} onClick={() => setParam('genre', genre === g ? null : g)}>
              {g}
            </button>
          ))}
          {allGenres.length > 18 && (
            <select
              className="select"
              style={{ width: 'auto', padding: '4px 28px 4px 10px', fontSize: 12.5 }}
              value={genre && !allGenres.slice(0, 18).includes(genre) ? genre : ''}
              onChange={(e) => setParam('genre', e.target.value || null)}
              aria-label="Weitere Genres"
            >
              <option value="">Weitere …</option>
              {allGenres.slice(18).map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          )}
        </div>
      )}

      <div className="row" style={{ marginBottom: 14, alignItems: 'flex-start' }}>
        <span className="faint" style={{ width: 70, paddingTop: 6 }}>Jahr</span>
        <YearFilter value={years} onChange={(r) => setParam('jahr', rangeKey(r) || null)} />
      </div>

      {/* Ansicht: Sortierung, Bewertung, Gruppierung, Karten/Cover */}
      <div className="card flat toolbar">
        <label className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <span className="faint">Sortieren</span>
          <select
            className="select"
            style={{ width: 'auto' }}
            value={prefs.sort}
            onChange={(e) => setPrefs({ sort: e.target.value as LibrarySort })}
          >
            {(Object.keys(SORT_LABEL) as LibrarySort[]).map((s) => (
              <option key={s} value={s}>{SORT_LABEL[s]}</option>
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
        <label className="row" style={{ gap: 8, flexWrap: 'nowrap', cursor: 'pointer' }} title="Mit Überschriften je Kategorie: Anime, Serien, Filme …">
          <span className="switch">
            <input type="checkbox" checked={prefs.grouped} onChange={(e) => setPrefs({ grouped: e.target.checked })} />
            <span className="track" />
          </span>
          <span style={{ fontSize: 13.5 }}>Nach Kategorie gruppieren</span>
        </label>
        {/* Eigene Abschnitte für Aktiv / Geplant / Pausiert */}
        {prefs.grouped && !type && (
          <button
            className={`chip sm${enabled.length ? ' on' : ''}`}
            onClick={() => setSectionsOpen((v) => !v)}
            aria-expanded={sectionsOpen}
            title="Aktive, wartende, pausierte, geplante oder abgebrochene Titel als eigene Abschnitte zeigen"
          >
            {sectionsOpen ? '▾' : '▸'} Abschnitte nach Status
            {enabled.length ? `: ${enabled.map((d) => `${d.short} ${sectionPref(d.status).pos}`).join(', ')}` : ''}
          </button>
        )}
        <div className="row" style={{ gap: 4, marginLeft: 'auto', flexWrap: 'nowrap' }}>
          <button className={`chip${prefs.view === 'karten' ? ' on' : ''}`} onClick={() => setPrefs({ view: 'karten' })}>
            Karten
          </button>
          <button className={`chip${prefs.view === 'cover' ? ' on' : ''}`} onClick={() => setPrefs({ view: 'cover' })}>
            Cover
          </button>
        </div>
        {/* Einstellungen: je Status aus / zusammen / je Kategorie, oben / unten */}
        {sectionsOpen && prefs.grouped && !type && (
          <StatusSectionsEditor
            prefs={prefs.statusSections}
            legacyActiveTop={prefs.activeTop}
            onChange={(next) => setPrefs({ statusSections: next, activeTop: undefined })}
            onlyThere={!!prefs.statusOnlyThere}
            onOnlyThere={(v) => setPrefs({ statusOnlyThere: v })}
          >
            <label className="row" style={{ gap: 10, cursor: 'pointer', flexWrap: 'nowrap' }}>
              <span className="switch">
                <input type="checkbox" checked={withParts} onChange={(e) => setPrefs({ plannedParts: e.target.checked })} />
                <span className="track" />
              </span>
              <span style={{ fontSize: 13 }}>
                „Geplant“ zeigt auch Werke mit geplanter Staffel, geplantem Film oder Buch der Reihe und Vorhaben
              </span>
            </label>
          </StatusSectionsEditor>
        )}
      </div>

      {/* Gespeicherte Ansichten */}
      {(savedFilters.length > 0 || activeFilterCount > 0) && (
        <div className="row" style={{ marginBottom: 18 }}>
          {savedFilters.map((f) => (
            <span key={f.id} className="chip" style={{ paddingRight: 6 }}>
              <button
                style={{ all: 'unset', cursor: 'pointer' }}
                onClick={() => setParams(new URLSearchParams(f.params), { replace: true })}
              >
                {f.name}
              </button>
              <button
                style={{ all: 'unset', cursor: 'pointer', display: 'inline-flex' }}
                aria-label={`Ansicht ${f.name} löschen`}
                onClick={() => removeSavedFilter(f.id)}
              >
                <Icon name="x" size={11} />
              </button>
            </span>
          ))}
          {activeFilterCount > 0 && (
            <>
              <button
                className="btn ghost sm"
                onClick={() => {
                  const name = safePrompt('Name für diese Ansicht (z. B. „Aktive Fantasy-Anime“):')
                  if (name) {
                    saveFilter(name, params.toString())
                    push(`Ansicht „${name}“ gespeichert`)
                  }
                }}
              >
                <Icon name="plus" size={13} /> Ansicht speichern
              </button>
              <button className="btn ghost sm" onClick={() => setParams(new URLSearchParams(q ? { q } : {}), { replace: true })}>
                Filter zurücksetzen
              </button>
            </>
          )}
        </div>
      )}

      {grouped
        ? [
            ...enabled.filter((d) => sectionPref(d.status).pos === 'oben').flatMap(renderSection),
            ...groups.map((g) => (
            <section key={g.type} style={{ marginBottom: 26 }}>
              <div className="row between" style={{ marginBottom: 12 }}>
                <h2>
                  {typePlural(g.type)} <span className="faint" style={{ fontWeight: 500 }}>· {g.rows.length}</span>
                </h2>
                <Link className="btn ghost sm" to={`/bibliothek/${TYPE_SLUG[g.type]}`} title={`Eigene Seite nur für ${typePlural(g.type)}`}>
                  Nur {typePlural(g.type)} →
                </Link>
              </div>
              {renderRows(g.rows, warten ? 'warten' : status === 'geplant' ? 'geplant' : null)}
            </section>
          )),
            ...enabled.filter((d) => sectionPref(d.status).pos === 'unten').flatMap(renderSection),
          ]
        : renderRows(filtered, warten ? 'warten' : status === 'geplant' ? 'geplant' : null)}

      {filtered.length === 0 && (
        <Empty title={Object.keys(entries).length === 0 ? 'Deine Bibliothek ist noch leer' : 'Keine Treffer'}>
          {Object.keys(entries).length === 0
            ? 'Such dein erstes Werk und merke es dir.'
            : 'Passe Filter oder Suche an.'}
        </Empty>
      )}
    </>
  )
}
