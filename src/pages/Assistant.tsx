// „Was passt heute?“ (F13.4): kleiner Dialog → drei Vorschläge mit
// Begründung. Regelbasiert und als solches gekennzeichnet; eine KI könnte
// später Freitext in genau diese Filter übersetzen.

import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { aiRecommend, type AiRecommendation } from '../lib/ai'
import { lookupWork, mapAiType } from '../lib/lookup'
import { importWork } from '../lib/search'
import { useStore, useToasts } from '../lib/store'
import { suggest, type SuggestInput, type Suggestion } from '../lib/suggest'
import { MEDIA_TYPE_LABEL, STATUS_LABEL, type Work } from '../lib/types'
import { normTitle, safePrompt } from '../lib/utils'
import { Cover, Empty, Icon } from '../components/ui'

function RuleBased() {
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const [input, setInput] = useState<SuggestInput>({
    minutes: 60,
    mood: 'egal',
    activity: 'egal',
    continueOnly: false,
    onlyComplete: false,
  })
  const [results, setResults] = useState<Suggestion[] | null>(null)
  const [rejected, setRejected] = useState<Record<string, string>>({})

  function run() {
    setResults(suggest(input, works, entries))
    setRejected({})
  }

  return (
    <>
      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 style={{ marginBottom: 14 }}>Deine Situation</h3>
          <div className="stack" style={{ gap: 16 }}>
            <div>
              <div className="faint" style={{ marginBottom: 8 }}>Wie viel Zeit hast du?</div>
              <div className="row">
                {[20, 30, 45, 60, 90, 120, 180].map((m) => (
                  <button
                    key={m}
                    className={`chip${input.minutes === m ? ' on' : ''}`}
                    onClick={() => setInput({ ...input, minutes: m })}
                  >
                    {m >= 60 ? `${m / 60} h` : `${m} min`}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="faint" style={{ marginBottom: 8 }}>Worauf hast du Lust?</div>
              <div className="row">
                {(
                  [
                    ['egal', 'Egal'],
                    ['schauen', 'Schauen'],
                    ['lesen', 'Lesen'],
                    ['spielen', 'Spielen'],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    className={`chip${input.activity === v ? ' on' : ''}`}
                    onClick={() => setInput({ ...input, activity: v })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="faint" style={{ marginBottom: 8 }}>Stimmung</div>
              <div className="row">
                {(
                  [
                    ['egal', 'Egal'],
                    ['leicht', 'Etwas Leichtes'],
                    ['spannend', 'Spannung'],
                    ['komplex', 'Komplexe Geschichte'],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    className={`chip${input.mood === v ? ' on' : ''}`}
                    onClick={() => setInput({ ...input, mood: v })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="row" style={{ gap: 16 }}>
              <label className="row" style={{ gap: 7, cursor: 'pointer', fontSize: 13.5 }}>
                <input
                  type="checkbox"
                  checked={input.continueOnly}
                  onChange={(e) => setInput({ ...input, continueOnly: e.target.checked })}
                />
                Nur Angefangenes fortsetzen
              </label>
              <label className="row" style={{ gap: 7, cursor: 'pointer', fontSize: 13.5 }}>
                <input
                  type="checkbox"
                  checked={input.onlyComplete}
                  onChange={(e) => setInput({ ...input, onlyComplete: e.target.checked })}
                />
                Bevorzugt vollständig Erschienenes
              </label>
            </div>
            <button className="btn primary" onClick={run}>
              <Icon name="sparkle" size={15} /> Vorschläge zeigen
            </button>
          </div>
        </div>

        <div className="stack">
          {results === null && (
            <Empty title="Bereit, wenn du es bist">
              Beantworte links die drei Fragen und lass dir Vorschläge geben.
            </Empty>
          )}
          {results !== null && results.length === 0 && (
            <Empty title="Keine passenden Vorschläge">
              Lockere die Filter oder füge mehr Werke zu deiner Bibliothek hinzu.
            </Empty>
          )}
          {results?.map((r, i) => (
            <div key={r.workId} className="card" style={{ opacity: rejected[r.workId] ? 0.5 : 1 }}>
              <div className="row between">
                <h3>
                  <span className="badge amber" style={{ marginRight: 8 }}>{i + 1}</span>
                  <Link to={`/werk/${r.workId}`} style={{ color: 'inherit' }}>{r.title}</Link>
                </h3>
              </div>
              <ul style={{ margin: '10px 0 0', paddingLeft: 18, color: 'var(--text-dim)', fontSize: 13.5 }}>
                {r.reasons.map((reason, j) => (
                  <li key={j} style={{ marginBottom: 3 }}>{reason}</li>
                ))}
              </ul>
              {!rejected[r.workId] ? (
                <div className="row" style={{ marginTop: 12 }}>
                  <Link to={`/werk/${r.workId}`} className="btn sm primary">
                    <Icon name="arrowRight" size={13} /> Loslegen
                  </Link>
                  <button
                    className="btn sm ghost"
                    onClick={() => {
                      const why = safePrompt('Warum passt das gerade nicht? (hilft künftigen Regeln)')
                      setRejected({ ...rejected, [r.workId]: why ?? 'abgelehnt' })
                    }}
                  >
                    Passt gerade nicht
                  </button>
                </div>
              ) : (
                <p className="faint" style={{ marginTop: 10 }}>
                  Notiert: {rejected[r.workId]}
                </p>
              )}
            </div>
          ))}
          {results && (
            <p className="faint">
              Zeitangaben aus Laufzeiten sind Schätzungen. Die Vorschläge folgen einfachen,
              nachvollziehbaren Regeln – keine vorgetäuschte Genauigkeit.
            </p>
          )}
        </div>
      </div>
    </>
  )
}

// ─── Seitenhülle mit zwei Wegen zur Empfehlung ───────────────────────────

export default function Assistant() {
  const [tab, setTab] = useState<'ki' | 'heute'>('ki')
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Empfehlungen</h1>
          <p className="sub">
            Neue Werke entdecken – passend zu deinen Lieblingswerken und -charakteren –
            oder aus der eigenen Bibliothek auswählen, was heute passt.
          </p>
        </div>
      </div>
      <div className="tabs">
        <button className={`tab${tab === 'ki' ? ' active' : ''}`} onClick={() => setTab('ki')}>
          KI-Empfehlungen
        </button>
        <button className={`tab${tab === 'heute' ? ' active' : ''}`} onClick={() => setTab('heute')}>
          Was passt heute?
        </button>
      </div>
      {tab === 'ki' ? <AiRecommend /> : <RuleBased />}
    </>
  )
}

// ─── KI-Empfehlungen (Groq) ──────────────────────────────────────────────

interface RecState {
  rec: AiRecommendation
  work?: Work | null // null = im Katalog nicht gefunden
}

function AiRecommend() {
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const collections = useStore((s) => s.collections)
  const addToLibrary = useStore((s) => s.addToLibrary)
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()

  const [wish, setWish] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [extra, setExtra] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<{ text: string; missingSecret?: boolean; needsLogin?: boolean } | null>(null)
  const [recs, setRecs] = useState<RecState[]>([])

  // Vorschläge für „stützt sich auf“: Favoriten, gut Bewertetes, Aktives
  const badges = useStore((s) => s.profile.badges)
  const workSeeds = useMemo(() => {
    const loved = (badges ?? []).flatMap((b) => b.items.filter((i) => i.refType === 'werk').map((i) => i.label))
    const rest = Object.values(entries)
      .map((e) => ({ e, w: works[e.workId] }))
      .filter((x): x is { e: typeof x.e; w: Work } => !!x.w)
      .sort((a, b) => {
        const score = (x: typeof a) =>
          (x.e.favorite ? 4 : 0) + (x.e.rating ?? 0) / 3 + (x.e.status === 'aktiv' ? 1 : 0)
        return score(b) - score(a)
      })
      .map((x) => x.w.title)
    return [...loved, ...rest]
      // Gleiche Titel nur einmal (z. B. Manga „Tokyo Ghoul“ und die Reihe „Tokyo Ghoul“)
      .filter((t, i, all) => all.indexOf(t) === i)
      .slice(0, 14)
  }, [entries, works, badges])

  // Charaktere aus deinen Sammlungen (z. B. Tierlisten)
  const characterSeeds = useMemo(() => {
    const names = new Set<string>()
    for (const b of badges ?? []) for (const i of b.items) if (i.refType === 'figur') names.add(i.sublabel ? `${i.label} (${i.sublabel})` : i.label)
    for (const c of collections)
      for (const i of c.items) if (i.refType === 'figur') names.add(i.sublabel ? `${i.label} (${i.sublabel})` : i.label)
    return [...names].slice(0, 12)
  }, [collections, badges])

  function toggle(seed: string) {
    setSelected((s) => (s.includes(seed) ? s.filter((x) => x !== seed) : [...s, seed]))
  }

  async function run() {
    setLoading(true)
    setError(null)
    setRecs([])
    const seeds = [
      ...selected,
      ...extra.split(',').map((x) => x.trim()).filter(Boolean),
    ]
    const library = Object.values(entries)
      .map((e) => ({ e, w: works[e.workId] }))
      .filter((x) => x.w)
      .map(({ e, w }) => ({
        title: w!.title,
        type: MEDIA_TYPE_LABEL[w!.type],
        status: STATUS_LABEL[e.status],
        rating: e.rating,
        favorite: e.favorite,
      }))
    const result = await aiRecommend({ wish: wish.trim(), seeds, library })
    setLoading(false)
    if (result.error || !result.data) {
      setError({
        text: result.error ?? 'Unbekannter Fehler',
        missingSecret: result.missingSecret,
        needsLogin: result.needsLogin,
      })
      return
    }
    // Bereits vorhandene Titel herausfiltern (harte Regel statt Vertrauen)
    const have = new Set(library.map((l) => normTitle(l.title)))
    const fresh = result.data.filter((r) => r.titel && !have.has(normTitle(r.titel)))
    setRecs(fresh.map((rec) => ({ rec })))
    // Nacheinander verifizieren (schont die Abruflimits der Quellen)
    for (const rec of fresh) {
      const work = await lookupWork(rec.titel, mapAiType(rec.typ))
      setRecs((prev) => prev.map((p) => (p.rec === rec ? { ...p, work } : p)))
      await new Promise((r) => setTimeout(r, 350))
    }
  }

  return (
    <div className="grid cols-2" style={{ alignItems: 'start' }}>
      <div className="card">
        <div className="row between" style={{ marginBottom: 12 }}>
          <h3>Wonach suchst du?</h3>
          <span className="badge violet">KI · Groq</span>
        </div>
        <div className="stack" style={{ gap: 16 }}>
          <label className="field">
            Dein Wunsch (optional)
            <textarea
              className="textarea"
              placeholder="z. B. „Etwas wie Frieren, aber düsterer“ oder „Spiele mit einem Hauptcharakter wie Guts“"
              value={wish}
              onChange={(e) => setWish(e.target.value)}
            />
          </label>

          {workSeeds.length > 0 && (
            <div>
              <div className="faint" style={{ marginBottom: 8 }}>Stütze dich auf diese Werke</div>
              <div className="row">
                {workSeeds.map((t) => (
                  <button key={t} className={`chip${selected.includes(t) ? ' on' : ''}`} onClick={() => toggle(t)}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          {characterSeeds.length > 0 && (
            <div>
              <div className="faint" style={{ marginBottom: 8 }}>… oder auf diese Charaktere (aus deinen Sammlungen)</div>
              <div className="row">
                {characterSeeds.map((t) => (
                  <button key={t} className={`chip${selected.includes(t) ? ' on' : ''}`} onClick={() => toggle(t)}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="field">
            Weitere Werke oder Charaktere (kommagetrennt)
            <input
              className="input"
              placeholder="z. B. Levi Ackerman, Vinland Saga, Geralt von Riva"
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
            />
          </label>

          <button className="btn primary" onClick={run} disabled={loading}>
            <Icon name="sparkle" size={15} /> {loading ? 'KI überlegt …' : 'Empfehlungen holen'}
          </button>
          <p className="faint">
            An die KI gehen nur Titel, Typ, Status und Bewertung deiner Bibliothek –
            keine privaten Notizen. Vorschläge werden danach in den Katalogquellen
            nachgeschlagen; nicht gefundene Titel sind als unverifiziert markiert.
          </p>
        </div>
      </div>

      <div className="stack">
        {error && (
          <div className="card flat" style={{ borderColor: 'rgba(232,101,95,.4)' }}>
            <div className="row" style={{ gap: 8, color: 'var(--red)' }}>
              <Icon name="warn" />
              <span style={{ flex: 1 }}>{error.text}</span>
            </div>
            {error.needsLogin && (
              <p className="muted" style={{ marginTop: 8 }}>
                Die KI läuft über den Server und braucht ein Konto.{' '}
                <Link to="/einstellungen?tab=konto">Anmelden oder registrieren →</Link>
              </p>
            )}
            {error.missingSecret && (
              <p className="muted" style={{ marginTop: 8 }}>
                Die KI ist auf dem Server noch nicht eingerichtet.{' '}
                <Link to="/einstellungen?tab=apis">Zum Status →</Link>
              </p>
            )}
          </div>
        )}
        {!error && recs.length === 0 && !loading && (
          <Empty title="Noch keine Empfehlungen">
            Wähle links Werke oder Charaktere aus, beschreibe optional deinen Wunsch und
            lass dir Vorschläge mit Begründung geben.
          </Empty>
        )}
        {loading && <p className="muted">Die KI stellt Empfehlungen zusammen …</p>}
        {recs.map(({ rec, work }) => (
          <div key={rec.titel} className="card" style={{ display: 'flex', gap: 14 }}>
            <Cover title={rec.titel} image={work?.image} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                <h3>{work?.title ?? rec.titel}</h3>
                {work === undefined ? (
                  <span className="spinner" />
                ) : work ? (
                  <span className="badge green" style={{ flexShrink: 0 }}><Icon name="check" size={11} /> Im Katalog gefunden</span>
                ) : (
                  <span className="badge amber" style={{ flexShrink: 0 }}>Unverifiziert</span>
                )}
              </div>
              <div className="row" style={{ gap: 6, marginTop: 4 }}>
                <span className="badge neutral">{work ? MEDIA_TYPE_LABEL[work.type] : rec.typ}</span>
                {work?.year && <span className="faint">{work.year}</span>}
              </div>
              <p className="muted" style={{ marginTop: 7 }}>{rec.begruendung}</p>
              {rec.basiert_auf && <p className="faint" style={{ marginTop: 4 }}>Stützt sich auf: {rec.basiert_auf}</p>}
              <div className="row" style={{ marginTop: 10 }}>
                {work ? (
                  <>
                    <button className="btn sm primary" onClick={() => navigate(`/werk/${importWork(work)}`)}>
                      <Icon name="arrowRight" size={13} /> Ansehen
                    </button>
                    <button
                      className="btn sm"
                      onClick={() => {
                        const id = importWork(work)
                        addToLibrary(useStore.getState().works[id] ?? work, 'geplant')
                        push(`„${work.title}“ als geplant gemerkt`, true)
                      }}
                    >
                      <Icon name="plus" size={13} /> Merken
                    </button>
                  </>
                ) : (
                  work === null && (
                    <Link className="btn sm" to={`/suche?q=${encodeURIComponent(rec.titel)}`}>
                      <Icon name="search" size={13} /> In der Suche prüfen
                    </Link>
                  )
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
