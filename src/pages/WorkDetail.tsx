// Detailseite (F01/F02 + F13): Beschreibung, Beteiligte, Fortschritt,
// Veröffentlichungen, Quellen; Wiedereinstiegskarte, Abschlussziel,
// Besitz, Tagebuch und Sichtbarkeit.

import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { fetchJikanEpisodes } from '../lib/api/jikan'
import { fetchShowWithEpisodes, searchShows } from '../lib/api/tvmaze'
import { subForWork } from '../lib/newsfeed'
import { expandWorkToSeries, hasSeasonMarker, parentSeriesOf } from '../lib/series'
import { autoSplitExtras } from '../lib/extraParts'
import { backLabel, canGoBack } from '../lib/nav'
import { REVIEW_MAX } from '../lib/sharing'
import BadgeGive from '../components/BadgeGive'
import { AttachedExtraStatus, ExtrasCard, FilmSeriesOffer, MangaSeriesOffer, PartOfSeries, SubEntriesCard, UniverseCard } from '../components/SeriesExtras'
import TitlePicker from '../components/TitlePicker'
import RoutesEditor from '../components/RoutesEditor'
import { HintRows } from '../components/HintsPopover'
import { allHints, CATEGORY_ORDER } from '../lib/libraryView'
import { useStore, useToasts } from '../lib/store'
import type { ChecklistItem, DiaryEntry, EntryStatus, Episode, MediaType } from '../lib/types'
import { MEDIA_TYPE_LABEL, STATUS_LABEL } from '../lib/types'
import {
  approxUnit,
  episodeLabel,
  estimatedMinutes,
  formatDate,
  formatDateTime,
  formatMinutes,
  formatRating,
  isCoveredSpecial,
  isSourceSpecial,
  normTitle,
  scopedEpisodes,
  announcedSeasons,
  announcementLabel,
  inScope,
  progressEpisodes,
  releasedSeasons,
  scopeInfo,
  scopeLabel,
  seasonRangeLabel,
  seasonSummaries,
  specialsCount,
  todayISO,
  uid,
  waitOverdue,
  waitPresets,
  extraUnits,
  seasonAverage,
  autoRating,
  canAutoRate,
  doneWord,
  openPlannedSeasons,
  seasonDone,
  seriesKindLabel,
  seriesPartsNoun,
} from '../lib/utils'
import {
  Cover,
  DemoBadge,
  Empty,
  Icon,
  RatingInput,
  ReleaseBadge,
  SpoilerText,
  StatusBadge,
  Switch,
  TypeBadge,
} from '../components/ui'

type Tab = 'ueberblick' | 'fortschritt' | 'wiedereinstieg' | 'ziel' | 'tagebuch'

