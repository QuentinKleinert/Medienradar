// Bausteine der Werkseite rund um „Was gehört dazu?“:
//   ExtrasCard      – Filme, OVAs, Specials, die zu einer Serie gehören
//   PartOfSeries    – Film/OVA einer Serie zuordnen bzw. Zugehörigkeit zeigen
//   UniverseCard    – was zum selben Universum gehört (gespeichert, AniList, KI)

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { fetchAniListRelations, type AniRelation } from '../lib/api/anilist'
import { useAuth } from '../lib/auth'
import { importWork, runSearch, type SourceState } from '../lib/search'
import {
  attachableSeries,
  adoptSuggestion,
  attachSuggestion,
  bundleInfo,
  defaultExtraKind,
  isMinorSpecial,
  defaultPlacement,
  loadExtraSuggestions,
  parentSeriesOf,
  seasonsOf,
  type ExtraSuggestion,
} from '../lib/series'
import {
  addFilmToCollection,
  collectionStatus,
  createCustomCollection,
  excludeMissingPart,
  excludePart,
  findCollectionForFilm,
  importFilmCollection,
  includeMissingPart,
  resortParts,
  restoreExcludedPart,
  tmdbCollectionId,
} from '../lib/collections'
import { fetchTmdbCollection, type TmdbCollection } from '../lib/api/tmdb'
import { franchiseOfWork } from '../lib/franchises'
import { fetchIgdbEditions, fetchIgdbRelated, type IgdbEditions } from '../lib/api/proxied'
import { combineEditionTitles, mergeEdition, splitEdition } from '../lib/editions'
import { splitExtraNow } from '../lib/extraParts'
import FranchisePick from './FranchisePick'
import GameSeriesPick from './GameSeriesPick'
import BookSeriesPick from './BookSeriesPick'
import MangaSeriesPick from './MangaSeriesPick'
import { isMangaSeriesCandidate, mangaSeriesStart } from '../lib/mangaSeries'
import { bookSeriesQid } from '../lib/bookSeries'
import { gameSeriesOf } from '../lib/gameSeries'
import { EXTRA_STATUS_LABEL, extraStatus, setExtraStatus, type ExtraStatus } from '../lib/extraStatus'
import { useStore, useToasts } from '../lib/store'
import { EXTRA_KIND_LABEL, STATUS_LABEL, type EntryStatus, type ExtraKind, type Work } from '../lib/types'
import { createUniverse, linkWorks, universeOfWork, verifyUniverse } from '../lib/universes'
import {
  DEFAULT_SUB_GROUP,
  doneWord,
  excludedReason,
  subGroupPresets,
  formatRating,
  PARTS_GROUP,
  groupSubEntries,
  normTitle,
  progressEpisodes,
  safePrompt,
  shortTitles,
  SUB_GROUP_PRESETS,
  READ_SERIES_TYPES,
  seriesKindLabel,
  seriesPartsNoun,
  todayISO,
} from '../lib/utils'
import { Cover, Icon, Modal, RatingInput, TypeBadge } from './ui'

const KINDS: ExtraKind[] = ['film', 'ova', 'special']

function PlacementSelect({
  series,
  value,
  onChange,
}: {
  series: Work
  value: number
  onChange: (v: number) => void
}) {
  const seasons = seasonsOf(series)
  return (
    <select className="select sm" value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label="Einordnung">
      {seasons.map((s) => (
        <option key={s} value={s}>
          nach Staffel {s}
        </option>
      ))}
    </select>
  )
}

// ─── Extras einer Serie ──────────────────────────────────────────────────

