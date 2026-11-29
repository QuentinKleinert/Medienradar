// Universen (F04): Was gehört dazu – und in welcher Reihenfolge schauen,
// lesen, spielen? Ein Universum lässt sich per KI zusammenstellen; jeder
// Titel wird danach in den Katalogquellen nachgeschlagen. Was dort nicht
// gefunden wird, bleibt als „ungeprüft“ gekennzeichnet.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Cover, DemoBadge, Empty, Icon, TypeBadge } from '../components/ui'
import { aiUniverse } from '../lib/ai'
import { useAuth } from '../lib/auth'
import { CATEGORY_SOURCES, importWork, runSearch, type SourceState } from '../lib/search'
import { useStore, useToasts } from '../lib/store'
import { RELATION_LABEL, type Universe, type Work } from '../lib/types'
import { isUnverified, POPULAR_UNIVERSES, universeFromAi, verifyUniverse } from '../lib/universes'
import { normTitle, routesSummary } from '../lib/utils'

type View = 'pfade' | 'werke' | 'beziehungen'

export default function Universes() {
  const universes = useStore((s) => s.universes)
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const addToLibrary = useStore((s) => s.addToLibrary)
  const addUniverse = useStore((s) => s.addUniverse)
  const removeUniverse = useStore((s) => s.removeUniverse)
  const updateUniverse = useStore((s) => s.updateUniverse)
  const updateWork = useStore((s) => s.updateWork)
  const session = useAuth((s) => s.session)
  const push = useToasts((s) => s.push)

  const [params] = useSearchParams()
  const [activeId, setActiveId] = useState<string | undefined>(
    universes.find((u) => u.id === params.get('u'))?.id ?? universes[0]?.id,
  )
  const [pathId, setPathId] = useState<string | null>(null)
  // Von Hand verknüpfte Universen haben noch keine Reihenfolge → gleich die Werke zeigen
  const [view, setView] = useState<View>(
    universes.find((u) => u.id === activeId)?.paths.length === 0 ? 'werke' : 'pfade',
  )
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState<string | null>(null)
  const [error, setError] = useState<{ text: string; needsLogin?: boolean } | null>(null)
  const [checking, setChecking] = useState<{ id: string; done: number; total: number } | null>(null)

  const universe = universes.find((u) => u.id === activeId) ?? universes[0]

  // ── Fehlende Werke aus den Quellen ergänzen ──
  const [addQuery, setAddQuery] = useState('')
  const [addHits, setAddHits] = useState<Work[]>([])
  const [addLoading, setAddLoading] = useState(false)
  const stopRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    stopRef.current?.()
    setAddHits([])
    const q = addQuery.trim()
    if (q.length < 2) {
      setAddLoading(false)
      return
    }
    let cancelled = false
    setAddLoading(true)
    const timer = setTimeout(() => {
      const states: Record<string, SourceState> = {}
      const stop = runSearch(q, 'alle', (st) => {
        if (cancelled) return
        states[st.key] = st
        const seen = new Set<string>()
        const hits: Work[] = []
        for (const key of CATEGORY_SOURCES.alle) {
          for (const w of states[key]?.works ?? []) {
            const k = `${w.type}:${normTitle(w.title)}`
            if (seen.has(k)) continue
            seen.add(k)
            hits.push(w)
          }
        }
        setAddHits(hits.slice(0, 24))
        setAddLoading(Object.values(states).some((x) => x.loading))
      })
      stopRef.current = () => {
        cancelled = true
        stop()
      }
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [addQuery])

  function addToUniverse(u: Universe, hit: Work) {
    const id = importWork(hit)
    if (u.workIds.includes(id)) return
    updateUniverse(u.id, (x) => ({ ...x, workIds: [...x.workIds, id] }))
    if (!useStore.getState().works[id]?.universeId) updateWork(id, { universeId: u.id })
    push(`„${hit.title}“ zu „${u.name}“ hinzugefügt`)
  }

  function removeFromUniverse(u: Universe, workId: string) {
    updateUniverse(u.id, (x) => ({
      ...x,
      workIds: x.workIds.filter((id) => id !== workId),
      paths: x.paths.map((p) => ({ ...p, steps: p.steps.filter((st) => st.workId !== workId) })),
    }))
    push('Aus dem Universum entfernt')
  }

  const progressByPath = useMemo(() => {
    const map: Record<string, { done: number; required: number; routesDone: number; routes: number }> = {}
    for (const p of universe?.paths ?? []) {
      const required = p.steps.filter((s) => !s.optional)
      // Eine Station gilt als erledigt, wenn das Werk abgeschlossen ist – oder alle
      // seine Routen geschafft sind (Fate/stay night: Fate, UBW, Heaven's Feel)
      const stepDone = (id: string) => {
        const e = entries[id]
        return e?.status === 'abgeschlossen' || (!!e?.routes?.length && e.routes.every((r) => r.done))
      }
      const routeLists = required.map((s) => entries[s.workId]?.routes ?? [])
      map[p.id] = {
        done: required.filter((s) => stepDone(s.workId)).length,
        required: required.length,
        routesDone: routeLists.reduce((n, l) => n + l.filter((r) => r.done).length, 0),
        routes: routeLists.reduce((n, l) => n + l.length, 0),
      }
    }
    return map
  }, [universe, entries])

  // Titel eines KI-Universums in den Quellen nachschlagen (Cover, Jahr, Beschreibung)
  async function verify(u: Universe) {
    setChecking({ id: u.id, done: 0, total: 1 })
    const { found, total } = await verifyUniverse(u, (done, all) => setChecking({ id: u.id, done, total: all }))
    setChecking(null)
    if (total) push(`${found} von ${total} Titeln in den Quellen gefunden`)
  }

  async function create(name: string) {
    const wanted = name.trim()
    if (!wanted || creating) return
    // Schon vorhanden? Dann einfach öffnen.
    // Aktuellen Stand lesen (nicht den der letzten Darstellung)
    const known = useStore
      .getState()
      .universes.find((u) => normTitle(u.name) === normTitle(wanted))
    if (known) {
      setActiveId(known.id)
      return
    }
    setCreating(wanted)
    setError(null)
    const r = await aiUniverse(wanted)
    setCreating(null)
    if (r.error || !r.data) {
      setError({ text: r.error ?? 'Unbekannter Fehler', needsLogin: r.needsLogin })
      return
    }
    const { universe: u, newWorks } = universeFromAi(r.data, useStore.getState().works)
    if (u.workIds.length === 0) {
      setError({ text: 'Die KI hat keine Werke geliefert – bitte anders formulieren.' })
      return
    }
    addUniverse(u, newWorks)
    setActiveId(u.id)
    setPathId(null)
    setView('pfade')
    setQuery('')
    push(`„${u.name}“ zusammengestellt – Titel werden jetzt geprüft`)
    void verify(u)
  }

  const path = universe?.paths.find((p) => p.id === pathId) ?? universe?.paths[0]
  const unverifiedCount = universe
    ? universe.workIds.filter((id) => works[id] && isUnverified(works[id]!)).length
    : 0
  const suggestions = POPULAR_UNIVERSES.filter(
    (n) => !universes.some((u) => normTitle(u.name) === normTitle(n)),
  )

  function WorkRowBadges({ work }: { work: Work }) {
    return (
      <>
        <TypeBadge type={work.type} />
        {work.year && <span className="faint">{work.year}</span>}
        {isUnverified(work) && (
          <span className="badge amber" title="Von der KI genannt, in den Quellen (noch) nicht gefunden">
            ungeprüft
          </span>
        )}
        {entries[work.id] && <span className="badge accent">In Bibliothek</span>}
      </>
    )
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Universen</h1>
          <p className="sub">
            Was gehört alles dazu – und in welcher Reihenfolge schauen, lesen oder spielen?
            Gib ein Universum ein, die KI stellt Werke und Reihenfolgen zusammen.
          </p>
        </div>
      </div>

      {/* Neues Universum zusammenstellen */}
      <div className="card" style={{ marginBottom: 18 }}>
        <form
          className="row"
          // Am Handy rutscht der Knopf unter das Eingabefeld statt über den Rand
          style={{ flexWrap: 'wrap' }}
          onSubmit={(e) => {
            e.preventDefault()
            void create(query)
          }}
        >
          <div className="search-box" style={{ flex: '1 1 260px', minWidth: 0, padding: '9px 13px' }}>
            <Icon name="universe" size={17} />
            <input
              style={{ fontSize: 15 }}
              placeholder="Universum eingeben, z. B. „Star Wars“, „Metal Gear“ oder „Fate“ …"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Universum"
            />
          </div>
          <button className="btn primary" type="submit" disabled={!query.trim() || !!creating}>
            <Icon name="sparkle" size={15} /> Zusammenstellen
          </button>
        </form>

        {creating && (
          <div className="row" style={{ marginTop: 12, gap: 10 }}>
            <span className="spinner" />
            <span className="muted">Die KI stellt „{creating}“ zusammen … das dauert ein paar Sekunden.</span>
          </div>
        )}

        {error && (
          <div className="row" style={{ marginTop: 12, gap: 8, color: 'var(--red)' }}>
            <Icon name="warn" size={15} />
            <span style={{ flex: 1 }}>
              {error.text}{' '}
              {error.needsLogin && <Link to="/einstellungen?tab=konto">Anmelden →</Link>}
            </span>
          </div>
        )}

        {!session && !error && (
          <p className="faint" style={{ marginTop: 10 }}>
            Das Zusammenstellen läuft über die KI und braucht ein Konto.{' '}
            <Link to="/einstellungen?tab=konto">Anmelden →</Link>
          </p>
        )}

        {suggestions.length > 0 && (
          <>
            <div className="faint" style={{ margin: '14px 0 8px' }}>Beliebte Universen</div>
            <div className="row">
              {suggestions.map((n) => (
                <button key={n} className="chip" disabled={!!creating} onClick={() => void create(n)}>
                  {n}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Gespeicherte Universen */}
      {universes.length > 0 && (
        <div className="row" style={{ marginBottom: 16 }}>
          <span className="faint">Deine Universen</span>
          {universes.map((u) => (
            <button
              key={u.id}
              className={`chip${u.id === universe?.id ? ' on' : ''}`}
              onClick={() => {
                setActiveId(u.id)
                setPathId(null)
                setView('pfade')
              }}
            >
              {u.name}
            </button>
          ))}
        </div>
      )}

      {!universe ? (
        <Empty title="Noch kein Universum gespeichert">
          Wähle oben ein beliebtes Universum oder gib selbst eines ein.
        </Empty>
      ) : (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="row between">
              <div className="row" style={{ gap: 8 }}>
                <h2>{universe.name}</h2>
                <DemoBadge show={universe.isDemo} />
                {universe.aiGenerated && <span className="badge violet">KI-erstellt</span>}
              </div>
              <div className="row" style={{ gap: 6 }}>
                {universe.aiGenerated && !checking && (
                  <button
                    className="btn sm"
                    disabled={!!creating}
                    title="Lässt die KI dieses Universum noch einmal zusammenstellen und ersetzt die bisherige Fassung"
                    onClick={() => {
                      const name = universe.name
                      removeUniverse(universe.id)
                      setActiveId(undefined)
                      void create(name)
                    }}
                  >
                    <Icon name="sparkle" size={13} /> Neu zusammenstellen
                  </button>
                )}
                {universe.aiGenerated && unverifiedCount > 0 && !checking && (
                  <button className="btn sm" onClick={() => void verify(universe)}>
                    <Icon name="refresh" size={13} /> {unverifiedCount} Titel erneut prüfen
                  </button>
                )}
                <button
                  className="btn sm danger"
                  onClick={() => {
                    removeUniverse(universe.id)
                    setActiveId(undefined)
                    push(`„${universe.name}“ entfernt`, true)
                  }}
                >
                  <Icon name="trash" size={13} /> Entfernen
                </button>
              </div>
            </div>
            {universe.description && <p className="muted" style={{ marginTop: 6 }}>{universe.description}</p>}
            {universe.continuityNote && (
              <div className="row" style={{ marginTop: 10, gap: 8, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <Icon name="info" size={15} />
                <p className="faint" style={{ flex: 1 }}>{universe.continuityNote}</p>
              </div>
            )}
            {universe.aiGenerated && (
              <div className="ai-note" style={{ marginTop: 12 }}>
                <b>Von der KI zusammengestellt</b>
                <div>
                  Werke und Reihenfolgen sind ein Vorschlag und können Fehler oder Lücken
                  enthalten. Titel, die in den Katalogquellen gefunden wurden, haben ein Cover;
                  alles andere ist als „ungeprüft“ markiert.
                </div>
              </div>
            )}
            {checking?.id === universe.id && (
              <div style={{ marginTop: 12 }}>
                <div className="row between" style={{ marginBottom: 5 }}>
                  <span className="faint">Titel werden in den Quellen nachgeschlagen …</span>
                  <span className="faint">{checking.done}/{checking.total}</span>
                </div>
                <div className="progress">
                  <div style={{ width: `${(checking.done / Math.max(1, checking.total)) * 100}%` }} />
                </div>
              </div>
            )}
          </div>

          <div className="tabs">
            <button className={`tab${view === 'pfade' ? ' active' : ''}`} onClick={() => setView('pfade')}>
              Reihenfolgen
            </button>
            <button className={`tab${view === 'werke' ? ' active' : ''}`} onClick={() => setView('werke')}>
              Alle Werke ({universe.workIds.length})
            </button>
            {universe.relations.length > 0 && (
              <button className={`tab${view === 'beziehungen' ? ' active' : ''}`} onClick={() => setView('beziehungen')}>
                Beziehungen
              </button>
            )}
          </div>

          {view === 'pfade' &&
            (universe.paths.length === 0 ? (
              <Empty title="Keine Reihenfolgen vorhanden">Unter „Alle Werke“ siehst du, was dazugehört.</Empty>
            ) : (
              <div className="grid cols-2" style={{ alignItems: 'start' }}>
                <div className="stack">
                  {universe.paths.map((p) => {
                    const prog = progressByPath[p.id]
                    const active = p.id === path?.id
                    return (
                      <button
                        key={p.id}
                        className="card flat"
                        style={{
                          textAlign: 'left',
                          cursor: 'pointer',
                          color: 'inherit',
                          font: 'inherit',
                          borderColor: active ? 'var(--accent)' : undefined,
                          background: active ? 'var(--accent-soft)' : undefined,
                        }}
                        onClick={() => setPathId(p.id)}
                      >
                        <div className="row between">
                          <h3>{p.name}</h3>
                          {prog && prog.required > 0 && (
                            <span className="badge neutral">
                              {prog.done}/{prog.required} erledigt
                              {prog.routes > 0 ? ` · Routen ${prog.routesDone}/${prog.routes}` : ''}
                            </span>
                          )}
                        </div>
                        {p.reason && <p className="muted clamp-3" style={{ marginTop: 6 }}>{p.reason}</p>}
                        <p className="faint" style={{ marginTop: 6 }}>{p.steps.length} Stationen · {p.source}</p>
                      </button>
                    )
                  })}
                </div>

                {path && (
                  <div>
                    {path.steps.map((step, i) => {
                      const work = works[step.workId]
                      if (!work) return null
                      const entry = entries[step.workId]
                      const done =
                        entry?.status === 'abgeschlossen' || (!!entry?.routes?.length && entry.routes.every((r) => r.done))
                      return (
                        <div key={step.workId} className={`path-step${step.optional ? ' optional' : ''}${done ? ' done' : ''}`}>
                          <div className="path-num">{done ? <Icon name="check" size={13} /> : i + 1}</div>
                          <Cover title={work.title} image={work.image} size="sm" />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="row" style={{ gap: 7 }}>
                              <Link to={`/werk/${work.id}`} style={{ color: 'inherit', fontWeight: 600 }}>
                                {work.title}
                              </Link>
                              {step.optional && <span className="badge outline">optional</span>}
                            </div>
                            <div className="row" style={{ gap: 6, marginTop: 3 }}>
                              <WorkRowBadges work={work} />
                            </div>
                            {entry?.routes?.length ? (
                              <p className="faint" style={{ marginTop: 4 }}>
                                Routen: {routesSummary(entry.routes)}
                              </p>
                            ) : null}
                            {step.note && <p className="faint" style={{ marginTop: 4 }}>{step.note}</p>}
                          </div>
                          {!entry && (
                            <button
                              className="btn xs"
                              onClick={() => {
                                addToLibrary(work, 'geplant')
                                push(`„${work.title}“ als geplant übernommen`, true)
                              }}
                            >
                              <Icon name="plus" size={12} /> Merken
                            </button>
                          )}
                        </div>
                      )
                    })}
                    <p className="faint" style={{ marginTop: 10 }}>
                      Dein Fortschritt ergibt sich aus deiner Bibliothek – optionale Stationen
                      zählen nicht mit.
                    </p>
                  </div>
                )}
              </div>
            ))}

          {view === 'werke' && (
            <>
              <div className="card flat" style={{ marginBottom: 14 }}>
                <div className="row between" style={{ marginBottom: 8 }}>
                  <h3>Fehlt etwas? Werk ergänzen</h3>
                  <button
                    className="btn ghost sm"
                    onClick={() => setAddQuery(universe.name.replace(/\s*\([^)]*\)\s*/g, ' ').trim())}
                  >
                    Nach „{universe.name.replace(/\s*\([^)]*\)\s*/g, ' ').trim()}“ suchen
                  </button>
                </div>
                <div className="search-box" style={{ padding: '8px 12px' }}>
                  <Icon name="search" size={16} />
                  <input
                    style={{ fontSize: 14.5 }}
                    placeholder="Titel suchen, z. B. „Tears of the Kingdom“ …"
                    value={addQuery}
                    onChange={(e) => setAddQuery(e.target.value)}
                    aria-label="Werk zum Ergänzen suchen"
                  />
                  {addLoading && <span className="spinner" />}
                  {addQuery && (
                    <button className="btn ghost xs" onClick={() => setAddQuery('')} aria-label="Eingabe löschen">
                      <Icon name="x" size={13} />
                    </button>
                  )}
                </div>
                {addHits.length > 0 && (
                  <div className="stack" style={{ gap: 6, marginTop: 10, maxHeight: 300, overflowY: 'auto' }}>
                    {addHits.map((hit) => {
                      const inUniverse = universe.workIds.some((id) => {
                        const w = works[id]
                        return w && w.type === hit.type && normTitle(w.title) === normTitle(hit.title)
                      })
                      return (
                        <div key={`${hit.external.source}:${hit.external.id}`} className="pick-row">
                          <Cover title={hit.title} image={hit.image} size="sm" />
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <strong style={{ fontSize: 13.5 }}>{hit.title}</strong>
                            <div className="row" style={{ gap: 6, marginTop: 2 }}>
                              <TypeBadge type={hit.type} />
                              {hit.year && <span className="faint">{hit.year}</span>}
                            </div>
                          </span>
                          {inUniverse ? (
                            <span className="badge green"><Icon name="check" size={11} /> Dabei</span>
                          ) : (
                            <button className="btn xs primary" onClick={() => addToUniverse(universe, hit)}>
                              <Icon name="plus" size={11} /> Hinzufügen
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
                <p className="faint" style={{ marginTop: 8 }}>
                  Die KI kennt nicht immer alle oder die neuesten Teile. Hier ergänzt du sie
                  direkt aus den Katalogquellen; mit dem × an einem Werk entfernst du Falsches.
                </p>
              </div>

              <div className="grid cols-2">
                {universe.workIds.map((id) => {
                  const work = works[id]
                  if (!work) return null
                  return (
                    <div key={id} className="work-card" style={{ position: 'relative' }}>
                      <Cover title={work.title} image={work.image} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                          <Link to={`/werk/${id}`} style={{ color: 'inherit', fontWeight: 600, fontSize: 14.5 }}>
                            {work.title}
                          </Link>
                          <button
                            className="btn ghost xs"
                            title="Aus diesem Universum entfernen"
                            aria-label={`${work.title} aus dem Universum entfernen`}
                            onClick={() => removeFromUniverse(universe, id)}
                          >
                            <Icon name="x" size={12} />
                          </button>
                        </div>
                        <div className="row" style={{ gap: 6, marginTop: 4 }}>
                          <WorkRowBadges work={work} />
                        </div>
                        {work.description && (
                          <p className="muted clamp-2" style={{ marginTop: 5 }}>{work.description}</p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}

          {view === 'beziehungen' && universe.relations.length > 0 && (
            <div className="card" style={{ maxWidth: 760 }}>
              <p className="faint" style={{ marginBottom: 14 }}>
                Gerichtete Beziehungen mit Quelle. Gemeinsame Figuren allein machen Werke
                nicht zur selben durchgehenden Handlung.
              </p>
              <div className="stack" style={{ gap: 10 }}>
                {universe.relations.map((r, i) => {
                  const from = works[r.fromWorkId]
                  const to = works[r.toWorkId]
                  if (!from || !to) return null
                  return (
                    <div key={i} className="row" style={{ gap: 10, padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                      <Link to={`/werk/${from.id}`} style={{ color: 'inherit', fontWeight: 600, minWidth: 0 }}>
                        {from.title}
                      </Link>
                      <span className="badge violet">{RELATION_LABEL[r.type]} von</span>
                      <Link to={`/werk/${to.id}`} style={{ color: 'inherit', fontWeight: 600, minWidth: 0 }}>
                        {to.title}
                      </Link>
                      {r.note && <span className="faint" style={{ flex: 1 }}>{r.note}</span>}
                    </div>
                  )
                })}
              </div>
              <p className="faint" style={{ marginTop: 12 }}>
                Quelle aller Beziehungen: {universe.relations[0]?.source ?? '–'}
              </p>
            </div>
          )}
        </>
      )}
    </>
  )
}