export default function WorkDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const work = useStore((s) => (id ? s.works[id] : undefined))
  const entry = useStore((s) => (id ? s.entries[id] : undefined))
  // Als Extra an eine Serie aus der Bibliothek gehängt (z. B. Dark Wolf unter
  // The Terminal List)? Dann gelten Planen und Abhaken dort – keine eigene Kachel
  const extraParentId = useStore((s) => {
    if (!id || s.entries[id]) return undefined
    const p = parentSeriesOf(id, s.works)
    return p && s.entries[p.id] ? p.id : undefined
  })
  const updateEntry = useStore((s) => s.updateEntry)
  const addToLibrary = useStore((s) => s.addToLibrary)
  const removeEntry = useStore((s) => s.removeEntry)
  const toggleEpisode = useStore((s) => s.toggleEpisode)
  const setSeasonSeen = useStore((s) => s.setSeasonSeen)
  const spoilerProfile = useStore((s) => s.spoilerProfile)
  const push = useToasts((s) => s.push)
  const [tab, setTab] = useState<Tab>('ueberblick')

  // Zur Sternbewertung (Überblick → Persönliches) scrollen und kurz hervorheben
  function jumpToRating() {
    setTab('ueberblick')
    setTimeout(() => {
      const el = document.getElementById('meine-bewertung')
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      // Falls der Browser die Animation auslässt: direkt hinspringen
      setTimeout(() => {
        const r = el.getBoundingClientRect()
        if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center' })
      }, 700)
      el.classList.remove('just-viewed')
      void el.offsetWidth
      el.classList.add('just-viewed')
      setTimeout(() => el.classList.remove('just-viewed'), 2600)
    }, 120)
  }
  // Anderes Werk geöffnet → wieder beim Überblick beginnen
  useEffect(() => setTab('ueberblick'), [id])

  if (!work) {
    return <Empty title="Werk nicht gefunden">Vielleicht wurde es entfernt.</Empty>
  }

  const estMin = entry ? estimatedMinutes(work, entry) : 0

  return (
    <>
      {/* Zurück dorthin, woher du kamst – mit der alten Scroll-Position */}
      <button
        className="btn ghost sm"
        style={{ marginBottom: 14 }}
        onClick={() => (canGoBack(pathname) ? navigate(-1) : navigate('/bibliothek'))}
      >
        ← {backLabel(pathname)}
      </button>
      <div style={{ display: 'flex', gap: 22, marginBottom: 22, flexWrap: 'wrap' }}>
        <Cover title={work.title} image={work.image} size="lg" />
        <div style={{ flex: 1, minWidth: 260 }}>
          <div className="row" style={{ gap: 8 }}>
            <TypeBadge type={work.type} />
            {entry?.category && entry.category !== work.type && (
              <span className="badge outline" title="Steht in deiner Bibliothek unter dieser Kategorie">
                unter {MEDIA_TYPE_LABEL[entry.category]} einsortiert
              </span>
            )}
            {work.isCollection && (
              <span className="badge accent">
                <Icon name="layers" size={11} /> {seriesKindLabel(work.type)}
              </span>
            )}
            {work.year && <span className="faint">{work.year}</span>}
            {/* Neue Staffel angekündigt sagt mehr als „Pausiert“ (Pause zwischen Staffeln) */}
            {announcementLabel(announcedSeasons(work)) ? (
              <span className="badge amber">{announcementLabel(announcedSeasons(work))}</span>
            ) : (
              <ReleaseBadge status={work.releaseStatus} />
            )}
            <DemoBadge show={work.isDemo} />
          </div>
          <h1 style={{ marginTop: 8 }}>{work.title}</h1>
          <TitlePicker work={work} />
          {work.seriesName && (
            <p className="muted" style={{ marginTop: 2 }}>Reihe: {work.seriesName}</p>
          )}
          <div className="row" style={{ marginTop: 8, gap: 6 }}>
            {work.genres.map((g) => (
              <Link key={g} to={`/bibliothek?genre=${encodeURIComponent(g)}`} className="badge outline">
                {g}
              </Link>
            ))}
          </div>

          {entry ? (
            <div className="row" style={{ marginTop: 14, gap: 10 }}>
              <select
                className="select"
                style={{ width: 'auto' }}
                value={entry.status}
                onChange={(e) =>
                  updateEntry(work.id, { status: e.target.value as EntryStatus }, 'Status geändert')
                }
              >
                {Object.entries(STATUS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <button
                className={`btn sm${entry.favorite ? ' primary' : ''}`}
                onClick={() => updateEntry(work.id, { favorite: !entry.favorite })}
              >
                <Icon name="star" size={14} /> {entry.favorite ? 'Favorit' : 'Als Favorit'}
              </button>
              <BadgeGive work={work} />
              <button
                className="btn sm danger"
                onClick={() => {
                  removeEntry(work.id)
                  push(`„${work.title}“ in den Papierkorb gelegt`, true)
                  navigate('/bibliothek')
                }}
              >
                <Icon name="trash" size={14} /> Entfernen
              </button>
            </div>
          ) : extraParentId ? (
            <AttachedExtraStatus workId={work.id} seriesId={extraParentId} />
          ) : (
            <div className="row" style={{ marginTop: 14 }}>
              <button
                className="btn primary"
                onClick={() => {
                  addToLibrary(work, 'geplant')
                  push(`„${work.title}“ als geplant gemerkt`, true)
                }}
              >
                <Icon name="plus" size={15} /> Als geplant merken
              </button>
              <button
                className="btn"
                onClick={() => {
                  addToLibrary(work, 'aktiv')
                  push(`„${work.title}“ ist jetzt aktiv`, true)
                }}
              >
                Direkt aktiv
              </button>
              {/* Schon durch: als abgeschlossen eintragen, alle erschienenen Folgen abgehakt */}
              <button
                className="btn"
                onClick={() => {
                  addToLibrary(work, 'abgeschlossen')
                  const e = useStore.getState().entries[work.id]
                  const n = e?.episodesSeen.length ?? 0
                  push(
                    `„${work.title}“ als ${doneWord(work.type)} eingetragen` +
                      (n ? ` – alle ${n} Folgen abgehakt` : e?.seenAllPending ? ' – Folgen werden abgehakt, sobald sie geladen sind' : ''),
                    true,
                  )
                }}
              >
                <Icon name="check" size={15} /> Schon {doneWord(work.type)}
              </button>
              <span className="faint">Noch nicht in deiner Bibliothek</span>
            </div>
          )}

          {entry && (
            <div className="row" style={{ marginTop: 12, gap: 14 }}>
              <StatusBadge status={entry.status} waitReason={entry.waitReason} waitUntil={entry.waitUntil} priority={entry.priority} />
              {/* Antippen → zu den Sternen springen (praktisch am Handy) */}
              <button
                type="button"
                className={`badge ${entry.rating != null ? 'amber' : 'outline'} rating-jump`}
                title={entry.ratingAuto ? 'Durchschnitt deiner Einzelbewertungen – zu den Bewertungen' : 'Zur Bewertung springen'}
                onClick={jumpToRating}
              >
                {entry.rating != null
                  ? `★ ${formatRating(entry.rating)}/10${entry.ratingAuto ? ' (Ø)' : ''}`
                  : '☆ Bewerten'}
              </button>
              {estMin > 0 && (
                <span className="faint" title="Aus Laufzeiten berechnet – keine erfasste Nutzungszeit">
                  ≈ {formatMinutes(estMin)} gesehen (Schätzung)
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {entry && (
        <div className="tabs">
          {(
            [
              ['ueberblick', 'Überblick'],
              ['fortschritt', 'Fortschritt'],
              ['wiedereinstieg', 'Wiedereinstieg'],
              ['ziel', 'Ziele & Checkliste'],
              ['tagebuch', 'Tagebuch'],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button key={t} className={`tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
              {label}
            </button>
          ))}
        </div>
      )}

      {(!entry || tab === 'ueberblick') && (
        <Overview workId={work.id} />
      )}
      {entry && tab === 'fortschritt' && <Progress workId={work.id} />}
      {entry && tab === 'wiedereinstieg' && <Reentry workId={work.id} />}
      {entry && tab === 'ziel' && <CompletionGoal workId={work.id} />}
      {entry && tab === 'tagebuch' && <Diary workId={work.id} />}
    </>
  )
}

// ─── Einzelbewertungen (Staffeln, OVAs, Filme in der Serie) ───────────────

function DetailRatingsCard({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const entry = useStore((s) => s.entries[workId])!
  const updateEntry = useStore((s) => s.updateEntry)
  if (work.type !== 'serie' && work.type !== 'anime') return null
  const released = releasedSeasons(work)
  // Staffeln, die zu deinem Umfang gehören – und alle schon bewerteten
  const seasons = [
    ...new Set([
      ...released.filter((n) => inScope(work, entry, n)),
      ...Object.keys(entry.seasonRatings ?? {}).map(Number),
    ]),
  ].sort((a, b) => a - b)
  const extras = extraUnits(work)
  if (seasons.length < 2 && !extras.length) return null
  const avg = seasonAverage(entry)

  function setSeason(n: number, v: number | undefined) {
    const next = { ...(entry.seasonRatings ?? {}) }
    if (v == null) delete next[String(n)]
    else next[String(n)] = v
    updateEntry(workId, { seasonRatings: Object.keys(next).length ? next : undefined }, v == null ? 'Bewertung gelöscht' : 'Staffel bewertet')
  }
  function setExtra(id: string, v: number | undefined) {
    const next = { ...(entry.extraRatings ?? {}) }
    if (v == null) delete next[id]
    else next[id] = v
    updateEntry(workId, { extraRatings: Object.keys(next).length ? next : undefined }, v == null ? 'Bewertung gelöscht' : 'Bewertet')
  }

  return (
    <div className="card">
      <div className="card-title">
        <h3>Einzelbewertungen</h3>
        {avg != null && <span className="badge amber" title="Durchschnitt deiner Staffel-Bewertungen">Ø Staffeln {formatRating(avg)}</span>}
      </div>
      <p className="faint" style={{ marginBottom: 10 }}>
        Optional – die Gesamtbewertung oben bleibt, wie sie ist. Mit × entfernst du eine Einzelbewertung wieder.
      </p>
      <div className="stack detail-ratings" style={{ gap: 6 }}>
        {seasons.map((n) => (
          <div key={`s${n}`} className="detail-rating-row">
            <span className="detail-rating-label">
              Staffel {n}
              {work.seasonNames?.[String(n)] && <span className="faint"> · {work.seasonNames[String(n)]}</span>}
            </span>
            <RatingInput compact value={entry.seasonRatings?.[String(n)]} onChange={(v) => setSeason(n, v)} />
          </div>
        ))}
        {extras.length > 0 && seasons.length > 0 && <div className="detail-rating-sep" />}
        {extras.map((x) => (
          <div key={x.id} className="detail-rating-row">
            <span className="detail-rating-label">
              <span className="detail-rating-kind">{EXTRA_LABEL_SHORT[x.kind ?? 'special'] ?? 'Extra'}</span> {x.title}
            </span>
            <RatingInput compact value={entry.extraRatings?.[x.id]} onChange={(v) => setExtra(x.id, v)} />
          </div>
        ))}
      </div>
    </div>
  )
}

const EXTRA_LABEL_SHORT: Record<string, string> = { film: 'Film', ova: 'OVA', special: 'Special' }

// ─── Auf einen Blick ──────────────────────────────────────────────────────

function AtAGlance({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const entry = useStore((s) => s.entries[workId])!
  const entries = useStore((s) => s.entries)
  const works = useStore((s) => s.works)
  const hints = allHints(work, entry, entries, works)
  if (!hints.length) return null
  return (
    <div className="card">
      <h3 style={{ marginBottom: 4 }}>Auf einen Blick</h3>
      <p className="faint" style={{ marginBottom: 10 }}>
        Alles, was auf der Kachel steht – so sehen es auch Freunde auf deinem Profil und die KI.
      </p>
      <HintRows hints={hints} />
    </div>
  )
}

// ─── Überblick ────────────────────────────────────────────────────────────

function Overview({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const entry = useStore((s) => s.entries[workId])
  const allEntries = useStore((s) => s.entries)
  const updateEntry = useStore((s) => s.updateEntry)
  const spoiler = useStore((s) => s.spoilerProfile)
  const profileShareDetails = useStore((s) => !!s.profile.shareDetails)
  const profileShareLibrary = useStore((s) => !!s.profile.shareLibrary)

  const hideDescription =
    (work.descriptionSpoiler ?? false) ||
    (spoiler.mode === 'streng' && !spoiler.showPlotDetails)

  return (
    <div
      className="grid cols-2 overview-grid"
      style={{ alignItems: 'start', ...(entry ? {} : { gridTemplateColumns: '1fr', maxWidth: 760 }) }}
    >
      <div className="stack" style={{ gap: 14 }}>
        {/* Filmreihe: die Filme stehen ganz oben im Überblick */}
        {work.isCollection && <SubEntriesCard parentId={workId} />}

        {/* Alle Hinweise der Kachel ausgeschrieben (auf der Kachel steht oft nur „+4“) */}
        {entry && <AtAGlance workId={workId} />}

        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Beschreibung</h3>
          {work.description ? (
            <SpoilerText
              isSpoiler={hideDescription}
              note={
                spoiler.mode === 'streng'
                  ? 'Dein Spoilerprofil (streng) verbirgt Beschreibungen – klicken zum Aufdecken'
                  : undefined
              }
            >
              <p className="muted" style={{ fontSize: 14 }}>{work.description}</p>
            </SpoilerText>
          ) : (
            <p className="faint">Keine Beschreibung vorhanden – fehlende Angaben bleiben fehlend.</p>
          )}
        </div>

        {/* Spiele: Original, Remake & Remaster als ein Eintrag */}
        {work.type === 'spiel' && !work.isCollection && entry && !entry.parentWorkId && <SubEntriesCard parentId={workId} />}

        {work.people && work.people.length > 0 && (
          <div className="card">
            <h3 style={{ marginBottom: 10 }}>Beteiligte</h3>
            <div className="stack" style={{ gap: 6 }}>
              {work.people.map((p, i) => (
                <div key={i} className="row between">
                  <span>{p.name}</span>
                  <span className="faint">{p.role}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <FilmSeriesOffer workId={workId} />
        <MangaSeriesOffer workId={workId} />

        {!work.isCollection && <PartOfSeries workId={workId} />}

        <UniverseCard workId={workId} />

        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Quelle & Herkunft</h3>
          <p className="muted">{work.external.attribution ?? 'Keine Angabe'}</p>
          {work.external.url && (
            <p style={{ marginTop: 4 }}>
              <a href={work.external.url} target="_blank" rel="noreferrer">Zur Quelle ↗</a>
            </p>
          )}
          <p className="faint" style={{ marginTop: 6 }}>
            Letzte Prüfung: {work.external.lastChecked ? formatDateTime(work.external.lastChecked) : 'noch nie'}
          </p>
        </div>
      </div>

      {entry && (
        // Auf sehr breiten Bildschirmen werden die zwei Gruppen eigene Spalten
        <div className="stack overview-side" style={{ gap: 14 }}>
          <div className="stack" style={{ gap: 14 }}>
          <div className="card">
            <h3 style={{ marginBottom: 10 }}>Persönliches</h3>
            <div id="meine-bewertung" className="field rating-field" style={{ marginBottom: 12 }}>
              Meine Bewertung (halbe Sterne möglich)
              {entry.ratingAuto ? (
                // Durchschnitt der Einzelbewertungen – nur anzeigen, nicht klickbar
                <div className="auto-rating">
                  <span className="badge amber">
                    {entry.rating != null ? `★ ${formatRating(entry.rating)}` : 'noch nichts einzeln bewertet'}
                  </span>
                  <span className="faint">
                    {(() => {
                      const a = autoRating(work, entry, allEntries)
                      return a.count ? `Durchschnitt aus ${a.count} ${a.count === 1 ? a.what.replace(/n$/, '') : a.what}` : `Bewerte ${a.what === 'Staffeln' ? 'Staffeln' : 'Filme'} einzeln, dann steht hier der Durchschnitt`
                    })()}
                  </span>
                </div>
              ) : (
                <RatingInput
                  value={entry.rating}
                  onChange={(v) => updateEntry(workId, { rating: v })}
                />
              )}
              {canAutoRate(work) && (
                <div style={{ marginTop: 8 }}>
                  <Switch
                    checked={!!entry.ratingAuto}
                    onChange={(on) =>
                      updateEntry(
                        workId,
                        on
                          ? { ratingAuto: true, ratingManual: entry.rating }
                          : { ratingAuto: undefined, rating: entry.ratingManual, ratingManual: undefined },
                        on ? 'Bewertung als Durchschnitt' : 'Eigene Bewertung',
                      )
                    }
                    label="Aus Einzelbewertungen berechnen (Ø)"
                    hint={
                      work.isCollection
                        ? `Gesamtbewertung = Durchschnitt deiner Bewertungen der ${seriesPartsNoun(work.type)}. Aus: wieder deine eigene.`
                        : 'Gesamtbewertung = Durchschnitt deiner Staffel-Bewertungen. Aus: wieder deine eigene.'
                    }
                  />
                </div>
              )}
            </div>
            {/* Bewertungstext: deine Meinung – teilbar über die Details im Profil */}
            <label className="field" style={{ marginBottom: 10 }}>
              Bewertungstext (optional)
              <textarea
                className="textarea review-text"
                placeholder="Was hat dir gefallen, was nicht? Deine Gedanken zum Werk …"
                value={entry.review ?? ''}
                maxLength={REVIEW_MAX}
                onChange={(e) => updateEntry(workId, { review: e.target.value || undefined })}
              />
              <span className="faint" style={{ fontSize: 12, fontWeight: 400 }}>
                {(() => {
                  // Teil/Ableger: erscheint in den Details des übergeordneten Werks
                  const parent = entry.parentWorkId ? allEntries[entry.parentWorkId] : undefined
                  const shown = profileShareDetails || !!(parent ?? entry).visibility.details
                  if (parent) {
                    return shown
                      ? 'Sichtbar in den Details des übergeordneten Werks auf deinem Profil.'
                      : 'Bleibt privat, bis du beim übergeordneten Werk die Details freigibst.'
                  }
                  return shown
                    ? 'Sichtbar für alle, die dein Profil sehen dürfen (Details sind freigegeben).'
                    : 'Bleibt privat, bis du unten bei „Sichtbarkeit“ die Details freigibst.'
                })()}
              </span>
            </label>
            <div className="grid cols-2" style={{ gap: 10 }}>
              <label className="field">
                Startdatum (leer = unbekannt)
                <input
                  type="date"
                  className="input"
                  value={entry.startDate ?? ''}
                  onChange={(e) => updateEntry(workId, { startDate: e.target.value || undefined })}
                />
              </label>
              <label className="field">
                Abschlussdatum
                <input
                  type="date"
                  className="input"
                  value={entry.endDate ?? ''}
                  onChange={(e) => updateEntry(workId, { endDate: e.target.value || undefined })}
                />
              </label>
              <label className="field">
                Priorität
                <select
                  className="select"
                  value={entry.priority}
                  onChange={(e) => updateEntry(workId, { priority: e.target.value as 'normal' | 'optional' })}
                >
                  <option value="normal">Normal</option>
                  <option value="optional">Optional (unverbindliches Interesse)</option>
                </select>
              </label>
            </div>
            {/* Wo das Werk in deiner Bibliothek steht (z. B. Anime-Film unter „Anime“) */}
            {!entry.parentWorkId && (
              <label className="field" style={{ marginTop: 10 }}>
                Kategorie in deiner Bibliothek
                <select
                  className="select"
                  value={entry.category ?? work.type}
                  onChange={(e) => {
                    const v = e.target.value as MediaType
                    updateEntry(workId, { category: v === work.type ? undefined : v }, 'Kategorie geändert')
                  }}
                >
                  {CATEGORY_ORDER.map((t) => (
                    <option key={t} value={t}>
                      {MEDIA_TYPE_LABEL[t]}
                      {t === work.type ? ' (Standard)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {/* Warten: eigener Text (steht so auf der Kachel und auf der Startseite) */}
            <div className="field" style={{ marginTop: 10 }}>
              <span>Warten auf … (leer = kein Warten)</span>
              <input
                className="input"
                placeholder={`z. B. „${waitPresets(work)[0]}“`}
                value={entry.waitReason ?? ''}
                onChange={(e) =>
                  updateEntry(workId, {
                    waitReason: e.target.value || undefined,
                    ...(e.target.value ? {} : { waitUntil: undefined }),
                  })
                }
              />
              {!entry.waitReason && (
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  {waitPresets(work).map((p) => (
                    <button key={p} type="button" className="chip sm" onClick={() => updateEntry(workId, { waitReason: p }, 'Wartegrund gesetzt')}>
                      <Icon name="plus" size={11} /> {p}
                    </button>
                  ))}
                </div>
              )}
              {entry.waitReason && (
                <label className="row" style={{ gap: 8, marginTop: 6, fontWeight: 400 }}>
                  <span className="faint" style={{ fontSize: 12.5 }}>Soll erscheinen (optional)</span>
                  <input
                    type="month"
                    className="input"
                    style={{ width: 'auto', padding: '4px 8px' }}
                    value={entry.waitUntil ?? ''}
                    onChange={(e) => updateEntry(workId, { waitUntil: e.target.value || undefined })}
                  />
                  {waitOverdue(entry) && <span className="badge amber">Schon da? Dann Text löschen</span>}
                </label>
              )}
            </div>
            {/* Vorhaben: was du dir noch vorgenommen hast */}
            <label className="field" style={{ marginTop: 10 }}>
              Vorhaben (optional)
              <input
                className="input"
                placeholder={
                  work.type === 'spiel'
                    ? 'z. B. „will noch 100 % schaffen“'
                    : ['buch', 'manga', 'lightnovel', 'webnovel', 'comic'].includes(work.type)
                      ? 'z. B. „will noch die Fortsetzung lesen“'
                      : 'z. B. „will noch die alternative Route schauen“'
                }
                value={entry.planNote ?? ''}
                onChange={(e) => updateEntry(workId, { planNote: e.target.value || undefined })}
                maxLength={140}
              />
            </label>
            <label className="field" style={{ marginTop: 10 }}>
              Eigene Tags (kommagetrennt)
              <input
                className="input"
                value={entry.tags.join(', ')}
                onChange={(e) =>
                  updateEntry(workId, {
                    tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean),
                  })
                }
              />
            </label>
            <label className="field" style={{ marginTop: 10 }}>
              Private Notizen (werden nie geteilt)
              <textarea
                className="textarea"
                value={entry.notes ?? ''}
                onChange={(e) => updateEntry(workId, { notes: e.target.value || undefined })}
              />
            </label>
          </div>

          </div>

          <div className="stack" style={{ gap: 14 }}>
          {/* Staffeln, OVAs und Filme einer Serie einzeln bewerten */}
          <DetailRatingsCard workId={workId} />


          <NewsFollow workId={workId} />

          <div className="card">
            <h3 style={{ marginBottom: 10 }}>Sichtbarkeit auf deinem Profil</h3>
            {entry.parentWorkId ? (
              <p className="muted">
                Steht unter einem anderen Werk – im Profil erscheint es dort mit Status und
                Bewertung (in dessen Details auch mit Bewertungstext).
              </p>
            ) : (
              <div className="stack">
                <Switch
                  checked={profileShareLibrary || entry.visibility.listed}
                  disabled={profileShareLibrary}
                  onChange={(v) => updateEntry(workId, { visibility: { ...entry.visibility, listed: v } })}
                  label="Im Profil zeigen"
                  hint={
                    profileShareLibrary
                      ? 'In „Mein Profil“ ist „Gesamte Bibliothek zeigen“ an – alle Werke erscheinen.'
                      : 'Standard: privat. Ohne Freigabe erscheint nichts auf dem Profil.'
                  }
                />
                <Switch
                  checked={profileShareDetails || !!entry.visibility.details}
                  disabled={profileShareDetails}
                  onChange={(v) => updateEntry(workId, { visibility: { ...entry.visibility, details: v || undefined } })}
                  label="Details zum Anklicken freigeben"
                  hint={
                    profileShareDetails
                      ? 'In „Mein Profil“ für alle Werke eingeschaltet.'
                      : 'Wer dein Profil sieht, kann das Werk antippen: Bewertungstext, Start- und Abschlussdatum, Einzelbewertungen (Staffeln, OVAs, Teile), Tags, Wartegrund und Vorhaben.'
                  }
                />
                <Switch
                  checked={entry.visibility.progress}
                  onChange={(v) => updateEntry(workId, { visibility: { ...entry.visibility, progress: v } })}
                  label="Genauen Fortschritt zeigen (Folge/Seite)"
                />
              </div>
            )}
          </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Nachrichten verfolgen (News-Abo, unabhängig vom Status) ─────────────

function NewsFollow({ workId }: { workId: string }) {
  const sub = useStore((s) => s.newsSubs.find((x) => x.workId === workId))
  const addNewsSub = useStore((s) => s.addNewsSub)
  const updateNewsSub = useStore((s) => s.updateNewsSub)
  const removeNewsSub = useStore((s) => s.removeNewsSub)
  const [franchise, setFranchise] = useState('')

  return (
    <div className="card">
      <h3 style={{ marginBottom: 10 }}>Nachrichten</h3>
      <Switch
        checked={!!sub}
        onChange={(v) => {
          if (v) {
            const s = subForWork(workId)
            if (s) addNewsSub(s)
          } else if (sub) {
            removeNewsSub(sub.id)
          }
        }}
        label="Nachrichten zu diesem Werk verfolgen"
        hint="Unabhängig vom Status – auch ein abgeschlossenes Werk kann einen Nachfolger bekommen."
      />
      {sub && (
        <>
          <div className="row" style={{ marginTop: 10, gap: 6 }}>
            {sub.terms.map((t) => (
              <span key={t} className="badge outline">
                {t}
                {sub.terms.length > 1 && (
                  <button
                    style={{ all: 'unset', cursor: 'pointer', display: 'inline-flex' }}
                    aria-label={`Begriff ${t} entfernen`}
                    onClick={() => updateNewsSub(sub.id, { terms: sub.terms.filter((x) => x !== t) })}
                  >
                    <Icon name="x" size={10} />
                  </button>
                )}
              </span>
            ))}
          </div>
          <form
            className="row"
            style={{ marginTop: 8 }}
            onSubmit={(e) => {
              e.preventDefault()
              const t = franchise.trim()
              if (t && !sub.terms.includes(t)) updateNewsSub(sub.id, { terms: [...sub.terms, t] })
              setFranchise('')
            }}
          >
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Franchise/Alternativtitel ergänzen, z. B. „Fate“"
              value={franchise}
              onChange={(e) => setFranchise(e.target.value)}
            />
            <button className="btn sm" type="submit"><Icon name="plus" size={13} /></button>
          </form>
          <p className="faint" style={{ marginTop: 6 }}>
            Meldungen, die einen dieser Begriffe enthalten, landen in deinem Feed.
          </p>
        </>
      )}
    </div>
  )
}

// ─── Fortschritt ──────────────────────────────────────────────────────────

// „Gelegentlich“: ungefähre Angabe statt einzelner Folgen
function Occasional({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const entry = useStore((s) => s.entries[workId])!
  const updateEntry = useStore((s) => s.updateEntry)
  const unit = approxUnit(work.type)
  const total = work.episodes?.length ? progressEpisodes(work, { ...entry, seasonScope: undefined }).length : work.totalUnits
  return (
    <div className="card flat">
      <h3>Gelegentlich</h3>
      <p className="muted" style={{ marginTop: 3 }}>
        Immer mal etwas davon, kreuz und quer – du musst nichts einzeln abhaken. Wenn du magst, gib grob an, wie viel:
      </p>
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <span className="muted">ungefähr</span>
        <input
          className="input"
          style={{ width: 96 }}
          inputMode="numeric"
          placeholder="z. B. 250"
          value={entry.approxSeen ?? ''}
          onChange={(e) => {
            const n = Number(e.target.value.replace(/\D/g, '').slice(0, 5))
            updateEntry(workId, { approxSeen: n > 0 ? n : undefined })
          }}
          aria-label={`Ungefähr wie viele ${unit}`}
        />
        <span className="muted">
          {unit}
          {total && unit !== 'Stunden' ? ` von ${total}` : ''}
        </span>
      </div>
      {entry.episodesSeen.length > 0 && (
        <p className="faint" style={{ marginTop: 10 }}>
          {entry.episodesSeen.length} {entry.episodesSeen.length === 1 ? 'Folge ist' : 'Folgen sind'} noch einzeln abgehakt ·{' '}
          <button className="link-btn" onClick={() => updateEntry(workId, { episodesSeen: [] }, 'Häkchen entfernt')}>
            Häkchen entfernen
          </button>
        </p>
      )}
    </div>
  )
}

function Progress({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const entry = useStore((s) => s.entries[workId])!
  const toggleEpisode = useStore((s) => s.toggleEpisode)
  const setSeasonSeen = useStore((s) => s.setSeasonSeen)
  const updateEntry = useStore((s) => s.updateEntry)
  const moveExtra = useStore((s) => s.moveExtra)
  const moveExtraEpisode = useStore((s) => s.moveExtraEpisode)
  const spoiler = useStore((s) => s.spoilerProfile)
  const push = useToasts((s) => s.push)
  const seasons = useMemo(() => seasonSummaries(work), [work])

  // Anime: OVAs mit mehreren Folgen einmalig in einzelne Folgen aufteilen
  // (z. B. „Lost Girls“ → Wall Sina, Goodbye Teil 1 & 2, Lost in the Cruel World)
  useEffect(() => {
    if (work.type !== 'anime') return
    autoSplitExtras(workId)
      .then((n) => {
        if (n) push(`${n === 1 ? 'Eine OVA' : `${n} OVAs`} in einzelne Folgen aufgeteilt – jede lässt sich einzeln abhaken`, true)
      })
      .catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workId])
  const seen = new Set(entry.episodesSeen)
  const today = todayISO()

  // Persönlicher Umfang (z. B. nur Staffel 1–2). Angekündigte Staffeln (noch
  // keine Folge erschienen) stehen außerhalb dieser Entscheidung.
  const released = useMemo(() => releasedSeasons(work), [work])
  const announced = useMemo(() => announcedSeasons(work), [work])
  const announcedBySeason = new Map(announced.map((a) => [a.season, a]))
  const isInScope = (season: number) => inScope(work, entry, season)
  // Gezählt wird nur Erschienenes
  const scoped = progressEpisodes(work, entry)
  const scopedSeen = scoped.filter((e) => seen.has(e.id)).length
  const scopeDone = scoped.length > 0 && scopedSeen === scoped.length

  // Alte Umfänge, die nur angekündigte Staffeln ausschließen, aufheben
  useEffect(() => {
    if (entry.seasonScope?.length && released.length && released.every((x) => entry.seasonScope!.includes(x))) {
      updateEntry(workId, { seasonScope: undefined })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workId, released.join(',')])
  const works = useStore((s) => s.works)
  const sourceSpecials = (work.episodes ?? []).filter(
    (e) => isSourceSpecial(e) && !isCoveredSpecial(e, work.episodes ?? []),
  ).length
  const withSpecials = specialsCount(work, entry)
  const counts = (e: Episode) =>
    !isCoveredSpecial(e, work.episodes ?? []) && (withSpecials || e.number != null || !!e.extraWorkId)

  const specialsSwitch = sourceSpecials > 0 && (
    <Switch
      checked={withSpecials}
      onChange={(v) => updateEntry(workId, { includeSpecials: v }, v ? 'Specials einbezogen' : 'Specials ausgeklammert')}
      label={`Specials & OVAs der Quelle mitzählen (${sourceSpecials})`}
      hint={
        work.type === 'anime'
          ? 'Bei Anime standardmäßig an – OVAs gehören meist zur Geschichte. Aus: stehen nur zur Auswahl in der Staffel.'
          : 'An: zählen bei Fortschritt und „Weiter bei Folge“. Aus: stehen nur zur Auswahl in der Staffel.'
      }
    />
  )
  const scope = scopeInfo(work, entry)
  const restLabel = entry.seasonScope?.length
    ? seasonRangeLabel(released.filter((x) => !entry.seasonScope!.includes(x)))
    : ''
  const announcedText = announcementLabel(announced)

  // Umfang betrifft nur erschienene Staffeln
  function toggleScope(season: number) {
    if (announcedBySeason.has(season)) return
    const current = entry.seasonScope?.length ? entry.seasonScope.filter((x) => released.includes(x)) : released
    const next = current.includes(season)
      ? current.filter((x) => x !== season)
      : [...current, season].sort((a, b) => a - b)
    if (next.length === 0) {
      push('Mindestens eine Staffel muss im Umfang bleiben')
      return
    }
    updateEntry(
      workId,
      { seasonScope: released.every((x) => next.includes(x)) ? undefined : next },
      'Umfang geändert',
    )
  }

  // Einzelne Staffeln planen („will ich noch schauen“) – erscheinen in der
  // Bibliothek dann auch unter „Geplant“; komplett gesehene fallen von selbst raus
  const plannedOpen = openPlannedSeasons(work, entry)
  function togglePlanned(season: number) {
    const on = plannedOpen.includes(season)
    const next = on ? plannedOpen.filter((x) => x !== season) : [...plannedOpen, season].sort((a, b) => a - b)
    updateEntry(workId, { plannedSeasons: next.length ? next : undefined }, on ? 'Staffel nicht mehr geplant' : 'Staffel geplant')
    push(
      on
        ? `Staffel ${season} nicht mehr geplant`
        : `Staffel ${season} geplant – steht in der Bibliothek auch unter „Geplant“`,
      true,
    )
  }

  // Episoden & Meilensteine
  return (
    <div className="stack" style={{ gap: 14 }}>
      {entry.status === 'gelegentlich' && <Occasional workId={workId} />}
      {/* Persönlicher Umfang: nur bestimmte Staffeln zählen zur Bibliothek */}
      {seasons.length > 1 && (entry.status !== 'gelegentlich' || !!entry.seasonScope?.length) && (
        <div className="card flat">
          <div className="row between">
            <div style={{ minWidth: 0 }}>
              <h3>Dein Umfang</h3>
              <p className="muted" style={{ marginTop: 3 }}>
                {scopeLabel(work, entry)
                  ? `${scopeLabel(work, entry)} von ${released.length} Staffeln`
                  : announced.length
                    ? `Alle ${released.length} erschienenen Staffeln`
                    : `Alle ${released.length} Staffeln`}
                {' · '}
                {scopedSeen}/{scoped.length} Folgen gesehen
                {announcedText && ` · ${announcedText}`}
              </p>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {scopeDone && entry.status !== 'abgeschlossen' && (
                <button
                  className="btn sm primary"
                  onClick={() => {
                    updateEntry(
                      workId,
                      { status: 'abgeschlossen', endDate: entry.endDate ?? todayISO() },
                      'Als abgeschlossen markiert',
                    )
                    push('Für dich abgeschlossen – unabhängig davon, ob die Serie weiterläuft', true)
                  }}
                >
                  <Icon name="check" size={13} /> Als abgeschlossen markieren
                </button>
              )}
              {!scopeDone && (
                <button
                  className="btn sm"
                  title="Hakt alle bereits erschienenen Folgen deines Umfangs ab"
                  onClick={() => {
                    const ids = scoped.map((e) => e.id)
                    updateEntry(
                      workId,
                      { episodesSeen: [...new Set([...entry.episodesSeen, ...ids])] },
                      'Umfang als gesehen markiert',
                    )
                    push(`${ids.length} Folgen als gesehen markiert`, true)
                  }}
                >
                  <Icon name="check" size={13} /> Umfang komplett gesehen
                </button>
              )}
              {entry.seasonScope?.length ? (
                <button
                  className="btn sm ghost"
                  onClick={() => updateEntry(workId, { seasonScope: undefined }, 'Umfang zurückgesetzt')}
                >
                  Alle Staffeln einbeziehen
                </button>
              ) : null}
            </div>
          </div>
          <div className="row" style={{ gap: 6, marginTop: 10 }}>
            {seasons.map((x) =>
              announcedBySeason.has(x.season) ? (
                <span
                  key={x.season}
                  className="chip announced"
                  title="Noch keine Folge erschienen – gehört automatisch dazu, sobald die Staffel startet"
                >
                  Staffel {x.season} · angekündigt
                </span>
              ) : (
              <button
                key={x.season}
                className={`chip${isInScope(x.season) ? ' on' : ''}`}
                aria-pressed={isInScope(x.season)}
                title={`${work.seasonNames?.[String(x.season)] ? `${work.seasonNames[String(x.season)]} – ` : ''}${isInScope(x.season) ? 'Gehört zu deinem Umfang – klicken zum Ausklammern' : 'Nicht in deinem Umfang – klicken zum Einbeziehen'}`}
                onClick={() => toggleScope(x.season)}
              >
                Staffel {x.season}
              </button>
              ),
            )}
          </div>
          <p className="faint" style={{ marginTop: 8 }}>
            Wähle ab, was nicht zu deiner Bibliothek gehören soll – etwa Staffeln, die dir
            nicht gefallen haben. Fortschritt, „Weiter bei Folge“ und der Radar beziehen
            sich dann nur auf deinen Umfang.
          </p>
          {entry.seasonScope?.length && restLabel ? (
            <div className="scope-intent">
              <span className="muted">Und {restLabel}?</span>
              {(
                [
                  ['ausgelassen', 'Bewusst ausgelassen'],
                  ['geplant', 'Will ich noch schauen'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  className={`chip${entry.scopeRest === v ? ' on' : ''}`}
                  onClick={() =>
                    updateEntry(workId, { scopeRest: entry.scopeRest === v ? undefined : v }, 'Umfang erklärt')
                  }
                >
                  {label}
                </button>
              ))}
              {scope && <span className="faint scope-intent-preview">So sehen es andere: „{scope.text}“</span>}
            </div>
          ) : null}
          {specialsSwitch && <div style={{ marginTop: 12 }}>{specialsSwitch}</div>}
        </div>
      )}

      {seasons.length <= 1 && specialsSwitch && <div className="card flat">{specialsSwitch}</div>}

      {work.episodes?.length ? (
        seasons.map((s) => {
          const seasonSeen = s.episodes.every((e) => seen.has(e.id))
          const ann = announcedBySeason.get(s.season)
          if (ann) {
            return (
              <div key={s.season} className="card flat announced-season">
                <div className="row between">
                  <span>
                    <strong>Staffel {s.season}</strong>
                    <span className="badge amber" style={{ marginLeft: 10 }}>
                      {ann.from ? `Startet am ${formatDate(ann.from)}` : 'Angekündigt · Termin noch offen'}
                    </span>
                    <span className="faint" style={{ marginLeft: 8 }}>
                      {ann.episodes} {ann.episodes === 1 ? 'Folge' : 'Folgen'} gelistet
                    </span>
                  </span>
                  <span className="faint">Gehört automatisch dazu, sobald sie läuft</span>
                </div>
              </div>
            )
          }
          const inScope = isInScope(s.season)
          if (!inScope) {
            return (
              <div key={s.season} className="card flat" style={{ opacity: 0.6 }}>
                <div className="row between">
                  <span>
                    <strong>Staffel {s.season}</strong>
                    {work.seasonNames?.[String(s.season)] && (
                      <span className="faint" style={{ marginLeft: 8 }}>{work.seasonNames[String(s.season)]} ·</span>
                    )}
                    <span className="faint" style={{ marginLeft: 8 }}>
                      {s.total} Folgen · nicht in deinem Umfang
                    </span>
                  </span>
                  <button className="btn sm" onClick={() => toggleScope(s.season)}>
                    <Icon name="plus" size={13} /> Einbeziehen
                  </button>
                </div>
              </div>
            )
          }
          return (
            <div key={s.season} className="card">
              <div className="card-title season-head">
                <h3>
                  <span className="season-no">Staffel {s.season}</span>
                  {work.seasonNames?.[String(s.season)] && (
                    <span className="faint season-name">{work.seasonNames[String(s.season)]}</span>
                  )}
                </h3>
                <div className="row" style={{ gap: 8 }}>
                  <span className="faint">
                    {s.episodes.filter((e) => counts(e) && seen.has(e.id)).length}/
                    {s.episodes.filter(counts).length} gesehen
                  </span>
                  <button
                    className="btn sm"
                    onClick={() => {
                      setSeasonSeen(workId, s.season, !seasonSeen)
                      push(
                        seasonSeen
                          ? `Staffel ${s.season} zurückgesetzt`
                          : `Staffel ${s.season} als gesehen markiert`,
                        true,
                      )
                    }}
                  >
                    {seasonSeen ? 'Zurücksetzen' : 'Alle gesehen'}
                  </button>
                  {seasons.length > 1 && (!seasonDone(work, entry, s.season) || plannedOpen.includes(s.season)) && (
                    <button
                      className={`btn sm${plannedOpen.includes(s.season) ? ' planned-on' : ' ghost'}`}
                      aria-pressed={plannedOpen.includes(s.season)}
                      title={
                        plannedOpen.includes(s.season)
                          ? 'Geplant – steht in der Bibliothek auch unter „Geplant“. Klicken zum Aufheben'
                          : 'Diese Staffel will ich noch schauen – steht dann in der Bibliothek auch unter „Geplant“'
                      }
                      onClick={() => togglePlanned(s.season)}
                    >
                      <Icon name={plannedOpen.includes(s.season) ? 'check' : 'clock'} size={13} />{' '}
                      {plannedOpen.includes(s.season) ? 'Geplant' : 'Planen'}
                    </button>
                  )}
                  {seasons.length > 1 && (
                    <button
                      className="btn sm ghost"
                      title="Diese Staffel gehört nicht zu meiner Bibliothek"
                      onClick={() => toggleScope(s.season)}
                    >
                      <Icon name="eyeOff" size={13} /> Ausklammern
                    </button>
                  )}
                </div>
              </div>

              {/* Binge-Hinweis (Konzept S. 4) – rechts: Bewertung dieser Staffel */}
              <div className="row between" style={{ marginBottom: 10, gap: 8 }}>
                <span className="row" style={{ gap: 6 }}>
                {s.complete && (
                  <span className="badge green">
                    <Icon name="check" size={12} /> Alle regulären Folgen erschienen
                  </span>
                )}
                {s.expectedComplete && (
                  <span className="badge amber" title="Berechnet aus bekannten Terminen – kein bestätigtes Finale">
                    Voraussichtlich vollständig ab {formatDate(s.expectedComplete)} (berechnet)
                  </span>
                )}
                {s.open && (
                  <span className="badge neutral">Abschluss offen – nicht alle Termine bekannt</span>
                )}
                </span>
                {seasons.length > 1 && (
                  <span className="season-rating" title="Diese Staffel einzeln bewerten (optional)">
                    Staffel {s.season} bewerten
                    <RatingInput
                      compact
                      value={entry.seasonRatings?.[String(s.season)]}
                      onChange={(v) => {
                        const next = { ...(entry.seasonRatings ?? {}) }
                        if (v == null) delete next[String(s.season)]
                        else next[String(s.season)] = v
                        updateEntry(workId, { seasonRatings: Object.keys(next).length ? next : undefined }, v == null ? 'Bewertung gelöscht' : 'Staffel bewertet')
                      }}
                    />
                  </span>
                )}
              </div>

              <div>
                {s.episodes.filter((e) => !isCoveredSpecial(e, work.episodes ?? [])).map((e) => {
                  const isSeen = seen.has(e.id)
                  const isFuture = !!e.airdate && e.airdate > today
                  // Spoilerfilter: Titel ungesehener Folgen im strengen Modus verbergen
                  const hideTitle = spoiler.mode === 'streng' && !isSeen && !e.extraWorkId
                  const optional = !counts(e)
                  const pending = !!e.extraPending && !isSeen
                  return (
                    <div
                      key={e.id}
                      className={`ep-row${isSeen ? ' seen' : ''}${e.extraWorkId ? ' extra' : ''}${optional ? ' optional' : ''}${pending ? ' pending' : ''}`}
                      title={
                        pending
                          ? 'Vorgemerkt – bei dir noch nicht verfügbar, zählt noch nicht mit'
                          : optional
                            ? 'Special der Quelle – zählt nicht mit (umschaltbar oben)'
                            : undefined
                      }
                    >
                      <button
                        className={`checkbox${isSeen ? ' on' : ''}`}
                        aria-label={`${episodeLabel(e)} ${isSeen ? 'zurücksetzen' : 'abhaken'}`}
                        onClick={() => {
                          // Gesehen = offenbar verfügbar → Vormerkung aufheben
                          if (pending && e.extraWorkId) moveExtra(workId, e.extraWorkId, { pending: false })
                          toggleEpisode(workId, e.id, !isSeen)
                        }}
                        disabled={isFuture && !isSeen}
                        title={isFuture ? 'Noch nicht erschienen' : undefined}
                      >
                        {isSeen && <Icon name="check" size={12} />}
                      </button>
                      <span className="ep-code">{e.number == null && !e.extraKind ? 'Special' : episodeLabel(e)}</span>
                      <span className="ep-name" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {hideTitle ? (
                          <em className="faint">Titel verborgen (Spoilerprofil)</em>
                        ) : e.extraWorkId ? (
                          <Link to={`/werk/${e.extraWorkId}`}>{e.name}</Link>
                        ) : (
                          e.name
                        )}
                      </span>
                      {e.extraWorkId && !isSeen && entry.plannedExtras?.includes(e.extraWorkId) && (
                        <span className="badge accent ep-planned" title="Geplant – die Serie steht damit auch unter „Geplant“">Geplant</span>
                      )}
                      <span className="ep-date">
                        {e.airdate
                          ? isFuture
                            ? `erscheint ${formatDate(e.airdate)}`
                            : formatDate(e.airdate)
                          : pending
                            ? 'noch nicht verfügbar'
                            : e.extraWorkId
                              ? (works[e.extraWorkId]?.year ?? '')
                              : 'Termin unbekannt'}
                      </span>
                      {/* OVA/Film in eine andere Staffel schieben (wenn du es woanders geschaut hast) */}
                      {e.extraWorkId && seasons.length > 1 && (
                        <select
                          className="ep-move"
                          value={e.season}
                          title="In eine andere Staffel verschieben"
                          aria-label={`„${e.name}“ in andere Staffel verschieben`}
                          onChange={(ev) => {
                            const to = Number(ev.target.value)
                            moveExtraEpisode(workId, e.id, to)
                            push(`„${e.name}“ steht jetzt in Staffel ${to}`, true)
                          }}
                        >
                          {seasons.map((x) => (
                            <option key={x.season} value={x.season}>
                              Staffel {x.season}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })
      ) : null}

      {(work.type === 'anime' || work.type === 'serie') && !work.episodes?.length && (
        <EpisodeLoader workId={workId} />
      )}

      {work.type === 'anime' && seasons.length === 1 && !hasSeasonMarker(work.title) && (
        <WholeSeriesOffer workId={workId} />
      )}

      {(work.type === 'serie' || work.type === 'anime') && seasons.length > 0 && <ExtrasCard seriesId={workId} />}

      {(work.type === 'serie' || work.type === 'anime') && <SubEntriesCard parentId={workId} />}

      {/* Einheiten-Fortschritt (Bücher, Manga, Anime ohne Episodenliste …) */}
      {work.unitLabel && work.type !== 'visualnovel' && !work.episodes?.length && (
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Fortschritt in {work.unitLabel}</h3>
          <div className="row">
            <input
              type="number"
              min={0}
              className="input"
              style={{ width: 120 }}
              value={entry.unitProgress ?? ''}
              onChange={(e) =>
                updateEntry(
                  workId,
                  { unitProgress: e.target.value ? Number(e.target.value) : undefined },
                  'Fortschritt aktualisiert',
                )
              }
            />
            <span className="muted">
              {work.totalUnits ? `von ${work.totalUnits} ${work.unitLabel}` : work.unitLabel}
            </span>
          </div>
          {work.totalUnits && entry.unitProgress != null && (
            <div className="progress" style={{ marginTop: 10 }}>
              <div style={{ width: `${Math.min(100, (entry.unitProgress / work.totalUnits) * 100)}%` }} />
            </div>
          )}
          {work.type === 'buch' && (
            <p className="faint" style={{ marginTop: 8 }}>
              Seitenzahlen gehören zu deiner Ausgabe, nicht pauschal zu jedem Exemplar.
            </p>
          )}
        </div>
      )}

      {/* Filmreihe: Filme mit eigenem Status */}
      {work.isCollection && <SubEntriesCard parentId={workId} />}

      {/* Filme: kein Folgen-Fortschritt – der Status oben genügt */}
      {work.type === 'film' && !work.isCollection && (
        <div className="card flat">
          <p className="muted">
            Bei Filmen reicht der Status oben (z. B. „Abgeschlossen“). Gehört der Film für
            dich zu einer Serie, hänge ihn im Überblick unter „Zu einer Serie hinzufügen“ an –
            dann wird er dort wie eine Folge abgehakt.
          </p>
        </div>
      )}

      {/* Routen einzeln abhaken (Visual Novels, Spiele mit Handlungszweigen) */}
      {(work.type === 'visualnovel' || work.type === 'spiel' || !!entry.routes?.length) && (
        <RoutesEditor workId={workId} />
      )}

      {/* Visual Novel: wo du gerade bist (frei) */}
      {work.type === 'visualnovel' && (
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Gerade bei</h3>
          <input
            className="input"
            placeholder="z. B. „Unlimited Blade Works – Tag 5“"
            value={entry.routeProgress ?? ''}
            onChange={(e) => updateEntry(workId, { routeProgress: e.target.value || undefined })}
          />
        </div>
      )}

      {/* Meilensteine (Spiele) */}
      {(work.type === 'spiel' || entry.milestones.length > 0) && (
        <MilestoneEditor workId={workId} />
      )}
    </div>
  )
}

// Episodenliste nachladen, wenn die Quelle des Werks keine mitliefert
function EpisodeLoader({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const updateWork = useStore((s) => s.updateWork)
  const push = useToasts((s) => s.push)
  const [loading, setLoading] = useState(false)

  async function load() {
    setLoading(true)
    try {
      // 0) Anime: gleich die ganze Serie mit allen Staffeln (TVmaze bzw. AniList)
      if (work.type === 'anime' && !hasSeasonMarker(work.title)) {
        const n = await expandWorkToSeries(workId)
        if (n) {
          const count = useStore.getState().works[workId]?.episodes?.length ?? 0
          push(n > 1 ? `${n} Staffeln mit ${count} Folgen geladen` : `${count} Folgen geladen`)
          return
        }
      }
      // 1) Jikan, falls das Werk von dort stammt
      if (work.external.source === 'jikan' && work.external.id && !work.external.id.startsWith('manga_')) {
        const eps = await fetchJikanEpisodes(work.external.id)
        if (eps.length) {
          updateWork(workId, { episodes: eps })
          push(`${eps.length} Folgen geladen (MyAnimeList)`)
          return
        }
      }
      // 2) TVmaze über den Titel (liefert Staffeln und Sendetermine)
      const candidates = await searchShows(work.title)
      const titles = [work.title, ...(work.altTitles ?? [])].map(normTitle)
      const match =
        candidates.find((c) => titles.includes(normTitle(c.title))) ??
        (candidates[0] && work.year && candidates[0].year === work.year ? candidates[0] : undefined)
      if (match?.external.id) {
        const { episodes } = await fetchShowWithEpisodes(match.external.id)
        if (episodes.length) {
          updateWork(workId, {
            episodes,
            avgRuntime: work.avgRuntime ?? match.avgRuntime,
            episodeRef: { source: 'tvmaze', id: match.external.id },
          })
          push(`${episodes.length} Folgen geladen (TVmaze: „${match.title}“)`)
          return
        }
      }
      push('Keine Episodenliste gefunden – Fortschritt lässt sich als Zahl pflegen')
    } catch {
      push('Episodenliste konnte nicht geladen werden')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card flat">
      <div className="row between">
        <span className="muted">
          Für dieses Werk ist noch keine Episodenliste gespeichert.
        </span>
        <button className="btn sm" onClick={load} disabled={loading}>
          <Icon name="download" size={13} /> {loading ? 'Lädt …' : 'Episodenliste laden'}
        </button>
      </div>
    </div>
  )
}

// Anime mit nur einer Staffel (z. B. von AniList): auf die ganze Serie erweitern
function WholeSeriesOffer({ workId }: { workId: string }) {
  const push = useToasts((s) => s.push)
  const [state, setState] = useState<'idle' | 'loading' | 'none'>('idle')
  if (state === 'none') return null

  async function load() {
    setState('loading')
    try {
      const n = await expandWorkToSeries(workId)
      if (n > 1) {
        push(`${n} Staffeln geladen – wähle oben unter „Dein Umfang“, welche zu deiner Bibliothek gehören`, true)
        setState('idle')
      } else {
        push('Keine weiteren Staffeln gefunden – dieses Werk hat offenbar nur eine')
        setState('none')
      }
    } catch {
      push('Die Staffeln konnten nicht geladen werden – bitte gleich noch einmal versuchen')
      setState('idle')
    }
  }

  return (
    <div className="card flat">
      <div className="row between">
        <span className="muted" style={{ flex: '1 1 260px' }}>
          Hier ist nur eine Staffel gespeichert. Gehört sie zu einer Reihe, lade alle
          Staffeln in dieses Werk – danach wählst du, welche zu deiner Bibliothek gehören.
        </span>
        <button className="btn sm" onClick={load} disabled={state === 'loading'}>
          <Icon name="layers" size={13} /> {state === 'loading' ? 'Lädt …' : 'Alle Staffeln laden'}
        </button>
      </div>
    </div>
  )
}

function MilestoneEditor({ workId }: { workId: string }) {
  const entry = useStore((s) => s.entries[workId])!
  const updateEntry = useStore((s) => s.updateEntry)
  const [text, setText] = useState('')

  return (
    <div className="card">
      <h3 style={{ marginBottom: 4 }}>Meilensteine</h3>
      <p className="faint" style={{ marginBottom: 12 }}>
        Frei beschreibbar – Spielstunden oder Prozentwerte sind optional und keine
        verlässliche Messung des Storyfortschritts.
      </p>
      <div className="stack" style={{ gap: 6 }}>
        {entry.milestones.map((m) => (
          <div key={m.id} className="row">
            <button
              className={`checkbox${m.done ? ' on' : ''}`}
              onClick={() =>
                updateEntry(
                  workId,
                  {
                    milestones: entry.milestones.map((x) =>
                      x.id === m.id
                        ? { ...x, done: !x.done, date: !x.done ? todayISO() : undefined }
                        : x,
                    ),
                  },
                  'Meilenstein geändert',
                )
              }
              aria-label={m.text}
            >
              {m.done && <Icon name="check" size={12} />}
            </button>
            <span style={{ flex: 1, textDecoration: m.done ? 'line-through' : 'none', color: m.done ? 'var(--text-faint)' : 'inherit' }}>
              {m.text}
            </span>
            {m.date && <span className="faint">{formatDate(m.date)}</span>}
            <button
              className="btn ghost xs"
              aria-label="Meilenstein löschen"
              onClick={() =>
                updateEntry(workId, { milestones: entry.milestones.filter((x) => x.id !== m.id) }, 'Meilenstein entfernt')
              }
            >
              <Icon name="x" size={12} />
            </button>
          </div>
        ))}
      </div>
      <form
        className="row"
        style={{ marginTop: 10 }}
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim()) return
          updateEntry(workId, {
            milestones: [...entry.milestones, { id: uid('m_'), text: text.trim(), done: false }],
          })
          setText('')
        }}
      >
        <input
          className="input"
          style={{ flex: 1 }}
          placeholder="Neuer Meilenstein, z. B. „Kapitel 3 abgeschlossen“"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn" type="submit"><Icon name="plus" size={14} /></button>
      </form>
    </div>
  )
}

// ─── Wiedereinstieg (F13.1) ───────────────────────────────────────────────

function Reentry({ workId }: { workId: string }) {
  const entry = useStore((s) => s.entries[workId])!
  const updateEntry = useStore((s) => s.updateEntry)
  const r = entry.reentry

  return (
    <div className="card" style={{ maxWidth: 680 }}>
      <h3 style={{ marginBottom: 4 }}>Private Wiedereinstiegskarte</h3>
      <p className="faint" style={{ marginBottom: 14 }}>
        Wo bin ich stehen geblieben? Was wollte ich als Nächstes machen? Bleibt privat
        und erscheint beim Fortsetzen nach einer Pause.
        {r?.updated && <> · Zuletzt aktualisiert: {formatDate(r.updated)}</>}
      </p>
      <div className="stack">
        <label className="field">
          Wo stehe ich?
          <textarea
            className="textarea"
            placeholder="z. B. „In Novigrad, Hauptquest XY angenommen“ oder „Letzte gesehene Folge: S2E4, Cliffhanger um …“"
            value={r?.lastState ?? ''}
            onChange={(e) =>
              updateEntry(workId, {
                reentry: { lastState: e.target.value, nextGoal: r?.nextGoal ?? '', note: r?.note, updated: todayISO() },
              })
            }
          />
        </label>
        <label className="field">
          Nächstes Ziel
          <textarea
            className="textarea"
            placeholder="Was wollte ich als Nächstes machen?"
            value={r?.nextGoal ?? ''}
            onChange={(e) =>
              updateEntry(workId, {
                reentry: { lastState: r?.lastState ?? '', nextGoal: e.target.value, note: r?.note, updated: todayISO() },
              })
            }
          />
        </label>
        <label className="field">
          Kontext (Figuren, Mechaniken, Grund der Pause, Link zu einem Guide …)
          <textarea
            className="textarea"
            value={r?.note ?? ''}
            onChange={(e) =>
              updateEntry(workId, {
                reentry: { lastState: r?.lastState ?? '', nextGoal: r?.nextGoal ?? '', note: e.target.value || undefined, updated: todayISO() },
              })
            }
          />
        </label>
        <label className="field">
          Spoiler-Stand (bis wohin kennst du das Werk über alle Fassungen?)
          <input
            className="input"
            placeholder="z. B. „Anime komplett, Manga bis Band 12 – Manga-Details verbergen“"
            value={entry.spoilerKnownNote ?? ''}
            onChange={(e) => updateEntry(workId, { spoilerKnownNote: e.target.value || undefined })}
          />
        </label>
      </div>
    </div>
  )
}

// ─── Persönliches Abschlussziel (F13.2) ──────────────────────────────────

// Eingefügten Text in Checklisten-Punkte zerlegen: eine Zeile je Punkt,
// eingerückte Zeilen werden Unterpunkte. Aufzählungszeichen, Nummern und
// Kästchen („- [ ]“, „[x]“) werden erkannt und entfernt.
function parseChecklist(text: string): ChecklistItem[] {
  const items: ChecklistItem[] = []
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue
    const indent = (raw.match(/^[ \t]*/)?.[0] ?? '').replace(/\t/g, '    ').length
    let line = raw.trim()
    let done = false
    // Aufzählungszeichen oder Nummerierung
    line = line.replace(/^(?:[-*•–·▪◦‣>]+|\d+[.)])\s*/, '')
    // Kästchen
    const box = line.match(/^\[( |x|X|✓|✔)?\]\s*/)
    if (box) {
      done = !!box[1] && box[1] !== ' '
      line = line.slice(box[0].length)
    }
    if (/^[☑✅✔✓]\s*/.test(line)) {
      done = true
      line = line.replace(/^[☑✅✔✓]\s*/, '')
    }
    line = line.replace(/^[☐⬜□]\s*/, '')
    let required = true
    if (/\(optional\)|\[optional\]|^optional:\s*/i.test(line)) {
      required = false
      line = line.replace(/\s*\(optional\)|\s*\[optional\]|^optional:\s*/gi, '').trim()
    }
    if (!line) continue
    items.push({
      id: uid('c_'),
      text: line.slice(0, 300),
      required,
      done,
      level: items.length > 0 && indent >= 2 ? 1 : 0,
    })
  }
  return items
}

function CompletionGoal({ workId }: { workId: string }) {
  const entry = useStore((s) => s.entries[workId])!
  const updateEntry = useStore((s) => s.updateEntry)
  const push = useToasts((s) => s.push)
  const [newItem, setNewItem] = useState('')
  const [newRequired, setNewRequired] = useState(true)
  const [showPaste, setShowPaste] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const goal = entry.completionGoal
  const items = goal?.items ?? []

  const required = items.filter((i) => i.required)
  const doneRequired = required.filter((i) => i.done)
  const pct = required.length ? Math.round((doneRequired.length / required.length) * 100) : 0
  const parsed = useMemo(() => parseChecklist(pasteText), [pasteText])

  function setItems(next: ChecklistItem[], label?: string) {
    updateEntry(
      workId,
      { completionGoal: { description: goal?.description ?? '', items: next } },
      label,
    )
  }

  // Hauptpunkt abhaken → seine Unterpunkte gleich mit
  function toggle(idx: number) {
    const target = items[idx]!
    const done = !target.done
    const next = items.map((x) => ({ ...x }))
    next[idx]!.done = done
    if (!target.level) {
      for (let k = idx + 1; k < next.length && next[k]!.level; k++) next[k]!.done = done
    }
    setItems(next)
  }

  // Hauptpunkt löschen → seine Unterpunkte gleich mit
  function remove(idx: number) {
    const target = items[idx]!
    let end = idx + 1
    if (!target.level) while (end < items.length && items[end]!.level) end++
    setItems([...items.slice(0, idx), ...items.slice(end)], 'Checklisten-Punkt entfernt')
  }

  return (
    <div className="card" style={{ maxWidth: 720 }}>
      <h3 style={{ marginBottom: 4 }}>Ziele & Checkliste</h3>
      <p className="faint" style={{ marginBottom: 14 }}>
        Was willst du hier erreichen, bevor das Werk für dich abgeschlossen ist? Ideal für
        Spiele wie Minecraft oder Palworld mit eigenen Zielen. Komplett optional –
        100 % beziehen sich auf deine Pflichtpunkte, nicht auf sämtlichen Inhalt.
      </p>
      <label className="field">
        Mein Ziel in einem Satz
        <input
          className="input"
          placeholder="z. B. „Enderdrache besiegen und eine automatische Farm bauen“"
          value={goal?.description ?? ''}
          onChange={(e) =>
            updateEntry(workId, {
              completionGoal: { description: e.target.value, items },
            })
          }
        />
      </label>

      {required.length > 0 && (
        <>
          <div className="row between" style={{ marginTop: 14, marginBottom: 6 }}>
            <span className="muted">Pflichtpunkte: {doneRequired.length}/{required.length}</span>
            <strong>{pct} %</strong>
          </div>
          <div className="progress"><div style={{ width: `${pct}%` }} /></div>
        </>
      )}

      <div className="stack" style={{ gap: 6, marginTop: 14 }}>
        {items.map((i, idx) => (
          <div key={i.id} className={`row${i.level ? ' check-sub' : ''}`} style={{ flexWrap: 'nowrap' }}>
            <button
              className={`checkbox${i.done ? ' on' : ''}`}
              onClick={() => toggle(idx)}
              aria-label={i.text}
            >
              {i.done && <Icon name="check" size={12} />}
            </button>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                color: i.done ? 'var(--text-faint)' : 'inherit',
                textDecoration: i.done ? 'line-through' : 'none',
                fontWeight: i.level ? 400 : 500,
                fontSize: i.level ? 13.5 : 14,
              }}
            >
              {i.text}
            </span>
            <button
              className={`badge ${i.required ? 'neutral' : 'outline'}`}
              style={{ cursor: 'pointer', font: 'inherit', fontSize: 11.5, fontWeight: 600 }}
              title="Klicken: zwischen Pflicht und optional wechseln"
              onClick={() =>
                setItems(items.map((x) => (x.id === i.id ? { ...x, required: !x.required } : x)))
              }
            >
              {i.required ? 'Pflicht' : 'optional'}
            </button>
            {idx > 0 && (
              <button
                className="btn ghost xs"
                title={i.level ? 'Zum Hauptpunkt machen' : 'Zum Unterpunkt machen'}
                aria-label={i.level ? 'Zum Hauptpunkt machen' : 'Zum Unterpunkt machen'}
                onClick={() =>
                  setItems(items.map((x) => (x.id === i.id ? { ...x, level: x.level ? 0 : 1 } : x)))
                }
              >
                {i.level ? '←' : '→'}
              </button>
            )}
            <button className="btn ghost xs" aria-label="Punkt löschen" onClick={() => remove(idx)}>
              <Icon name="x" size={12} />
            </button>
          </div>
        ))}
      </div>

      <form
        className="row"
        style={{ marginTop: 12 }}
        onSubmit={(e) => {
          e.preventDefault()
          if (!newItem.trim()) return
          setItems([
            ...items,
            { id: uid('c_'), text: newItem.trim(), required: newRequired, done: false, level: 0 },
          ])
          setNewItem('')
        }}
      >
        <input
          className="input"
          style={{ flex: 1 }}
          placeholder="Neuer Punkt …"
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
        />
        <label className="row" style={{ gap: 6, fontSize: 12.5, whiteSpace: 'nowrap', cursor: 'pointer' }}>
          <input type="checkbox" checked={newRequired} onChange={(e) => setNewRequired(e.target.checked)} />
          Pflicht
        </label>
        <button className="btn" type="submit" aria-label="Punkt hinzufügen"><Icon name="plus" size={14} /></button>
      </form>

      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn sm" onClick={() => setShowPaste(!showPaste)}>
          <Icon name="note" size={13} /> {showPaste ? 'Einfügen schließen' : 'Liste einfügen'}
        </button>
        {items.length > 0 && (
          <button
            className="btn ghost sm"
            onClick={() => {
              setItems([], 'Checkliste geleert')
              push('Checkliste geleert', true)
            }}
          >
            Alle Punkte entfernen
          </button>
        )}
      </div>

      {showPaste && (
        <div style={{ marginTop: 10 }}>
          <textarea
            className="textarea"
            style={{ minHeight: 150, fontFamily: 'ui-monospace, monospace', fontSize: 13 }}
            placeholder={'Eine Zeile pro Punkt – eingerückte Zeilen werden Unterpunkte:\n\nNether erkunden\n    Festung finden\n    Lohenruten sammeln\nEnderdrache besiegen\nElytren holen (optional)'}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <div className="row between" style={{ marginTop: 8 }}>
            <span className="faint">
              {parsed.length
                ? `${parsed.length} Punkte erkannt, davon ${parsed.filter((x) => x.level).length} Unterpunkte`
                : 'Aufzählungszeichen, Nummern und Kästchen ([ ], [x]) werden erkannt.'}
            </span>
            <button
              className="btn sm primary"
              disabled={parsed.length === 0}
              onClick={() => {
                setItems([...items, ...parsed], 'Checkliste eingefügt')
                push(`${parsed.length} Punkte übernommen`, true)
                setPasteText('')
                setShowPaste(false)
              }}
            >
              <Icon name="check" size={13} /> {parsed.length || ''} Punkte übernehmen
            </button>
          </div>
        </div>
      )}

      <p className="faint" style={{ marginTop: 12 }}>
        Optionale Punkte verhindern deinen Abschluss nicht. Ein Klick auf „Pflicht“/„optional“
        wechselt die Art, „→“ macht einen Punkt zum Unterpunkt.
      </p>
    </div>
  )
}

// ─── Tagebuch (F13.6) ─────────────────────────────────────────────────────

function Diary({ workId }: { workId: string }) {
  const entry = useStore((s) => s.entries[workId])!
  const updateEntry = useStore((s) => s.updateEntry)
  const [text, setText] = useState('')
  const [moment, setMoment] = useState('')
  const [aspects, setAspects] = useState<{ name: string; value: number }[]>([])
  const [aspectName, setAspectName] = useState('')

  function addEntry() {
    if (!text.trim()) return
    const d: DiaryEntry = {
      id: uid('dy_'),
      date: todayISO(),
      text: text.trim(),
      moment: moment.trim() || undefined,
      aspects: aspects.length ? aspects : undefined,
      shared: false,
    }
    updateEntry(workId, { diary: [d, ...entry.diary] }, 'Tagebucheintrag')
    setText('')
    setMoment('')
    setAspects([])
  }

  return (
    <div className="grid cols-2" style={{ alignItems: 'start' }}>
      <div className="card">
        <h3 style={{ marginBottom: 4 }}>Neuer Eintrag</h3>
        <p className="faint" style={{ marginBottom: 12 }}>
          Warum gefällt dir etwas? Standardmäßig privat; einzeln teilbar.
        </p>
        <div className="stack">
          <textarea
            className="textarea"
            placeholder="Gedanken, Eindrücke, Abschlussnotiz …"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <input
            className="input"
            placeholder="Lieblingsmoment (optional)"
            value={moment}
            onChange={(e) => setMoment(e.target.value)}
          />
          <div>
            <div className="faint" style={{ marginBottom: 6 }}>
              Bewertungsaspekte (frei wählbar, 1–5): z. B. Figuren, Welt, Kampfsystem, Humor
            </div>
            {aspects.map((a, i) => (
              <div key={i} className="row" style={{ marginBottom: 6 }}>
                <span style={{ flex: 1 }}>{a.name}</span>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={a.value}
                  onChange={(e) =>
                    setAspects(aspects.map((x, j) => (j === i ? { ...x, value: Number(e.target.value) } : x)))
                  }
                />
                <span className="badge amber">{a.value}/5</span>
                <button className="btn ghost xs" onClick={() => setAspects(aspects.filter((_, j) => j !== i))} aria-label="Aspekt entfernen">
                  <Icon name="x" size={12} />
                </button>
              </div>
            ))}
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault()
                if (!aspectName.trim()) return
                setAspects([...aspects, { name: aspectName.trim(), value: 3 }])
                setAspectName('')
              }}
            >
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Aspekt hinzufügen …"
                value={aspectName}
                onChange={(e) => setAspectName(e.target.value)}
              />
              <button className="btn sm" type="submit"><Icon name="plus" size={13} /></button>
            </form>
          </div>
          <button className="btn primary" onClick={addEntry} disabled={!text.trim()}>
            Eintrag speichern
          </button>
        </div>
      </div>

      <div className="stack">
        {entry.diary.length === 0 && (
          <Empty title="Noch keine Einträge">
            Halte fest, was dir gefällt – das macht spätere Rankings verständlicher.
          </Empty>
        )}
        {entry.diary.map((d) => (
          <div key={d.id} className="card flat">
            <div className="row between">
              <span className="faint">{formatDate(d.date)}</span>
              <div className="row" style={{ gap: 6 }}>
                <button
                  className={`btn xs${d.shared ? ' primary' : ' ghost'}`}
                  onClick={() =>
                    updateEntry(workId, {
                      diary: entry.diary.map((x) => (x.id === d.id ? { ...x, shared: !x.shared } : x)),
                    })
                  }
                >
                  <Icon name="share" size={11} /> {d.shared ? 'Geteilt' : 'Privat'}
                </button>
                <button
                  className="btn ghost xs"
                  aria-label="Eintrag löschen"
                  onClick={() =>
                    updateEntry(workId, { diary: entry.diary.filter((x) => x.id !== d.id) }, 'Tagebucheintrag gelöscht')
                  }
                >
                  <Icon name="trash" size={12} />
                </button>
              </div>
            </div>
            <p style={{ marginTop: 8, fontSize: 14 }}>{d.text}</p>
            {d.moment && (
              <p className="muted" style={{ marginTop: 6 }}>
                <Icon name="star" size={12} /> Moment: {d.moment}
              </p>
            )}
            {d.aspects && (
              <div className="row" style={{ marginTop: 8, gap: 6 }}>
                {d.aspects.map((a) => (
                  <span key={a.name} className="badge neutral">{a.name} {a.value}/5</span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