export function ExtrasCard({ seriesId }: { seriesId: string }) {
  const series = useStore((s) => s.works[seriesId])!
  const works = useStore((s) => s.works)
  const moveExtra = useStore((s) => s.moveExtra)
  const detachExtra = useStore((s) => s.detachExtra)
  const joinExtra = useStore((s) => s.joinExtra)
  const updateEntry = useStore((s) => s.updateEntry)
  const seriesEntry = useStore((s) => s.entries[seriesId])
  const push = useToasts((s) => s.push)
  const [adding, setAdding] = useState(false)
  const [splitting, setSplitting] = useState<string | null>(null)
  const [suggestions, setSuggestions] = useState<ExtraSuggestion[] | 'loading' | 'error' | null>(null)
  const [showMinor, setShowMinor] = useState(false)

  const extras = (series.episodes ?? []).filter((e) => e.extraWorkId)
  const isAnime = series.type === 'anime'
  // Mehrteilige Extras (gleicher extraGroup) als eine Zeile zeigen
  const extraRows = useMemo(() => {
    const rows: { key: string; title: string; parts: typeof extras; split?: boolean }[] = []
    const byGroup = new Map<string, (typeof rows)[number]>()
    for (const e of [...extras].sort((a, b) => (a.extraOrder ?? 0) - (b.extraOrder ?? 0))) {
      // Aufgeteilte OVA (mehrere Folgen desselben Werks) → eine Zeile
      const key = e.extraParts ? `w:${e.extraWorkId}` : e.extraGroup
      if (!key) {
        rows.push({ key: e.id, title: e.name, parts: [e] })
        continue
      }
      let row = byGroup.get(key)
      if (!row) {
        row = { key, title: e.extraParts ? e.extraTitle ?? e.name : e.name, parts: [], split: !!e.extraParts }
        byGroup.set(key, row)
        rows.push(row)
      }
      row.parts.push(e)
    }
    for (const row of rows) {
      if (row.parts.length > 1 && !row.split) {
        row.title = bundleInfo({
          id: 0, title: row.parts[0]!.name, format: '', relation: '', afterSeason: 0,
          parts: row.parts.slice(1).map((p) => ({ id: 0, title: p.name, format: '', relation: '', afterSeason: 0 })),
        }).title
      }
    }
    return rows
  }, [extras])
  const entries = useStore((s) => s.entries)
  const attachExtra = useStore((s) => s.attachExtra)

  // Filme/OVAs aus der eigenen Bibliothek, die dem Titel nach dazugehören
  // (z. B. „El Camino: Ein ‚Breaking Bad‘-Film“ bei Breaking Bad)
  const fromLibrary = useMemo(() => {
    const key = normTitle(series.title)
    if (key.length < 4) return []
    return Object.values(works).filter(
      (w) =>
        w.id !== seriesId &&
        entries[w.id] &&
        (w.type === 'film' || (w.type === 'anime' && seasonsOf(w).length <= 1)) &&
        normTitle(w.title) !== key &&
        normTitle(w.title).includes(key) &&
        !parentSeriesOf(w.id, works),
    )
  }, [works, entries, series.title, seriesId])

  async function loadSuggestions() {
    setSuggestions('loading')
    try {
      setSuggestions(await loadExtraSuggestions(seriesId))
    } catch {
      setSuggestions('error')
    }
  }

  return (
    <div className="card">
      <div className="card-title">
        <h3>Filme, OVAs & Specials</h3>
        <button className="btn sm" onClick={() => setAdding(true)}>
          <Icon name="plus" size={13} /> Hinzufügen
        </button>
      </div>
      <p className="faint" style={{ marginBottom: extras.length ? 12 : 0 }}>
        Gehört ein Film oder eine OVA für dich zur Serie (wie El Camino zu Breaking Bad)?
        Füge ihn hier hinzu – er steht dann wie eine längere Folge in der gewählten Staffel.
      </p>

      {extraRows.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          {extraRows.map((row) => {
            const e = row.parts[0]!
            const child = works[e.extraWorkId!]
            const childIds = [...new Set(row.parts.map((p) => p.extraWorkId!))]
            const canSplit = isAnime && !row.split && row.parts.length === 1 && (e.extraKind === 'ova' || e.extraKind === 'special')
            const apply = (patch: { afterSeason?: number; kind?: ExtraKind; pending?: boolean }) =>
              childIds.forEach((id) => moveExtra(seriesId, id, patch))
            return (
              <div key={row.key} className="extra-row">
                <Cover title={row.split ? row.title : e.name} image={child?.image} size="sm" />
                <div style={{ minWidth: 0, flex: 1 }}>
                  {row.split ? (
                    <Link to={`/werk/${e.extraWorkId}`} className="extra-title">
                      {row.title} <span className="faint">· {row.parts.length} Folgen</span>
                    </Link>
                  ) : row.parts.length > 1 ? (
                    <span className="extra-title">
                      {row.title} <span className="faint">· {row.parts.length} Teile</span>
                    </span>
                  ) : (
                    <Link to={`/werk/${e.extraWorkId}`} className="extra-title">{e.name}</Link>
                  )}
                  <div className="row" style={{ gap: 6, marginTop: 4 }}>
                    {/* Eigener Status – gilt in dieser Serie, das Extra braucht keine eigene Kachel */}
                    {seriesEntry && (() => {
                      const st = extraStatus(series, seriesEntry, childIds)
                      const name = row.parts.length > 1 ? row.title : e.name
                      return (
                        <select
                          className={`select sm extra-status ${st}`}
                          value={st}
                          aria-label="Status"
                          title="Status dieses Extras – gilt hier in der Serie, ohne eigene Kachel in der Bibliothek"
                          onChange={(ev) => {
                            const next = ev.target.value as ExtraStatus
                            setExtraStatus(seriesId, childIds, next)
                            push(
                              next === 'geplant'
                                ? `„${name}“ geplant – ${series.title} steht damit auch unter „Geplant“`
                                : next === 'gesehen'
                                  ? `„${name}“ als gesehen abgehakt`
                                  : `„${name}“ wieder offen`,
                              true,
                            )
                          }}
                        >
                          {(['offen', 'geplant', 'gesehen'] as const).map((k) => (
                            <option key={k} value={k}>{k === 'offen' ? 'Noch offen' : EXTRA_STATUS_LABEL[k]}</option>
                          ))}
                        </select>
                      )
                    })()}
                    <select
                      className="select sm"
                      value={e.extraKind ?? 'special'}
                      onChange={(ev) => apply({ kind: ev.target.value as ExtraKind })}
                      aria-label="Art"
                    >
                      {KINDS.map((k) => (
                        <option key={k} value={k}>{EXTRA_KIND_LABEL[k]}</option>
                      ))}
                    </select>
                    <PlacementSelect series={series} value={e.season} onChange={(v) => apply({ afterSeason: v })} />
                    <button
                      className={`chip sm${e.extraPending ? ' on pending' : ''}`}
                      aria-pressed={!!e.extraPending}
                      title="Erschienen, aber bei dir noch nicht zu sehen (z. B. noch nicht in Deutschland) – zählt erst mit, wenn du es umschaltest oder abhakst"
                      onClick={() => apply({ pending: !e.extraPending })}
                    >
                      {e.extraPending ? 'Vorgemerkt · noch nicht verfügbar' : 'Noch nicht verfügbar?'}
                    </button>
                  </div>
                  {/* Eigene Bewertung für diese OVA / diesen Film (optional) */}
                  {seriesEntry && childIds.length === 1 && (
                    <div className="sub-rating" title="Einzeln bewerten (optional)">
                      <RatingInput
                        compact
                        value={seriesEntry.extraRatings?.[childIds[0]!]}
                        onChange={(v) => {
                          const next = { ...(seriesEntry.extraRatings ?? {}) }
                          if (v == null) delete next[childIds[0]!]
                          else next[childIds[0]!] = v
                          updateEntry(seriesId, { extraRatings: Object.keys(next).length ? next : undefined }, v == null ? 'Bewertung gelöscht' : 'Bewertet')
                        }}
                      />
                    </div>
                  )}
                </div>
                <div className="sub-actions">
                {row.split && (
                  <button
                    className="btn ghost sm"
                    title="Die Folgen wieder als eine Zeile führen"
                    onClick={() => {
                      joinExtra(seriesId, e.extraWorkId!)
                      push(`„${row.title}“ steht wieder als eine Zeile in der Staffel`, true)
                    }}
                  >
                    Als eine Zeile
                  </button>
                )}
                {canSplit && (
                  <button
                    className="btn ghost sm"
                    disabled={splitting === e.extraWorkId}
                    title="Einzelne Folgen mit Titeln laden (z. B. Teil 1 und Teil 2)"
                    onClick={async () => {
                      setSplitting(e.extraWorkId!)
                      const n = await splitExtraNow(seriesId, e.extraWorkId!)
                      setSplitting(null)
                      push(n >= 2 ? `„${e.name}“ in ${n} Folgen aufgeteilt` : `„${e.name}“ hat nur eine Folge`, n >= 2)
                    }}
                  >
                    {splitting === e.extraWorkId ? 'Lädt …' : 'In Folgen aufteilen'}
                  </button>
                )}
                <button
                  className="btn ghost sm"
                  title="Wieder als eigenständiges Werk führen"
                  onClick={() => {
                    childIds.forEach((id) => detachExtra(seriesId, id))
                    push(`„${row.parts.length > 1 ? row.title : e.name}“ gehört nicht mehr zur Serie`, true)
                  }}
                >
                  Lösen
                </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {fromLibrary.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <h4 className="faint" style={{ margin: '0 0 8px', fontSize: 12.5, fontWeight: 600 }}>
            Aus deiner Bibliothek – gehört das dazu?
          </h4>
          <div className="stack" style={{ gap: 6 }}>
            {fromLibrary.map((w) => {
              const placement = defaultPlacement(series, w.year)
              return (
                <div key={w.id} className="extra-row suggestion">
                  <Cover title={w.title} image={w.image} size="sm" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <span className="extra-title">{w.title}</span>
                    <div className="faint" style={{ fontSize: 12 }}>
                      {EXTRA_KIND_LABEL[defaultExtraKind(w)]}
                      {w.year ? ` · ${w.year}` : ''} · nach Staffel {placement} · steht bisher einzeln in der Bibliothek
                    </div>
                  </div>
                  <button
                    className="btn sm"
                    onClick={() => {
                      attachExtra(seriesId, w.id, placement, defaultExtraKind(w))
                      push(`„${w.title}“ gehört jetzt zu ${series.title} – Status und „gesehen“ wurden übernommen`, true)
                    }}
                  >
                    <Icon name="plus" size={13} /> Dazu
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {isAnime && (
        <div style={{ marginTop: 14 }}>
          {suggestions === null && (
            <button className="btn sm ghost" onClick={loadSuggestions}>
              <Icon name="sparkle" size={13} /> OVAs, Filme & Ableger von AniList vorschlagen
            </button>
          )}
          {suggestions === 'loading' && (
            <div className="row" style={{ gap: 8 }}>
              <span className="spinner" /> <span className="faint">Sucht OVAs, Specials und Filme …</span>
            </div>
          )}
          {suggestions === 'error' && (
            <p className="faint">Vorschläge konnten nicht geladen werden – AniList antwortet gerade nicht.</p>
          )}
          {Array.isArray(suggestions) && suggestions.length === 0 && (
            <p className="faint">Keine weiteren OVAs, Specials oder Filme bei AniList gefunden.</p>
          )}
          {Array.isArray(suggestions) && suggestions.some((x) => !x.spinoff && !x.alternate) && (
            <>
              <h4 className="faint" style={{ margin: '4px 0 8px', fontSize: 12.5, fontWeight: 600 }}>
                Vorschläge von AniList
              </h4>
              <div className="stack" style={{ gap: 6 }}>
                {suggestions
                  .filter((x) => !x.spinoff && !x.alternate && (showMinor || !isMinorSpecial(x)))
                  .map((x) => {
                  const b = bundleInfo(x)
                  return (
                    <div key={x.id} className="extra-row suggestion">
                      <Cover title={x.title} image={x.image} size="sm" />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <span className="extra-title">{b.count > 1 ? `${b.title} · ${b.count} Teile` : x.title}</span>
                        <div className="faint" style={{ fontSize: 12 }}>
                          {EXTRA_KIND_LABEL[x.kind]}
                          {x.year ? ` · ab ${x.year}` : ''}
                          {b.count === 1 && x.episodes && x.episodes > 1 ? ` · ${x.episodes} Folgen` : ''}
                          {` · nach Staffel ${x.placement}`}
                        </div>
                        {b.count > 1 && <div className="faint parts-line">{b.partNames.join(' · ')}</div>}
                        {x.sourceSpecial && (
                          <div className="faint" style={{ fontSize: 12, color: 'var(--amber)' }}>
                            Vermutlich schon als Special enthalten: „{x.sourceSpecial}“
                          </div>
                        )}
                      </div>
                      <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                        <button
                          className="btn sm ghost"
                          title="Erschienen, aber bei dir noch nicht verfügbar (z. B. noch nicht in Deutschland) – steht in der Serie, zählt aber noch nicht mit"
                          onClick={() => {
                            attachSuggestion(seriesId, x, true)
                            setSuggestions((list) => (Array.isArray(list) ? list.filter((y) => y.id !== x.id) : list))
                            push(`„${b.title}“ vorgemerkt – zählt mit, sobald du es abhakst`, true)
                          }}
                        >
                          Vormerken
                        </button>
                        <button
                          className="btn sm"
                          onClick={() => {
                            attachSuggestion(seriesId, x)
                            setSuggestions((list) => (Array.isArray(list) ? list.filter((y) => y.id !== x.id) : list))
                            push(
                              `„${b.title}“ hinzugefügt${b.count > 1 ? ` (${b.count} Teile)` : ''} – nach Staffel ${x.placement}`,
                              true,
                            )
                          }}
                        >
                          <Icon name="plus" size={13} /> Dazu
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
              {suggestions.some((x) => !x.spinoff && !x.alternate && isMinorSpecial(x)) && (
                <button className="series-toggle" style={{ marginLeft: 0, marginTop: 6 }} onClick={() => setShowMinor((v) => !v)}>
                  {showMinor ? '▾ Kleine Specials ausblenden' : '▸ '}
                  {!showMinor &&
                    `Kleine Specials anzeigen (${suggestions.filter((x) => !x.spinoff && !x.alternate && isMinorSpecial(x)).length}) – Picture Dramas, DVD-Extras …`}
                </button>
              )}
            </>
          )}
          {Array.isArray(suggestions) && suggestions.some((x) => x.alternate) && (
            <SuggestionGroup
              title="Andere Fassungen & Zeitlinien"
              hint="Neuerzählungen oder Fassungen mit anderem Verlauf (z. B. als Filmreihe). Sie stehen unter dieser Serie in einer eigenen Gruppe – jeder Teil mit eigenem Status und eigener Bewertung."
              items={suggestions.filter((x) => x.alternate)}
              group="Alternative Zeitlinie"
              seriesId={seriesId}
              seriesTitle={series.title}
              onDone={(id) =>
                setSuggestions((list) => (Array.isArray(list) ? list.map((y) => (y.id === id ? { ...y, linked: true } : y)) : list))
              }
            />
          )}
          {Array.isArray(suggestions) && suggestions.some((x) => x.spinoff) && (
            <SuggestionGroup
              title="Ableger-Serien"
              hint="Eigenständige Serien mit eigenen Folgen (z. B. dieselben Ereignisse aus einer anderen Sicht). Sie behalten eigenen Fortschritt und eigene Bewertung, stehen in der Bibliothek aber unter dieser Serie statt als eigene Kachel."
              items={suggestions.filter((x) => x.spinoff)}
              group="Ableger"
              seriesId={seriesId}
              seriesTitle={series.title}
              onDone={(id) =>
                setSuggestions((list) => (Array.isArray(list) ? list.map((y) => (y.id === id ? { ...y, linked: true } : y)) : list))
              }
            />
          )}
        </div>
      )}

      {adding && <AddExtraModal seriesId={seriesId} onClose={() => setAdding(false)} />}
    </div>
  )
}

// Vorschläge, die als eigene Einträge unter der Serie landen (Ableger, Zeitlinien)
function SuggestionGroup({
  title,
  hint,
  items,
  group,
  seriesId,
  seriesTitle,
  onDone,
}: {
  title: string
  hint: string
  items: ExtraSuggestion[]
  group: string
  seriesId: string
  seriesTitle: string
  onDone: (id: number) => void
}) {
  const push = useToasts((s) => s.push)
  return (
    <>
      <h4 className="faint" style={{ margin: '14px 0 4px', fontSize: 12.5, fontWeight: 600 }}>{title}</h4>
      <p className="faint" style={{ marginBottom: 8, fontSize: 12.5 }}>{hint}</p>
      <div className="stack" style={{ gap: 6 }}>
        {items.map((x) => {
          const b = bundleInfo(x)
          return (
            <div key={x.id} className="extra-row suggestion">
              <Cover title={x.title} image={x.image} size="sm" />
              <div style={{ minWidth: 0, flex: 1 }}>
                <span className="extra-title">{b.count > 1 ? `${b.title} · ${b.count} Teile` : x.title}</span>
                <div className="faint" style={{ fontSize: 12 }}>
                  {group}
                  {x.year ? ` · ab ${x.year}` : ''}
                  {b.count === 1 && x.episodes ? ` · ${x.episodes} ${x.episodes === 1 ? 'Folge' : 'Folgen'}` : ''}
                </div>
                {b.count > 1 && <div className="faint parts-line">{b.partNames.join(' · ')}</div>}
              </div>
              {x.linked ? (
                <span className="badge green">
                  <Icon name="check" size={11} /> Eingeordnet
                </span>
              ) : (
                <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                  {(['abgeschlossen', 'geplant'] as const).map((status) => (
                    <button
                      key={status}
                      className={`btn sm${status === 'abgeschlossen' ? '' : ' ghost'}`}
                      title={
                        status === 'abgeschlossen'
                          ? `Gesehen – unter „${group}“ bei dieser Serie eintragen`
                          : `Will ich noch schauen – unter „${group}“ bei dieser Serie eintragen`
                      }
                      onClick={() => {
                        adoptSuggestion(seriesId, x, status, group)
                        onDone(x.id)
                        push(`„${b.title}“ steht jetzt unter ${seriesTitle} („${group}“)`, true)
                      }}
                    >
                      {status === 'abgeschlossen' ? (
                        <>
                          <Icon name="check" size={13} /> Kenne ich
                        </>
                      ) : (
                        <>
                          <Icon name="plus" size={13} /> Merken
                        </>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

// Film/OVA suchen und an die Serie hängen
function AddExtraModal({ seriesId, onClose }: { seriesId: string; onClose: () => void }) {
  const series = useStore((s) => s.works[seriesId])!
  const attachExtra = useStore((s) => s.attachExtra)
  const push = useToasts((s) => s.push)
  const [query, setQuery] = useState(series.title)
  const [pendingOnly, setPendingOnly] = useState(false)
  const [sources, setSources] = useState<Record<string, SourceState>>({})
  const cancelRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const q = query.trim()
    cancelRef.current?.()
    if (q.length < 2) {
      setSources({})
      return
    }
    const timer = setTimeout(() => {
      setSources({})
      cancelRef.current = runSearch(q, 'alle', (st) => setSources((prev) => ({ ...prev, [st.key]: st })))
    }, 300)
    return () => clearTimeout(timer)
  }, [query])

  const results = useMemo(() => {
    const seen = new Set<string>()
    const out: Work[] = []
    for (const st of Object.values(sources)) {
      for (const w of st.works) {
        if (!['film', 'anime', 'serie'].includes(w.type)) continue
        const k = `${w.type}:${normTitle(w.title)}`
        if (seen.has(k) || normTitle(w.title) === normTitle(series.title)) continue
        seen.add(k)
        out.push(w)
      }
    }
    // Filme zuerst – meist ist genau so etwas gesucht
    return out.sort((a, b) => Number(b.type === 'film') - Number(a.type === 'film')).slice(0, 20)
  }, [sources, series.title])
  const loading = Object.values(sources).some((s) => s.loading)

  function add(w: Work) {
    const childId = importWork(w)
    const child = useStore.getState().works[childId] ?? w
    const placement = defaultPlacement(series, child.year)
    const { movedEntry } = attachExtra(seriesId, childId, placement, defaultExtraKind(child), pendingOnly)
    push(
      `„${child.title}“ ${pendingOnly ? 'vorgemerkt bei' : 'gehört jetzt zu'} ${series.title} (nach Staffel ${placement})` +
        (movedEntry ? ' – der eigene Eintrag liegt im Papierkorb' : ''),
      true,
    )
    onClose()
  }

  return (
    <Modal title={`Zu „${series.title}“ hinzufügen`} onClose={onClose} wide>
      <div className="search-box" style={{ marginBottom: 12 }}>
        <Icon name="search" size={18} />
        <input
          autoFocus
          placeholder="Film, OVA oder Special suchen …"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Suche"
        />
        {loading && <span className="spinner" aria-label="Sucht" />}
      </div>
      <p className="faint" style={{ marginBottom: 10 }}>
        Die Einordnung („nach Staffel …“) wird aus dem Erscheinungsjahr geschätzt und lässt
        sich danach ändern.
      </p>
      <label className="row" style={{ gap: 8, marginBottom: 12, cursor: 'pointer', flexWrap: 'nowrap' }}>
        <input type="checkbox" checked={pendingOnly} onChange={(e) => setPendingOnly(e.target.checked)} />
        <span className="muted">
          Nur vormerken – erschienen, aber bei mir noch nicht verfügbar (z. B. noch nicht in
          Deutschland). Zählt erst mit, wenn ich es abhake.
        </span>
      </label>
      <div className="stack" style={{ gap: 6, maxHeight: '55vh', overflowY: 'auto' }}>
        {results.map((w) => (
          <button key={`${w.external.source}:${w.external.id}`} className="extra-row pick" onClick={() => add(w)}>
            <Cover title={w.title} image={w.image} size="sm" />
            <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
              <span className="extra-title">{w.title}</span>
              <div className="row" style={{ gap: 6, marginTop: 3 }}>
                <TypeBadge type={w.type} />
                {w.year && <span className="faint">{w.year}</span>}
              </div>
            </div>
            <span className="btn sm primary">
              <Icon name="plus" size={13} /> Dazu
            </span>
          </button>
        ))}
        {!loading && query.trim().length >= 2 && results.length === 0 && (
          <p className="muted">Nichts gefunden – probier einen anderen Titel.</p>
        )}
      </div>
    </Modal>
  )
}

// ─── Teil einer Serie (Sicht des Films/der OVA) ──────────────────────────

// Kopf der Werkseite eines angehängten Extras (z. B. „The Terminal List: Dark
// Wolf“ unter The Terminal List): Planen, Abhaken und Bewerten gelten in der
// Hauptserie – das Extra bekommt keine eigene Kachel in der Bibliothek
export function AttachedExtraStatus({ workId, seriesId }: { workId: string; seriesId: string }) {
  const series = useStore((s) => s.works[seriesId])
  const seriesEntry = useStore((s) => s.entries[seriesId])
  const work = useStore((s) => s.works[workId])
  const updateEntry = useStore((s) => s.updateEntry)
  const push = useToasts((s) => s.push)
  if (!series || !work || !seriesEntry) return null
  const placement = series.episodes?.find((e) => e.extraWorkId === workId)?.season
  const st = extraStatus(series, seriesEntry, [workId])
  const set = (next: ExtraStatus, msg: string) => {
    setExtraStatus(seriesId, [workId], next)
    push(msg, true)
  }
  return (
    <div className="stack" style={{ gap: 10, marginTop: 14 }}>
      <div className="row" style={{ gap: 8 }}>
        {st === 'offen' && (
          <>
            <button className="btn primary" onClick={() => set('geplant', `„${work.title}“ geplant – steht bei ${series.title}`)}>
              <Icon name="plus" size={15} /> Als geplant merken
            </button>
            <button className="btn" onClick={() => set('gesehen', `„${work.title}“ als gesehen abgehakt`)}>
              <Icon name="check" size={15} /> Schon gesehen
            </button>
          </>
        )}
        {st === 'geplant' && (
          <>
            <span className="badge neutral">Geplant</span>
            <button className="btn" onClick={() => set('gesehen', `„${work.title}“ als gesehen abgehakt`)}>
              <Icon name="check" size={15} /> Gesehen
            </button>
            <button className="btn ghost sm" onClick={() => set('offen', `„${work.title}“ nicht mehr geplant`)}>
              Nicht mehr geplant
            </button>
          </>
        )}
        {st === 'gesehen' && (
          <>
            <span className="badge green">
              <Icon name="check" size={12} /> Gesehen
            </span>
            <button className="btn ghost sm" onClick={() => set('offen', `„${work.title}“ wieder offen`)}>
              Zurücksetzen
            </button>
          </>
        )}
        <span className="season-rating" title="Einzeln bewerten (optional) – zählt bei der Serie">
          Bewerten
          <RatingInput
            compact
            value={seriesEntry.extraRatings?.[workId]}
            onChange={(v) => {
              const next = { ...(seriesEntry.extraRatings ?? {}) }
              if (v == null) delete next[workId]
              else next[workId] = v
              updateEntry(seriesId, { extraRatings: Object.keys(next).length ? next : undefined }, v == null ? 'Bewertung gelöscht' : 'Bewertet')
            }}
          />
        </span>
      </div>
      <p className="faint">
        Gehört bei dir zu <Link to={`/werk/${seriesId}`}>{series.title}</Link>
        {placement != null ? ` (nach Staffel ${placement})` : ''} – Status und Bewertung gelten dort, ohne
        eigene Kachel in der Bibliothek.
      </p>
    </div>
  )
}

export function PartOfSeries({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const works = useStore((s) => s.works)
  const hasEntry = useStore((s) => !!s.entries[workId])
  const detachExtra = useStore((s) => s.detachExtra)
  const push = useToasts((s) => s.push)
  const [picking, setPicking] = useState(false)

  const entry = useStore((s) => s.entries[workId])
  const setEntryParent = useStore((s) => s.setEntryParent)
  const parent = parentSeriesOf(workId, works)
  const placement = parent?.episodes?.find((e) => e.extraWorkId === workId)?.season
  const underSeries = entry?.parentWorkId ? works[entry.parentWorkId] : undefined

  if (underSeries) {
    return (
      <div className="card part-of">
        <h3 style={{ marginBottom: 8 }}>
          {underSeries.isCollection && underSeries.type === 'spiel'
            ? 'Teil der Spielereihe'
            : underSeries.isCollection && underSeries.type === 'buch'
            ? entry?.subGroup === PARTS_GROUP ? 'Band der Buchreihe' : `${entry?.subGroup?.trim() || 'Zusatzband'} der Buchreihe`
            : underSeries.isCollection && READ_SERIES_TYPES.includes(underSeries.type)
            ? entry?.subGroup === PARTS_GROUP ? `Teil der ${seriesKindLabel(underSeries.type)}` : `${entry?.subGroup?.trim() || 'Ableger'} der ${seriesKindLabel(underSeries.type)}`
            : underSeries.isCollection
            ? entry?.subGroup === PARTS_GROUP
              ? 'Teil der Filmreihe'
              : `${entry?.subGroup?.trim() || 'Ableger'} der Filmreihe`
            : underSeries.type === 'spiel'
              ? `${entry?.subGroup?.trim() || 'Version'} – gehört zu`
              : `${entry?.subGroup?.trim() || 'Ableger'} einer Serie`}
        </h3>
        <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
          <Cover title={underSeries.title} image={underSeries.image} size="sm" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <Link to={`/werk/${underSeries.id}`}><strong>{underSeries.title}</strong></Link>
            <div className="faint">
              {underSeries.type === 'spiel'
                ? `steht in deiner Bibliothek unter ${underSeries.isCollection ? 'dieser Reihe' : 'diesem Spiel'} – eigener Status und eigene Bewertung bleiben`
                : underSeries.isCollection
                  ? 'steht in deiner Bibliothek unter dieser Reihe – eigener Status, Fortschritt und eigene Bewertung bleiben'
                  : 'steht in deiner Bibliothek unter dieser Serie – eigener Fortschritt bleibt'}
            </div>
          </div>
          <button
            className="btn ghost sm"
            onClick={() => {
              setEntryParent(workId, undefined)
              push(`„${work.title}“ steht wieder als eigene Kachel in der Bibliothek`, true)
            }}
          >
            Eigenständig
          </button>
        </div>
      </div>
    )
  }

  // Nur für Filme und einzelne Anime-Einträge (OVAs, Specials) sinnvoll
  // Hat das Werk selbst untergeordnete Ableger, ist es eine Hauptserie
  const hasOwnSubs = Object.values(useStore.getState().entries).some((e) => e.parentWorkId === workId)
  if (!parent && (hasOwnSubs || !['film', 'anime', 'serie'].includes(work.type))) return null

  if (parent) {
    return (
      <div className="card part-of">
        <h3 style={{ marginBottom: 8 }}>Teil einer Serie</h3>
        <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
          <Cover title={parent.title} image={parent.image} size="sm" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <Link to={`/werk/${parent.id}`}><strong>{parent.title}</strong></Link>
            <div className="faint">nach Staffel {placement} · wird dort wie eine Folge abgehakt</div>
          </div>
          <button
            className="btn ghost sm"
            onClick={() => {
              detachExtra(parent.id, workId)
              push(`„${work.title}“ ist wieder eigenständig`, true)
            }}
          >
            Lösen
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="card flat">
      <div className="row between">
        <span className="muted" style={{ flex: '1 1 240px' }}>
          {work.type === 'film'
            ? 'Gehört der Film für dich zu einer Filmreihe (z. B. „James Bond – Daniel Craig“) oder als lange Folge zu einer Serie?'
            : 'Gehört das für dich zu einer Serie – etwa als lange Folge oder als Ableger, der unter der Hauptserie stehen soll?'}
        </span>
        <button className="btn sm" onClick={() => setPicking(true)}>
          <Icon name="layers" size={13} /> {work.type === 'film' ? 'Zu Reihe oder Serie hinzufügen' : 'Zu einer Serie hinzufügen'}
        </button>
      </div>
      {picking && <PickSeriesModal child={work} hasEntry={hasEntry} onClose={() => setPicking(false)} />}
    </div>
  )
}

function PickSeriesModal({ child, hasEntry, onClose }: { child: Work; hasEntry: boolean; onClose: () => void }) {
  const attachExtra = useStore((s) => s.attachExtra)
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()
  const [filter, setFilter] = useState('')
  // Film/OVA → ein Häkchen in der Serie; Serie mit eigenen Folgen → Ableger darunter
  const manyEpisodes = (child.episodes?.filter((e) => e.number != null).length ?? 0) > 1 || (child.totalUnits ?? 0) > 1
  const [mode, setMode] = useState<'reihe' | 'extra' | 'ableger'>(
    child.type === 'film' ? 'reihe' : manyEpisodes ? 'ableger' : 'extra',
  )
  // Filmreihen in der Bibliothek (für Modus „Zu einer Filmreihe“)
  const collectionCandidates = useMemo(() => {
    const { works: ws, entries: es } = useStore.getState()
    return Object.values(ws)
      .filter((w) => w.isCollection && w.type === 'film' && es[w.id] && !es[w.id]!.parentWorkId && w.id !== child.id)
      .sort((a, b) => a.title.localeCompare(b.title))
  }, [child.id])
  const extraCandidates = useMemo(() => attachableSeries(child.id), [child.id])
  // Als Ableger auch unter eine Filmreihe (z. B. Ballerina → John Wick Filmreihe)
  const ablegerCandidates = useMemo(() => {
    const { works: ws, entries: es } = useStore.getState()
    return Object.values(ws)
      .filter(
        (w) =>
          w.id !== child.id &&
          es[w.id] &&
          !es[w.id]!.parentWorkId &&
          (w.type === 'serie' || w.type === 'anime' || (w.isCollection && w.type === 'film')),
      )
      .sort((a, b) => a.title.localeCompare(b.title))
  }, [child.id])
  const candidates = mode === 'reihe' ? collectionCandidates : mode === 'ableger' ? ablegerCandidates : extraCandidates
  // Passende Serie vorschlagen (Titel beginnt gleich, z. B. „Peaky Blinders“)
  const guess = candidates.find((s) => {
    const a = normTitle(child.title)
    const b = normTitle(s.title)
    return a.startsWith(b) || b.startsWith(a.split(' ').slice(0, 2).join(' '))
  })
  const [seriesId, setSeriesId] = useState<string | undefined>(guess?.id)
  const series = candidates.find((s) => s.id === seriesId)
  const [placement, setPlacement] = useState<number | null>(null)
  const [kind, setKind] = useState<ExtraKind>(defaultExtraKind(child))
  const shown = candidates.filter((s) => !filter.trim() || normTitle(s.title).includes(normTitle(filter)))

  function newCollection() {
    // Vorschlag: Titel vor dem Untertitel („James Bond 007 - Skyfall“ → „James Bond 007“)
    const suggestion = child.title.split(/\s[-–:]\s|:\s/)[0]?.trim() || child.title
    const name = safePrompt('Name der neuen Filmreihe (z. B. „James Bond – Daniel Craig“):', suggestion)
    if (!name?.trim()) return
    const id = createCustomCollection(name.trim(), child.id)
    push(`Filmreihe „${name.trim()}“ angelegt – weitere Filme fügst du dort über „Hinzufügen“ dazu`, true)
    onClose()
    navigate(`/werk/${id}`)
  }
  const effectivePlacement = series ? (placement ?? defaultPlacement(series, child.year)) : 1

  return (
    <Modal title={child.type === 'film' ? 'Zu einer Reihe oder Serie hinzufügen' : 'Zu einer Serie hinzufügen'} onClose={onClose}>
      <div className={`mode-pick${child.type === 'film' ? ' three' : ''}`} role="radiogroup" aria-label="Wie soll es dazugehören?">
        {child.type === 'film' && (
          <button
            className={`mode-option${mode === 'reihe' ? ' on' : ''}`}
            role="radio"
            aria-checked={mode === 'reihe'}
            onClick={() => {
              setMode('reihe')
              setSeriesId(undefined)
            }}
          >
            <strong>Zu einer Filmreihe</strong>
            <span className="faint">Ein Eintrag für mehrere Filme – z. B. „James Bond – Daniel Craig“</span>
          </button>
        )}
        <button
          className={`mode-option${mode === 'extra' ? ' on' : ''}`}
          role="radio"
          aria-checked={mode === 'extra'}
          onClick={() => setMode('extra')}
        >
          <strong>Als Extra einhängen</strong>
          <span className="faint">Ein Häkchen in einer Staffel – für Filme, OVAs, Specials</span>
        </button>
        <button
          className={`mode-option${mode === 'ableger' ? ' on' : ''}`}
          role="radio"
          aria-checked={mode === 'ableger'}
          onClick={() => setMode('ableger')}
        >
          <strong>Als Ableger unterordnen</strong>
          <span className="faint">Eigene Folgen & Bewertung, steht in der Bibliothek unter der Serie</span>
        </button>
      </div>
      {mode === 'reihe' && (
        <button className="btn sm" style={{ marginBottom: 12 }} onClick={newCollection}>
          <Icon name="plus" size={13} /> Neue Filmreihe mit diesem Film …
        </button>
      )}
      {candidates.length === 0 ? (
        <p className="muted">
          {mode === 'reihe'
            ? 'Noch keine Filmreihe in deiner Bibliothek – leg oben eine neue an oder übernimm eine über die Suche (z. B. „James Bond“).'
            : 'In deiner Bibliothek ist noch keine passende Serie. Füge zuerst die Serie hinzu (z. B. über die Suche).'}
        </p>
      ) : (
        <>
          <input
            className="input"
            placeholder={mode === 'reihe' ? 'Filmreihe aus deiner Bibliothek suchen …' : 'Serie aus deiner Bibliothek suchen …'}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            style={{ marginBottom: 10 }}
            autoFocus
          />
          <div className="stack" style={{ gap: 6, maxHeight: '38vh', overflowY: 'auto', marginBottom: 14 }}>
            {shown.map((s) => (
              <button
                key={s.id}
                className={`extra-row pick${s.id === seriesId ? ' on' : ''}`}
                onClick={() => {
                  setSeriesId(s.id)
                  setPlacement(null)
                }}
              >
                <Cover title={s.title} image={s.image} size="sm" />
                <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                  <span className="extra-title">{s.title}</span>
                  <div className="faint" style={{ fontSize: 12 }}>
                    {s.isCollection ? 'Filmreihe' : `${seasonsOf(s).length} Staffeln`}
                    {s.year ? ` · ab ${s.year}` : ''}
                  </div>
                </div>
                {s.id === seriesId && <Icon name="check" size={15} />}
              </button>
            ))}
          </div>
          {series && mode === 'extra' && (
            <div className="row" style={{ gap: 8, marginBottom: 12 }}>
              <span className="muted">„{child.title}“ als</span>
              <select className="select sm" value={kind} onChange={(e) => setKind(e.target.value as ExtraKind)}>
                {KINDS.map((k) => (
                  <option key={k} value={k}>{EXTRA_KIND_LABEL[k]}</option>
                ))}
              </select>
              <PlacementSelect series={series} value={effectivePlacement} onChange={setPlacement} />
            </div>
          )}
          {hasEntry && mode === 'extra' && (
            <p className="faint" style={{ marginBottom: 12 }}>
              Der eigene Bibliothekseintrag dieses Werks wird dabei in die Serie übernommen
              (gesehen bleibt gesehen) und landet im Papierkorb.
            </p>
          )}
          {mode === 'ableger' && (
            <p className="faint" style={{ marginBottom: 12 }}>
              {hasEntry
                ? 'Status, Fortschritt und Bewertung bleiben erhalten – nur die eigene Kachel verschwindet.'
                : 'Wird als „geplant“ eingetragen; den Status änderst du danach auf der Seite oder unter „Ableger“.'}
            </p>
          )}
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button className="btn ghost" onClick={onClose}>Abbrechen</button>
            <button
              className="btn primary"
              disabled={!series}
              onClick={() => {
                if (!series) return
                if (mode === 'reihe') {
                  addFilmToCollection(child.id, series.id)
                  push(`„${child.title}“ steht jetzt in „${series.title}“`, true)
                  onClose()
                  navigate(`/werk/${series.id}`)
                  return
                }
                if (mode === 'ableger') {
                  const st = useStore.getState()
                  if (!st.entries[child.id]) st.addToLibrary(child, 'geplant')
                  linkWorks(series, useStore.getState().works[child.id] ?? child)
                  useStore.getState().setEntryParent(child.id, series.id)
                  push(`„${child.title}“ steht jetzt als Ableger unter ${series.title}`, true)
                  onClose()
                  return
                }
                attachExtra(series.id, child.id, effectivePlacement, kind)
                push(`„${child.title}“ gehört jetzt zu ${series.title} (nach Staffel ${effectivePlacement})`, true)
                onClose()
                navigate(`/werk/${series.id}`)
              }}
            >
              Hinzufügen
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

// ─── Universum ───────────────────────────────────────────────────────────

const RELATION_DE: Record<string, string> = {
  SEQUEL: 'Fortsetzung',
  PREQUEL: 'Vorgeschichte',
  SIDE_STORY: 'Nebengeschichte',
  SPIN_OFF: 'Ableger',
  ALTERNATIVE: 'Alternative Fassung',
  PARENT: 'Hauptwerk',
  SUMMARY: 'Zusammenfassung',
  ADAPTATION: 'Adaption',
  SOURCE: 'Vorlage',
  COMPILATION: 'Zusammenschnitt',
  CONTAINS: 'Enthält',
  OTHER: 'Sonstiges',
  CHARACTER: 'Gemeinsame Figuren',
}

export function UniverseCard({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const universes = useStore((s) => s.universes)
  const session = useAuth((s) => s.session)
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()
  const [building, setBuilding] = useState<'idle' | 'ki' | 'pruefen'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [related, setRelated] = useState<AniRelation[] | null>(null)

  const universe = universeOfWork(work, universes, works)
  const isAniList = work.type === 'anime' || work.type === 'manga' || work.type === 'lightnovel'

  const [linking, setLinking] = useState(false)

  // Bei Anime/Manga: Verknüpfungen von AniList
  useEffect(() => {
    if (!isAniList) return
    let cancelled = false
    fetchAniListRelations(work)
      .then((r) => !cancelled && setRelated(r))
      .catch(() => !cancelled && setRelated([]))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work.id])

  async function build() {
    setError(null)
    setBuilding('ki')
    const name = work.seriesName || work.title
    const r = await createUniverse(name)
    if (!r.universe) {
      setBuilding('idle')
      setError(r.needsLogin ? 'Für die KI bitte anmelden.' : (r.error ?? 'Fehler'))
      return
    }
    setBuilding('pruefen')
    const { found, total } = await verifyUniverse(r.universe)
    setBuilding('idle')
    push(`Universum „${r.universe.name}“ angelegt${total ? ` – ${found} von ${total} Titeln geprüft` : ''}`)
  }

  const others = universe ? universe.workIds.filter((id) => id !== workId && works[id]).map((id) => works[id]!) : []

  return (
    <div className="card">
      <div className="card-title">
        <h3>
          <Icon name="universe" size={15} /> Was gehört dazu?
        </h3>
        <div className="row" style={{ gap: 10 }}>
          <button className="btn ghost sm" onClick={() => setLinking(true)} title="Ableger, Vorgeschichte, Buch … von Hand verknüpfen">
            <Icon name="link" size={13} /> Verknüpfen
          </button>
          {universe && (
            <Link to={`/universen?u=${universe.id}`} className="faint">
              Reihenfolgen →
            </Link>
          )}
        </div>
      </div>

      {universe ? (
        <>
          <p className="faint" style={{ marginBottom: 10 }}>
            Universum „{universe.name}“ · {universe.workIds.length} Werke
            {universe.aiGenerated ? ' · KI-Vorschlag' : ''}
          </p>
          <div className="related-grid">
            {others.slice(0, 12).map((w) => (
              <Link key={w.id} to={`/werk/${w.id}`} className="related-item">
                <Cover title={w.title} image={w.image} size="sm" />
                <span className="related-title clamp-2">{w.title}</span>
                <span className="row" style={{ gap: 4 }}>
                  <TypeBadge type={w.type} />
                  {entries[w.id] && <span className="badge green" title="In deiner Bibliothek">✓</span>}
                </span>
              </Link>
            ))}
          </div>
          {others.length > 12 && (
            <Link to={`/universen?u=${universe.id}`} className="faint" style={{ display: 'block', marginTop: 8 }}>
              … und {others.length - 12} weitere
            </Link>
          )}
          {isAniList && related && related.length > 0 && (
            <>
              <p className="faint" style={{ margin: '14px 0 10px' }}>Außerdem laut AniList verknüpft:</p>
              <div className="related-grid">
                {related.slice(0, 8).map((r) => (
                  <button
                    key={r.work.external.id}
                    className="related-item"
                    onClick={() => navigate(`/werk/${importWork(r.work)}`)}
                  >
                    <Cover title={r.work.title} image={r.work.image} size="sm" />
                    <span className="related-title clamp-2">{r.work.title}</span>
                    <span className="faint" style={{ fontSize: 11.5 }}>{RELATION_DE[r.relation] ?? r.relation}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      ) : (
        <>
          {isAniList && related === null && (
            <div className="row" style={{ gap: 8, marginBottom: 10 }}>
              <span className="spinner" /> <span className="faint">Sucht Verknüpfungen bei AniList …</span>
            </div>
          )}
          {isAniList && related && related.length > 0 && (
            <>
              <p className="faint" style={{ marginBottom: 10 }}>Laut AniList verknüpft:</p>
              <div className="related-grid" style={{ marginBottom: 12 }}>
                {related.slice(0, 12).map((r) => (
                  <button
                    key={r.work.external.id}
                    className="related-item"
                    onClick={() => navigate(`/werk/${importWork(r.work)}`)}
                  >
                    <Cover title={r.work.title} image={r.work.image} size="sm" />
                    <span className="related-title clamp-2">{r.work.title}</span>
                    <span className="faint" style={{ fontSize: 11.5 }}>{RELATION_DE[r.relation] ?? r.relation}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          <p className="faint" style={{ marginBottom: 10 }}>
            {isAniList
              ? 'Für das ganze Franchise mit Spielen, Filmen und Reihenfolgen:'
              : 'Welche Filme, Serien, Spiele oder Bücher gehören noch dazu – etwa El Camino und Better Call Saul zu Breaking Bad?'}
          </p>
          <button className="btn sm" onClick={build} disabled={building !== 'idle' || !session}>
            <Icon name="sparkle" size={13} />{' '}
            {building === 'ki'
              ? 'KI stellt zusammen …'
              : building === 'pruefen'
                ? 'Titel werden geprüft …'
                : 'Universum zusammenstellen'}
          </button>
          {!session && <p className="faint" style={{ marginTop: 6 }}>Die KI-Funktion braucht ein Konto.</p>}
          {error && <p style={{ color: 'var(--red)', fontSize: 13, marginTop: 6 }}>{error}</p>}
          <p className="faint" style={{ marginTop: 8 }}>
            Oder ohne KI: mit „Verknüpfen“ oben selbst festlegen, was zusammengehört.
          </p>
        </>
      )}
      {linking && <LinkWorkModal base={work} onClose={() => setLinking(false)} />}
    </div>
  )
}

// Werk suchen und mit dem aktuellen verknüpfen (gleiches Universum)
function LinkWorkModal({ base, onClose }: { base: Work; onClose: () => void }) {
  const push = useToasts((s) => s.push)
  const [query, setQuery] = useState(base.title)
  const [sources, setSources] = useState<Record<string, SourceState>>({})
  const cancelRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const q = query.trim()
    cancelRef.current?.()
    if (q.length < 2) {
      setSources({})
      return
    }
    const timer = setTimeout(() => {
      setSources({})
      cancelRef.current = runSearch(q, 'alle', (st) => setSources((prev) => ({ ...prev, [st.key]: st })))
    }, 300)
    return () => clearTimeout(timer)
  }, [query])

  const results = useMemo(() => {
    const seen = new Set<string>()
    const out: Work[] = []
    for (const st of Object.values(sources)) {
      for (const w of st.works) {
        const k = `${w.type}:${normTitle(w.title)}:${w.year ?? ''}`
        if (seen.has(k) || (w.type === base.type && normTitle(w.title) === normTitle(base.title))) continue
        seen.add(k)
        out.push(w)
      }
    }
    return out.slice(0, 24)
  }, [sources, base.title, base.type])
  const loading = Object.values(sources).some((s) => s.loading)

  return (
    <Modal title={`Mit „${base.title}“ verknüpfen`} onClose={onClose} wide>
      <div className="search-box" style={{ marginBottom: 12 }}>
        <Icon name="search" size={18} />
        <input
          autoFocus
          placeholder="Ableger, Vorgeschichte, Film, Buch, Spiel …"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Suche"
        />
        {loading && <span className="spinner" aria-label="Sucht" />}
      </div>
      <p className="faint" style={{ marginBottom: 12 }}>
        Für eigenständige Werke mit eigener Handlung oder eigenen Staffeln – etwa einen
        Ableger wie „The Terminal List: Dark Wolf“. Filme oder OVAs, die du wie eine Folge
        mitschaust, ordnest du besser unter „Fortschritt“ der Serie zu.
      </p>
      <div className="stack" style={{ gap: 6, maxHeight: '55vh', overflowY: 'auto' }}>
        {results.map((w) => (
          <button
            key={`${w.external.source}:${w.external.id}`}
            className="extra-row pick"
            onClick={() => {
              const id = importWork(w)
              const other = useStore.getState().works[id] ?? w
              const u = linkWorks(useStore.getState().works[base.id] ?? base, other)
              push(`„${other.title}“ mit „${base.title}“ verknüpft (Universum „${u.name}“)`, true)
              onClose()
            }}
          >
            <Cover title={w.title} image={w.image} size="sm" />
            <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
              <span className="extra-title">{w.title}</span>
              <div className="row" style={{ gap: 6, marginTop: 3 }}>
                <TypeBadge type={w.type} />
                {w.year && <span className="faint">{w.year}</span>}
              </div>
            </div>
            <span className="btn sm primary">
              <Icon name="link" size={13} /> Verknüpfen
            </span>
          </button>
        ))}
        {!loading && query.trim().length >= 2 && results.length === 0 && (
          <p className="muted">Nichts gefunden – probier einen anderen Titel.</p>
        )}
      </div>
    </Modal>
  )
}

// ─── Ableger, die unter dieser Serie stehen ──────────────────────────────
// Eigene Werke mit eigenem Status und Fortschritt, die in der Bibliothek
// nicht als eigene Kachel erscheinen, sondern unter der Hauptserie.

export function SubEntriesCard({ parentId }: { parentId: string }) {
  const parent = useStore((s) => s.works[parentId])!
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const universes = useStore((s) => s.universes)
  const updateEntry = useStore((s) => s.updateEntry)
  const setEntryParent = useStore((s) => s.setEntryParent)
  const push = useToasts((s) => s.push)

  const [adding, setAdding] = useState(false)
  const subs = Object.values(entries).filter((e) => e.parentWorkId === parentId && works[e.workId])
  const groups = groupSubEntries(subs)
  const ownEntry = entries[parentId]

  // Filmreihe von TMDB: Reihenfolge (Teil-Nummern) und Filme, die bei dir fehlen
  const coll = parent.isCollection ? tmdbCollectionId(parent) : null
  const [tmdb, setTmdb] = useState<TmdbCollection | null>(null)
  const [excluding, setExcluding] = useState<{ title: string; seen: boolean; run: (seen: boolean) => void } | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const franchise = franchiseOfWork(parent)
  const [pickFranchise, setPickFranchise] = useState(false)
  const navigate = useNavigate()

  // Spiele: Original ↔ Remake/Remaster laut IGDB (ARK: Survival Evolved ↔ Ascended)
  const isGame = parent.type === 'spiel'
  const isGameSeries = isGame && !!parent.isCollection
  const isBookSeries = !!parent.isCollection && parent.type === 'buch'
  // Manga, Light Novels, Web Novels, Comics als Reihe
  const isReadSeries = !!parent.isCollection && READ_SERIES_TYPES.includes(parent.type)
  const readStart = isReadSeries ? mangaSeriesStart(parent) : undefined
  const [pickBooks, setPickBooks] = useState(false)
  const [pickManga, setPickManga] = useState(false)
  const [pickParts, setPickParts] = useState(false)
  const [related, setRelated] = useState<{ work: Work; group: string; parentIs?: string }[]>([])
  const [editionInfo, setEditionInfo] = useState<IgdbEditions | null>(null)
  const [merging, setMerging] = useState<{ work: Work; de?: string } | null>(null)
  useEffect(() => {
    setRelated([])
    setEditionInfo(null)
    const gid = isGame && parent.external.source === 'igdb' ? Number(parent.external.id) : NaN
    if (!Number.isInteger(gid) || gid <= 0) return
    let cancelled = false
    fetchIgdbEditions(gid)
      .then((r) => !cancelled && setEditionInfo(r))
      .catch(() => undefined)
    fetchIgdbRelated(gid)
      .then((r) => {
        if (cancelled) return
        setRelated([
          ...r.originals.map((o) => ({ work: o.work, group: 'Original', parentIs: o.kind })),
          ...r.remakes.map((w) => ({ work: w, group: 'Remake' })),
          ...r.remasters.map((w) => ({ work: w, group: 'Remaster' })),
        ])
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentId])
  useEffect(() => {
    if (!coll) return
    let cancelled = false
    fetchTmdbCollection(coll.id)
      .then((c) => !cancelled && setTmdb(c))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coll?.id])
  const tmdbOrder = new Map((tmdb?.parts ?? []).map((p, i) => [p.external.id ?? '', i + 1]))
  const presentKeys = new Set(subs.map((e) => works[e.workId]?.external.id ?? e.workId))
  const excluded = (ownEntry?.excludedParts ?? []).filter((p) => !presentKeys.has(p.key))
  const excludedKeys = new Set(excluded.map((p) => p.key))
  // Teilauswahl („James Bond – Daniel Craig“) ist absichtlich unvollständig
  const missing =
    tmdb && coll && !coll.subset
      ? tmdb.parts.filter((p) => !presentKeys.has(p.external.id ?? '') && !excludedKeys.has(p.external.id ?? ''))
      : []
  const today = todayISO()

  function askExclude(w: Work, fromLibrary: boolean) {
    const order = tmdbOrder.get(w.external.id ?? '')
    const seenNow = entries[w.id]?.status === 'abgeschlossen'
    setExcluding({
      title: w.title,
      seen: fromLibrary ? seenNow : true,
      run: (seen) => {
        if (fromLibrary) excludePart(parentId, w.id, seen, order)
        else excludeMissingPart(parentId, w, seen, order)
        push(`„${w.title}“ weggelassen – die Reihe zeigt das jetzt an`, true)
      },
    })
  }

  async function restore(key: string, title: string) {
    setBusyKey(key)
    try {
      await restoreExcludedPart(parentId, key)
      push(`„${title}“ gehört wieder zur Reihe`, true)
    } catch {
      push('Der Film konnte nicht geladen werden – bitte gleich noch einmal versuchen')
    } finally {
      setBusyKey(null)
    }
  }

  // Filmreihe: Status der Reihe folgt den Filmen (alle gesehen → abgeschlossen)
  function setPartStatus(workId: string, status: EntryStatus) {
    updateEntry(workId, { status }, 'Status geändert')
    if (!parent.isCollection || isGameSeries) return
    const parts = Object.values(useStore.getState().entries).filter(
      (e) => e.parentWorkId === parentId && e.subGroup === PARTS_GROUP,
    )
    const next = collectionStatus(parts)
    const own = useStore.getState().entries[parentId]
    if (own && own.status !== next) updateEntry(parentId, { status: next })
  }
  const knownLabels = [...new Set([...subGroupPresets(parent), ...groups.map((g) => g.label)])]
  // Verknüpfte Werke (gleiches Universum), die noch als eigene Kachel in der Bibliothek stehen
  const universe = universeOfWork(parent, universes, works)
  const candidates = (universe?.workIds ?? [])
    .filter((id) => id !== parentId && entries[id] && !entries[id]!.parentWorkId && works[id])
    .filter((id) => !Object.values(entries).some((e) => e.parentWorkId === id)) // keine Ketten
    .map((id) => works[id]!)
    .filter((w) => (isGame ? w.type === 'spiel' : w.type === 'serie' || w.type === 'anime' || w.type === 'film'))

  // IGDB-Vorschläge: noch nicht verbunden (und nicht schon woanders untergeordnet)
  const localOf = (w: Work) =>
    Object.values(works).find((x) => x.external.source === w.external.source && x.external.id === w.external.id)
  const relatedRows = related
    .map((r) => ({ ...r, local: localOf(r.work) }))
    .filter((r) => r.local?.id !== parentId)
    .filter((r) => !(r.local && entries[r.local.id]?.parentWorkId))
    .filter((r) => !(r.local && Object.values(entries).some((e) => e.parentWorkId === r.local!.id)))
  const relatedIds = new Set(relatedRows.map((r) => r.local?.id).filter(Boolean))
  // Doppel-Editionen (Pokémon Schwarz ↔ Weiß): noch nicht zusammengefasst
  const editions = parent.editions ?? []
  const editionSuggestions = (editionInfo?.siblings ?? []).filter(
    (x) =>
      !editions.some((e) => e.external.source === x.work.external.source && e.external.id === x.work.external.id) &&
      !(x.work.external.source === parent.external.source && x.work.external.id === parent.external.id) &&
      !Object.values(entries).some((e) => {
        const w = works[e.workId]
        return e.parentWorkId && w?.external.id === x.work.external.id && w.external.source === x.work.external.source
      }),
  )
  const otherCandidates = candidates.filter((w) => !relatedIds.has(w.id))

  if (!subs.length && !candidates.length && !parent.isCollection && !isGame) return null

  function linkRelated(r: { work: Work; group: string; local?: Work }, status?: EntryStatus) {
    const id = r.local?.id ?? importWork(r.work)
    const st = useStore.getState()
    if (!st.entries[id]) st.addToLibrary(st.works[id] ?? r.work, status ?? 'geplant')
    useStore.getState().setEntryParent(id, parentId, r.group)
    linkWorks(useStore.getState().works[parentId] ?? parent, useStore.getState().works[id] ?? r.work)
    push(`„${r.work.title}“ steht jetzt als ${r.group} unter „${parent.title}“ – bewerten kannst du es dort einzeln`, true)
  }

  // Spiel unter dem Haupteintrag wird selbst Haupteintrag (z. B. lieber das
  // Original als Kachel); der bisherige rutscht als Remake/Remaster darunter
  function makeMain(childId: string) {
    const child = useStore.getState().entries[childId]
    const cw = works[childId]
    if (!child || !cw) return
    const info = related.find((r) => r.work.external.id === cw.external.id)
    const g = child.subGroup
    const parentGroup =
      g === 'Original' ? info?.parentIs ?? 'Remake' : g === 'Remake' || g === 'Remaster' ? 'Original' : DEFAULT_SUB_GROUP
    setEntryParent(childId, undefined)
    setEntryParent(parentId, childId, parentGroup)
    push(`„${cw.title}“ ist jetzt der Haupteintrag – „${parent.title}“ steht als ${parentGroup} darunter`, true)
    navigate(`/werk/${childId}`)
  }

  function setGroup(workId: string, value: string) {
    let label = value
    if (value === '__eigene__') {
      const typed = safePrompt('Eigene Überschrift (z. B. „Film-Zeitlinie“ oder „Heaven’s Feel Route“):', '')
      if (!typed?.trim()) return
      label = typed.trim().slice(0, 40)
    }
    updateEntry(workId, { subGroup: label === DEFAULT_SUB_GROUP ? undefined : label }, 'Gruppe geändert')
  }

  return (
    <div className="card">
      <div className="card-title">
        <h3>
          {isGameSeries
            ? 'Gespielte Teile'
            : isBookSeries
              ? 'Bücher der Reihe'
              : isReadSeries
              ? 'Teile der Reihe'
              : parent.isCollection
              ? 'Filme & Ableger'
              : isGame
                ? 'Editionen & Neuauflagen'
                : 'Ableger & Zeitlinien'}
        </h3>
        <span className="row" style={{ gap: 6 }}>
          {franchise && (
            <button
              className="btn sm"
              title={`Weitere Filme aus dem ${franchise.name} nach Phasen auswählen`}
              onClick={() => setPickFranchise(true)}
            >
              <Icon name="layers" size={13} /> Aus dem {franchise.id.toUpperCase()} wählen
            </button>
          )}
          {isBookSeries && bookSeriesQid(parent) && (
            <button className="btn sm" title="Weitere Bände oder Zusatzbände der Reihe dazunehmen" onClick={() => setPickBooks(true)}>
              <Icon name="layers" size={13} /> Aus der Reihe wählen
            </button>
          )}
          {isReadSeries && readStart && (
            <button className="btn sm" title="Weitere Fortsetzungen oder Ableger von AniList dazunehmen" onClick={() => setPickManga(true)}>
              <Icon name="layers" size={13} /> Von AniList ergänzen
            </button>
          )}
          {isGameSeries && gameSeriesOf(parent) && (
            <button className="btn sm" title="Aus allen Spielen der Reihe ankreuzen, welche du gespielt hast" onClick={() => setPickParts(true)}>
              <Icon name="check" size={13} /> Teile auswählen
            </button>
          )}
          <button className="btn sm" onClick={() => setAdding(true)}>
            <Icon name="plus" size={13} /> Hinzufügen
          </button>
        </span>
      </div>
      <p className="faint" style={{ marginBottom: 12 }}>
        {isGameSeries
          ? 'Die Reihe ist ein Eintrag mit eigenem Status und eigener Bewertung. Hier kannst du – wenn du willst – einzelne Teile eintragen, die du gespielt hast, und sie einzeln bewerten.'
          : isBookSeries
          ? 'Jedes Buch hat eigenen Status und eigene Bewertung. Zusatzbände (z. B. „Cursed Child“) nimmst du über „Aus der Reihe wählen“ oder „Hinzufügen“ dazu – nur wenn du willst.'
          : isReadSeries
          ? `Jeder Teil hat eigenen Status, Fortschritt (Band/Kapitel) und eigene Bewertung. Weitere Teile oder Ableger nimmst du über ${readStart ? '„Von AniList ergänzen“ oder ' : ''}„Hinzufügen“ dazu.`
          : parent.isCollection
          ? 'Jeder Film hat eigenen Status und eigene Bewertung. Ableger (z. B. ein Spin-off-Film oder eine Serie aus dem Universum) fügst du über „Hinzufügen“ dazu.'
          : isGame
            ? 'Doppel-Editionen wie Pokémon Schwarz / Weiß fasst du zu einem Spiel zusammen. Original und Remake bzw. Remaster bleiben eigene Spiele unter einem Eintrag – mit eigenem Status, bewerten kannst du jedes einzeln, musst du aber nicht.'
            : `Eigene Werke mit eigenem Fortschritt, die in deiner Bibliothek unter „${parent.title}“ stehen statt als eigene Kachel – gruppiert nach Ableger, alternativer Zeitlinie, Route …`}
      </p>
      {isGame && !isGameSeries && editions.length > 1 && (
        <div className="sub-group">
          <h4 className="sub-group-title">
            Zusammengefasste Editionen
            <span className="faint"> · zählen als ein Spiel</span>
          </h4>
          <div className="stack" style={{ gap: 6 }}>
            {editions.map((ed, i) => (
              <div key={`${ed.external.source}:${ed.external.id}`} className="extra-row">
                <Cover title={ed.title} image={ed.image} size="sm" />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <span className="extra-title">{ed.title}</span>
                  <div className="faint" style={{ fontSize: 12 }}>
                    {ed.year ?? ''}
                    {i === 0 ? ' · ursprünglich hinzugefügt' : ''}
                  </div>
                </div>
                {i > 0 && (
                  <button
                    className="btn ghost xs"
                    title="Wieder als eigenes Spiel in der Bibliothek führen"
                    onClick={() => {
                      splitEdition(parentId, i)
                      push(`„${ed.title}“ ist wieder ein eigenes Spiel`, true)
                    }}
                  >
                    Trennen
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {isGame && !isGameSeries && editionSuggestions.length > 0 && (
        <div className="sub-group">
          <h4 className="sub-group-title">
            Andere Edition desselben Spiels?
            <span className="faint"> · laut IGDB gleichzeitig erschienen</span>
          </h4>
          <div className="stack" style={{ gap: 6 }}>
            {editionSuggestions.map((x) => {
              const own = Object.values(works).find(
                (w) => w.external.source === x.work.external.source && w.external.id === x.work.external.id && entries[w.id],
              )
              return (
                <div key={`ed:${x.work.external.id}`} className="extra-row suggestion">
                  <Cover title={x.work.title} image={x.work.image} size="sm" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <span className="extra-title">{x.work.title}</span>
                    <div className="faint" style={{ fontSize: 12 }}>
                      {x.work.year ?? ''}
                      {x.de && x.de !== x.work.title ? ` · deutsch „${x.de}“` : ''}
                      {own ? ' · steht als eigenes Spiel in deiner Bibliothek' : ''}
                    </div>
                  </div>
                  <button className="btn xs" onClick={() => setMerging(x)}>
                    <Icon name="layers" size={12} /> Zu einem Spiel zusammenfassen
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {groups.map((g) => (
        <div key={g.label} className="sub-group">
          <h4 className="sub-group-title">
            {g.label}
            <span className="faint">
              {' '}· {g.entries.filter((e) => e.status === 'abgeschlossen').length}/{g.entries.length} {doneWord(parent.type)}
            </span>
          </h4>
          <div className="stack" style={{ gap: 8 }}>
            {g.entries.map((e, idx) => {
              const w = works[e.workId]!
              const prog = progressEpisodes(w, e)
              const seenCount = prog.filter((x) => e.episodesSeen.includes(x.id)).length
              const short = shortTitles(g.entries.map((x) => works[x.workId]?.title ?? ''))[idx] ?? w.title
              return (
                <div key={e.workId} className="extra-row">
                  <Cover title={w.title} image={w.image} size="sm" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <Link to={`/werk/${w.id}`} className="extra-title" title={w.title}>
                      {g.label === PARTS_GROUP && (
                        <span className="faint part-no">
                          {(excluded.length ? tmdbOrder.get(w.external.id ?? '') : undefined) ?? idx + 1}.
                        </span>
                      )}
                      {short}
                    </Link>
                    <div className="row" style={{ gap: 6, marginTop: 4 }}>
                      <select
                        className="select sm"
                        value={e.status}
                        onChange={(ev) => setPartStatus(w.id, ev.target.value as EntryStatus)}
                        aria-label="Status"
                      >
                        {Object.entries(STATUS_LABEL).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </select>
                      <select
                        className="select sm"
                        value={e.subGroup?.trim() || DEFAULT_SUB_GROUP}
                        onChange={(ev) => setGroup(w.id, ev.target.value)}
                        aria-label="Gruppe"
                        title="Unter welcher Überschrift es bei der Serie steht"
                      >
                        {knownLabels.map((l) => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                        <option value="__eigene__">Eigene Überschrift …</option>
                      </select>
                      {prog.length > 1 && <span className="faint">{seenCount}/{prog.length} Folgen</span>}
                    </div>
                    {/* Bewertung direkt hier – ohne erst die Seite des Films zu öffnen */}
                    <div className="sub-rating" title={e.rating != null ? `Deine Bewertung: ${formatRating(e.rating)}/10` : 'Noch nicht bewertet – Stern anklicken'}>
                      <RatingInput
                        compact
                        value={e.rating}
                        onChange={(v) => updateEntry(w.id, { rating: v }, v == null ? 'Bewertung gelöscht' : 'Bewertet')}
                      />
                    </div>
                  </div>
                  <div className="sub-actions">
                    {isGame && !isGameSeries && (
                      <button
                        className="btn ghost xs"
                        title="Dieses Spiel als Haupteintrag (Kachel) in der Bibliothek führen – das jetzige rutscht darunter"
                        onClick={() => makeMain(w.id)}
                      >
                        Haupteintrag
                      </button>
                    )}
                    {parent.isCollection && !isGameSeries && g.label === PARTS_GROUP && (
                      <button
                        className="btn ghost xs"
                        title="Gehört für dich nicht zur Reihe (z. B. gesehen, aber nicht gemocht) – die Reihe zeigt dann „ohne Teil …“"
                        onClick={() => askExclude(w, true)}
                      >
                        Weglassen
                      </button>
                    )}
                    <button
                      className="btn ghost xs"
                      title="Lösen: wieder als eigene Kachel in der Bibliothek führen"
                      onClick={() => {
                        setEntryParent(w.id, undefined)
                        push(`„${w.title}“ steht wieder als eigene Kachel in der Bibliothek`, true)
                      }}
                    >
                      Lösen
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {missing.length > 0 && (
        <div className="sub-group">
          <h4 className="sub-group-title">
            Noch nicht in deiner Reihe
            <span className="faint"> · laut TMDB gehört {missing.length === 1 ? 'dieser Film' : 'auch das'} dazu</span>
          </h4>
          <div className="stack" style={{ gap: 6 }}>
            {missing.map((p) => {
              const key = p.external.id ?? p.id
              const date = tmdb?.dates[key]
              const released = !!date && date <= today
              return (
                <div key={key} className="extra-row suggestion">
                  <Cover title={p.title} image={p.image} size="sm" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <span className="extra-title">
                      {tmdbOrder.get(key) && <span className="faint part-no">{tmdbOrder.get(key)}.</span>}
                      {p.title}
                    </span>
                    <div className="faint" style={{ fontSize: 12 }}>
                      {released ? p.year : date ? `erscheint ${p.year}` : 'angekündigt, Termin offen'}
                    </div>
                  </div>
                  <div className="sub-actions">
                    {released && (
                      <button
                        className="btn xs"
                        title="Gesehen – gehört zur Reihe"
                        onClick={() => {
                          includeMissingPart(parentId, p, 'abgeschlossen')
                          push(`„${p.title}“ als gesehen zur Reihe hinzugefügt`, true)
                        }}
                      >
                        <Icon name="check" size={12} /> Gesehen
                      </button>
                    )}
                    <button
                      className="btn xs"
                      title="Will ich noch schauen"
                      onClick={() => {
                        includeMissingPart(parentId, p, 'geplant')
                        push(`„${p.title}“ gemerkt`, true)
                      }}
                    >
                      <Icon name="plus" size={12} /> Merken
                    </button>
                    <button className="btn ghost xs" onClick={() => askExclude(p, false)}>
                      Weglassen
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {excluded.length > 0 && (
        <div className="sub-group">
          <h4 className="sub-group-title">
            Bewusst weggelassen
            <span className="faint"> · zählt nicht zur Reihe, steht so auch auf deinem Profil</span>
          </h4>
          <div className="stack" style={{ gap: 6 }}>
            {[...excluded]
              .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
              .map((p) => (
                <div key={p.key} className="extra-row excluded-part">
                  <Cover title={p.title} image={p.image} size="sm" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <span className="extra-title">
                      {p.order && <span className="faint part-no">{p.order}.</span>}
                      {p.title}
                    </span>
                    <div className="faint" style={{ fontSize: 12 }}>
                      {p.year ? `${p.year} · ` : ''}
                      {excludedReason(p)}
                      {p.rating != null ? ` · ★ ${formatRating(p.rating)}` : ''}
                    </div>
                  </div>
                  <button
                    className="btn ghost xs"
                    disabled={busyKey === p.key}
                    title="Doch zur Reihe zählen"
                    onClick={() => void restore(p.key, p.title)}
                  >
                    {busyKey === p.key ? 'Lädt …' : 'Dazunehmen'}
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}
      {relatedRows.length > 0 && (
        <div className="sub-group">
          <h4 className="sub-group-title">
            Laut IGDB gehört dazu
            <span className="faint"> · noch nicht verbunden</span>
          </h4>
          <div className="stack" style={{ gap: 6 }}>
            {relatedRows.map((r) => {
              const own = r.local ? entries[r.local.id] : undefined
              return (
                <div key={`${r.group}:${r.work.external.id}`} className="extra-row suggestion">
                  <Cover title={r.work.title} image={r.local?.image ?? r.work.image} size="sm" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <span className="extra-title">{r.work.title}</span>
                    <div className="faint" style={{ fontSize: 12 }}>
                      {r.group}
                      {r.work.year ? ` · ${r.work.year}` : ''}
                      {own ? ` · steht als eigene Kachel in deiner Bibliothek (${STATUS_LABEL[own.status]})` : ''}
                    </div>
                  </div>
                  <div className="sub-actions">
                    {own ? (
                      <button className="btn xs" onClick={() => linkRelated(r)}>
                        <Icon name="layers" size={12} /> Als {r.group} unterordnen
                      </button>
                    ) : (
                      <>
                        <button className="btn xs" title="Schon gespielt" onClick={() => linkRelated(r, 'abgeschlossen')}>
                          <Icon name="check" size={12} /> Gespielt
                        </button>
                        <button className="btn xs" title="Will ich noch spielen" onClick={() => linkRelated(r, 'geplant')}>
                          <Icon name="plus" size={12} /> Merken
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {isGame && !subs.length && !relatedRows.length && !otherCandidates.length && !editionSuggestions.length && editions.length < 2 && (
        <p className="faint">
          {isGameSeries
            ? 'Noch keine einzelnen Teile eingetragen – musst du auch nicht. Über „Teile auswählen“ kreuzt du an, was du gespielt hast.'
            : 'Noch nichts verbunden. Über „Hinzufügen“ nimmst du z. B. eine andere Edition, das Original oder ein Remaster dazu.'}
        </p>
      )}
      {otherCandidates.length > 0 && (
        <div style={{ marginTop: subs.length ? 14 : 0 }}>
          <h4 className="faint" style={{ margin: '0 0 8px', fontSize: 12.5, fontWeight: 600 }}>
            Verknüpft und noch als eigene Kachel in der Bibliothek
          </h4>
          <div className="stack" style={{ gap: 6 }}>
            {otherCandidates.map((w) => (
              <div key={w.id} className="extra-row suggestion">
                <Cover title={w.title} image={w.image} size="sm" />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <span className="extra-title">{w.title}</span>
                  <div className="faint" style={{ fontSize: 12 }}>
                    {STATUS_LABEL[entries[w.id]!.status]}
                    {w.year ? ` · ${w.year}` : ''}
                  </div>
                </div>
                <button
                  className="btn sm"
                  onClick={() => {
                    setEntryParent(w.id, parentId)
                    push(`„${w.title}“ steht jetzt unter ${parent.title}`, true)
                  }}
                >
                  <Icon name="layers" size={13} /> Unterordnen
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {adding && <AddSubEntryModal parentId={parentId} onClose={() => setAdding(false)} />}
      {merging && (
        <MergeEditionModal
          main={parent}
          mainDe={editionInfo?.selfDe}
          other={merging.work}
          otherDe={merging.de}
          onClose={() => setMerging(null)}
        />
      )}
      {pickBooks && (
        <BookSeriesPick containerId={parentId} onClose={() => setPickBooks(false)} onDone={() => setPickBooks(false)} />
      )}
      {pickParts && (
        <GameSeriesPick containerId={parentId} onClose={() => setPickParts(false)} onDone={() => setPickParts(false)} />
      )}
      {pickManga && readStart && (
        <MangaSeriesPick start={readStart} containerId={parentId} onClose={() => setPickManga(false)} onDone={() => setPickManga(false)} />
      )}
      {pickFranchise && franchise && (
        <FranchisePick template={franchise} onClose={() => setPickFranchise(false)} onDone={() => setPickFranchise(false)} />
      )}
      {excluding && (
        <Modal title={`„${excluding.title}“ weglassen`} onClose={() => setExcluding(null)}>
          <p className="faint" style={{ marginBottom: 14 }}>
            Der Film gehört dann nicht zu deiner Reihe: Er steht nicht in deiner Bibliothek, und die
            Reihe zeigt z. B. „ohne Teil 4“ – auch auf deinem Profil und im Text für ChatGPT. Du
            kannst ihn jederzeit wieder dazunehmen.
          </p>
          <div className="stack" style={{ gap: 8 }}>
            {([true, false] as const).map((seen) => (
              <button
                key={String(seen)}
                className={`choice-option${excluding.seen === seen ? ' on' : ''}`}
                onClick={() => {
                  excluding.run(seen)
                  setExcluding(null)
                }}
              >
                <span className="lang-option-label">
                  {seen ? 'Gesehen – gehört für mich nicht dazu' : 'Nicht gesehen – lasse ich bewusst aus'}
                </span>
                <span className="faint">
                  {seen ? 'z. B. weil er dir nicht gefallen hat' : 'z. B. weil er dich nicht interessiert'}
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

// ─── Doppel-Edition zusammenfassen (Pokémon Schwarz / Weiß) ──────────────

function MergeEditionModal({
  main,
  mainDe,
  other,
  otherDe,
  onClose,
}: {
  main: Work
  mainDe?: string
  other: Work
  otherDe?: string
  onClose: () => void
}) {
  const push = useToasts((s) => s.push)
  const titleLang = useStore((s) => s.profile.titleLang ?? 'de')
  const current = main.editions?.length ? main.editions.map((e) => e.title) : [main.title]
  const en = combineEditionTitles([...current, other.title])
  // Deutsch nur, wenn alle Editionen einen deutschen Titel haben (sonst gemischt)
  const de = mainDe && otherDe && current.length === 1 ? combineEditionTitles([mainDe, otherDe]) : undefined
  const options = [...new Set([de, en].filter((x): x is string => !!x))]
  const [name, setName] = useState(titleLang === 'en' ? en : de ?? en)

  function save() {
    const r = mergeEdition(main.id, other, name)
    push(
      `Zu „${name.trim()}“ zusammengefasst${r.removed ? ' – der einzelne Eintrag liegt im Papierkorb' : ''}`,
      true,
    )
    onClose()
  }

  return (
    <Modal title="Zu einem Spiel zusammenfassen" onClose={onClose}>
      <p className="faint" style={{ marginBottom: 12 }}>
        „{main.title}“ und „{other.title}“ werden <strong>ein</strong> Spiel in deiner Bibliothek – mit
        einem Status und einer Bewertung. Du kannst sie jederzeit wieder trennen.
      </p>
      {options.length > 1 && (
        <div className="row" style={{ gap: 6, marginBottom: 8 }}>
          {options.map((o) => (
            <button key={o} className={`chip sm${o === name ? ' on' : ''}`} onClick={() => setName(o)}>
              {o === de && <span className="lang-tag" style={{ marginRight: 4 }}>DE</span>}
              {o}
            </button>
          ))}
        </div>
      )}
      <label className="field" style={{ marginBottom: 14 }}>
        Name des Spiels
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
      </label>
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        <button className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button className="btn primary" disabled={!name.trim()} onClick={save}>
          <Icon name="layers" size={14} /> Zusammenfassen
        </button>
      </div>
    </Modal>
  )
}

// ─── Filmreihe: einzelner Film → „zur Reihe zusammenfassen“ ─────────────

export function FilmSeriesOffer({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const entry = useStore((s) => s.entries[workId])
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()
  const [found, setFound] = useState<{ id: number; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const eligible = work.type === 'film' && !work.isCollection && work.external.source === 'tmdb' && !entry?.parentWorkId

  useEffect(() => {
    if (!eligible) return
    let cancelled = false
    findCollectionForFilm(work)
      .then((c) => !cancelled && setFound(c))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work.id, eligible])

  if (!eligible || !found) return null

  async function merge() {
    if (!found) return
    setBusy(true)
    try {
      const r = await importFilmCollection(found.id)
      push(`„${r.name}“ ist jetzt ein Eintrag – Status und Bewertungen der Filme sind erhalten`, true)
      navigate(`/werk/${r.workId}`)
    } catch {
      push('Die Filmreihe konnte nicht geladen werden – bitte gleich noch einmal versuchen')
      setBusy(false)
    }
  }

  return (
    <div className="card flat film-series-offer">
      <div className="row between">
        <span style={{ flex: '1 1 240px' }}>
          <strong>Teil der „{found.name}“</strong>
          <span className="faint" style={{ display: 'block', marginTop: 2 }}>
            Als Filmreihe zusammenfassen: ein Eintrag in der Bibliothek, jeder Film behält
            Status und Bewertung. Fehlende Teile kommen als „geplant“ dazu.
          </span>
        </span>
        <button className="btn sm primary" onClick={merge} disabled={busy}>
          <Icon name="layers" size={13} /> {busy ? 'Lädt …' : 'Zur Filmreihe zusammenfassen'}
        </button>
      </div>
    </div>
  )
}

// ─── Ableger/Teil zu einer Reihe oder Serie hinzufügen (Suche) ───────────

const EDITION_OPTION = 'Andere Edition (zu einem Spiel zusammenfassen)'

// Manga / Light Novel: Fortsetzungen und Ableger von AniList zu einer Reihe
// zusammenfassen (z. B. Tokyo Ghoul + Tokyo Ghoul:re). Lädt erst beim Antippen.
const mangaSeriesKnown = new Map<string, boolean>()

export function MangaSeriesOffer({ workId }: { workId: string }) {
  const work = useStore((s) => s.works[workId])!
  const entry = useStore((s) => s.entries[workId])
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const eligible = isMangaSeriesCandidate(work) && !entry?.parentWorkId
  // Nur zeigen, wenn AniList Fortsetzungen oder Ableger derselben Art kennt
  const [hasSeries, setHasSeries] = useState<boolean | undefined>(() => mangaSeriesKnown.get(workId))
  useEffect(() => {
    if (!eligible || mangaSeriesKnown.has(workId)) return
    let cancelled = false
    fetchAniListRelations(work)
      .then((rels) => {
        const yes = rels.some(
          (r) => ['PREQUEL', 'SEQUEL', 'SIDE_STORY', 'SPIN_OFF'].includes(r.relation) && r.work.type === work.type,
        )
        mangaSeriesKnown.set(workId, yes)
        if (!cancelled) setHasSeries(yes)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workId, eligible])
  if (!eligible || !hasSeries) return null
  const kind = seriesKindLabel(work.type)
  return (
    <div className="card flat film-series-offer">
      <div className="row between">
        <span style={{ flex: '1 1 240px' }}>
          <strong>Gehört das zu einer Reihe?</strong>
          <span className="faint" style={{ display: 'block', marginTop: 2 }}>
            Fortsetzungen und Ableger von AniList als {kind} zusammenfassen: ein Eintrag in der
            Bibliothek, jeder Teil behält Status, Fortschritt und Bewertung.
          </span>
        </span>
        <button className="btn sm primary" onClick={() => setOpen(true)}>
          <Icon name="layers" size={13} /> {kind} zusammenstellen
        </button>
      </div>
      {open && (
        <MangaSeriesPick
          start={work}
          onClose={() => setOpen(false)}
          onDone={(id) => {
            setOpen(false)
            navigate(`/werk/${id}`)
          }}
        />
      )}
    </div>
  )
}

export function AddSubEntryModal({ parentId, onClose }: { parentId: string; onClose: () => void }) {
  const parent = useStore((s) => s.works[parentId])!
  const push = useToasts((s) => s.push)
  const [query, setQuery] = useState('')
  const isGame = parent.type === 'spiel'
  const [group, setGroup] = useState(parent.isCollection ? PARTS_GROUP : isGame ? 'Original' : DEFAULT_SUB_GROUP)
  const [sources, setSources] = useState<Record<string, SourceState>>({})
  const cancelRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    const q = query.trim()
    cancelRef.current?.()
    if (q.length < 2) {
      setSources({})
      return
    }
    const timer = setTimeout(() => {
      setSources({})
      cancelRef.current = runSearch(
        q,
        isGame ? 'spiele' : parent.type === 'buch' ? 'buecher' : READ_SERIES_TYPES.includes(parent.type) ? 'manga' : 'alle',
        (st) => setSources((prev) => ({ ...prev, [st.key]: st })),
      )
    }, 300)
    return () => clearTimeout(timer)
  }, [query])

  const results = useMemo(() => {
    const seen = new Set<string>()
    const out: Work[] = []
    for (const st of Object.values(sources)) {
      for (const w of st.works) {
        const k = `${w.type}:${normTitle(w.title)}:${w.year ?? ''}`
        if (seen.has(k)) continue
        seen.add(k)
        out.push(w)
      }
    }
    return out.slice(0, 24)
  }, [sources])
  const loading = Object.values(sources).some((s) => s.loading)

  function add(w: Work, status: 'abgeschlossen' | 'geplant') {
    // Andere Edition → kein Unterwerk, sondern dasselbe Spiel
    if (group === EDITION_OPTION) {
      const current = parent.editions?.length ? parent.editions.map((e) => e.title) : [parent.title]
      const name = combineEditionTitles([...current, w.title])
      mergeEdition(parentId, w, name)
      push(`Zu „${name}“ zusammengefasst – den Namen änderst du über „Titel ändern“`, true)
      onClose()
      return
    }
    const st = useStore.getState()
    const id = importWork(w)
    if (!useStore.getState().entries[id]) useStore.getState().addToLibrary(useStore.getState().works[id] ?? w, status)
    else useStore.getState().updateEntry(id, { status })
    const order = Object.values(useStore.getState().entries).filter((e) => e.parentWorkId === parentId && e.subGroup === group).length + 1
    useStore.getState().setEntryParent(id, parentId, group)
    useStore.getState().updateEntry(id, { subOrder: order })
    if (parent.isCollection && group === PARTS_GROUP) resortParts(parentId)
    linkWorks(st.works[parentId] ?? parent, useStore.getState().works[id] ?? w)
    push(`„${w.title}“ steht jetzt unter ${parent.title} („${group}“)`, true)
    onClose()
  }

  const groups = parent.type === 'spiel' && !parent.isCollection ? [...subGroupPresets(parent), EDITION_OPTION] : subGroupPresets(parent)

  return (
    <Modal title={`Zu „${parent.title}“ hinzufügen`} onClose={onClose} wide>
      <div className="search-box" style={{ marginBottom: 10 }}>
        <Icon name="search" size={18} />
        <input
          autoFocus
          placeholder={isGame ? 'Spiel suchen (z. B. „Ark: Survival Evolved“)' : 'Film, Serie, Spiel … suchen (z. B. „Ballerina“, „The Continental“)'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Suche"
        />
        {loading && <span className="spinner" aria-label="Sucht" />}
      </div>
      <label className="row" style={{ gap: 8, marginBottom: 12 }}>
        <span className="muted">Einordnen unter</span>
        <select className="select sm" value={group} onChange={(e) => setGroup(e.target.value)}>
          {groups.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </label>
      <div className="stack" style={{ gap: 6, maxHeight: '55vh', overflowY: 'auto' }}>
        {results.map((w) => (
          <div key={`${w.external.source}:${w.external.id}`} className="extra-row">
            <Cover title={w.title} image={w.image} size="sm" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <span className="extra-title">{w.title}</span>
              <div className="row" style={{ gap: 6, marginTop: 3 }}>
                <TypeBadge type={w.type} />
                {w.year && <span className="faint">{w.year}</span>}
              </div>
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
              <button className="btn sm" onClick={() => add(w, 'abgeschlossen')}>
                <Icon name="check" size={13} /> Kenne ich
              </button>
              <button className="btn sm ghost" onClick={() => add(w, 'geplant')}>
                <Icon name="plus" size={13} /> Merken
              </button>
            </div>
          </div>
        ))}
        {!loading && query.trim().length >= 2 && results.length === 0 && (
          <p className="muted">Nichts gefunden – probier einen anderen Titel.</p>
        )}
        {query.trim().length < 2 && <p className="faint">Titel eintippen – z. B. ein Ableger, ein Prequel oder ein weiterer Teil.</p>}
      </div>
    </Modal>
  )
}
