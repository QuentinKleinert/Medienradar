// Persönlicher Newsfeed (F07): RSS-Quellen + Radar-Änderungen, gefiltert
// über deine News-Abos. Jede Meldung trägt Quelle, Datum, Verlässlichkeit
// und „Warum sehe ich das?“. KI-Zusammenfassungen sind optional und als
// solche gekennzeichnet.

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { aiSummarizeNews } from '../lib/ai'
import { useAuth } from '../lib/auth'
import { refreshFeeds, subForWork } from '../lib/newsfeed'
import { useStore, useToasts } from '../lib/store'
import type { NewsKind } from '../lib/types'
import { NEWS_KIND_LABEL } from '../lib/types'
import { formatDateTime, uid } from '../lib/utils'
import { Empty, Icon, ReliabilityBadge, Switch } from '../components/ui'

type View = 'feed' | 'gespeichert' | 'ueberblick' | 'abos' | 'einstellungen'

const FOUR_HOURS = 4 * 60 * 60 * 1000

export default function News() {
  const news = useStore((s) => s.news)
  const feedConfig = useStore((s) => s.feedConfig)
  const newsSubs = useStore((s) => s.newsSubs)
  const lastFeedFetch = useStore((s) => s.lastFeedFetch)
  const patchNews = useStore((s) => s.patchNews)
  const markAllNewsRead = useStore((s) => s.markAllNewsRead)
  const push = useToasts((s) => s.push)
  const [view, setView] = useState<View>('feed')
  const [showHidden, setShowHidden] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const [feedErrors, setFeedErrors] = useState<{ url: string; error?: string }[]>([])
  const [needsLogin, setNeedsLogin] = useState(false)
  const session = useAuth((st) => st.session)

  async function refresh(silent = false) {
    setRefreshing(true)
    try {
      const r = await refreshFeeds()
      setFeedErrors(r.errors)
      if (r.error) {
        setNeedsLogin(!!r.needsLogin)
        if (!silent) push(r.needsLogin ? r.error : `Feed-Abruf fehlgeschlagen: ${r.error}`)
      } else if (!silent || r.added > 0) {
        push(
          r.added > 0
            ? `${r.added} neue Meldung(en) – ${r.fetched} Artikel geprüft`
            : `Nichts Neues zu deinen Abos – ${r.fetched} Artikel geprüft`,
        )
      }
    } finally {
      setRefreshing(false)
    }
  }

  // Automatisch aktualisieren, wenn der letzte Abruf älter als 4 Stunden ist
  useEffect(() => {
    const stale = !lastFeedFetch || Date.now() - new Date(lastFeedFetch).getTime() > FOUR_HOURS
    if (stale && session && newsSubs.some((s) => s.enabled)) void refresh(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const visible = useMemo(() => {
    return news
      .filter((n) => feedConfig.kinds.includes(n.kind))
      .filter((n) => feedConfig.includeRumors || n.reliability !== 'geruecht')
      .filter((n) => !n.workIds.some((w) => feedConfig.mutedWorkIds.includes(w)))
      .filter((n) => (showHidden ? true : !n.hidden))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  }, [news, feedConfig, showHidden])

  const dayItems = useMemo(() => {
    const since = new Date(Date.now() - 7 * 86400000).toISOString()
    return visible.filter((n) => n.publishedAt >= since && !n.hidden).slice(0, 10)
  }, [visible])

  const unread = visible.filter((n) => !n.read && !n.hidden).length
  const toSummarize = visible.filter((n) => !n.aiSummary && !n.hidden && !n.isDemo).slice(0, 10)

  async function summarize() {
    if (toSummarize.length === 0) {
      push('Alle sichtbaren Meldungen sind bereits zusammengefasst')
      return
    }
    setSummarizing(true)
    try {
      const labels: Record<string, string> = {}
      for (const n of toSummarize) {
        const s = newsSubs.find((x) => x.id === n.subId)
        if (s) labels[n.id] = s.label
      }
      const r = await aiSummarizeNews(toSummarize, labels)
      if (r.error || !r.data) {
        if (r.needsLogin) setNeedsLogin(true)
        push(
          r.needsLogin
            ? 'Bitte melde dich an, um die KI zu nutzen'
            : r.missingSecret
              ? 'Die KI ist auf dem Server noch nicht eingerichtet'
              : `KI: ${r.error}`,
        )
        return
      }
      let count = 0
      let offTopic = 0
      for (const [id, v] of Object.entries(r.data)) {
        patchNews(id, {
          aiSummary: v.relevant
            ? v.summary
            : `Vermutlich ein anderes, ähnlich benanntes Werk – deshalb ausgeblendet. ${v.summary}`,
          ...(v.kind ? { kind: v.kind } : {}),
          ...(v.relevant ? {} : { hidden: true }),
        })
        count++
        if (!v.relevant) offTopic++
      }
      push(
        `${count} Meldung(en) zusammengefasst` +
          (offTopic ? ` – ${offTopic} als Fehltreffer ausgeblendet (unter „Ausgeblendete anzeigen“ sichtbar)` : ''),
      )
    } finally {
      setSummarizing(false)
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Nachrichten</h1>
          <p className="sub">
            Neuigkeiten zu dem, was du verfolgst – ohne Social Media. Quellen: RSS-Feeds
            und TVmaze. Letzter Abruf: {lastFeedFetch ? formatDateTime(lastFeedFetch) : 'noch nie'}.
          </p>
        </div>
        <div className="row">
          <button className="btn" onClick={summarize} disabled={summarizing}>
            <Icon name="sparkle" size={14} /> {summarizing ? 'Fasst zusammen …' : 'KI-Zusammenfassung'}
          </button>
          <button className="btn primary" onClick={() => refresh()} disabled={refreshing}>
            <Icon name="refresh" size={14} /> {refreshing ? 'Ruft ab …' : 'Feeds aktualisieren'}
          </button>
        </div>
      </div>

      {feedErrors.length > 0 && (
        <div className="card flat" style={{ borderColor: 'rgba(245,185,80,.4)', marginBottom: 14 }}>
          <div className="row" style={{ color: 'var(--amber)', gap: 8 }}>
            <Icon name="warn" />
            <span style={{ flex: 1 }}>
              {feedErrors.length} Quelle(n) nicht erreichbar:{' '}
              {feedErrors.map((e) => `${new URL(e.url).hostname} (${e.error})`).join(', ')}
            </span>
          </div>
        </div>
      )}

      {(needsLogin || !session) && (
        <div className="card flat" style={{ marginBottom: 14 }}>
          <div className="row" style={{ gap: 8 }}>
            <Icon name="user" size={15} />
            <p className="muted" style={{ flex: 1 }}>
              Feeds abrufen und KI-Zusammenfassungen laufen über den Server und brauchen
              ein Konto.
            </p>
            <Link className="btn sm primary" to="/einstellungen?tab=konto">Anmelden</Link>
          </div>
        </div>
      )}

      <div className="tabs">
        {(
          [
            ['feed', `Feed${unread ? ` (${unread})` : ''}`],
            ['gespeichert', 'Gespeichert'],
            ['ueberblick', 'Überblick'],
            ['abos', `Abos (${newsSubs.length})`],
            ['einstellungen', 'Quellen & Filter'],
          ] as [View, string][]
        ).map(([v, label]) => (
          <button key={v} className={`tab${view === v ? ' active' : ''}`} onClick={() => setView(v)}>
            {label}
          </button>
        ))}
      </div>

      {view === 'feed' && (
        <>
          <div className="row between" style={{ marginBottom: 14 }}>
            <Switch checked={showHidden} onChange={setShowHidden} label="Ausgeblendete anzeigen" />
            {unread > 0 && (
              <button className="btn sm" onClick={markAllNewsRead}>
                <Icon name="check" size={13} /> Alle als gelesen
              </button>
            )}
          </div>
          {newsSubs.length === 0 && (
            <div className="card flat" style={{ marginBottom: 14 }}>
              <div className="row" style={{ gap: 8 }}>
                <Icon name="info" size={15} />
                <p className="muted" style={{ flex: 1 }}>
                  Du hast noch keine News-Abos. Der Feed zeigt nur Meldungen zu Werken
                  und Themen, denen du folgst.
                </p>
                <button className="btn sm primary" onClick={() => setView('abos')}>Abos einrichten</button>
              </div>
            </div>
          )}
          {visible.length === 0 ? (
            <Empty title="Keine Meldungen">
              Richte Abos ein und aktualisiere die Feeds.
            </Empty>
          ) : (
            <div className="news-grid">
              {visible.map((n) => <NewsCard key={n.id} id={n.id} />)}
            </div>
          )}
        </>
      )}

      {view === 'gespeichert' &&
        (visible.filter((n) => n.saved).length === 0 ? (
          <Empty title="Nichts gespeichert">Speichere Meldungen über das Stern-Symbol.</Empty>
        ) : (
          <div className="news-grid">
            {visible.filter((n) => n.saved).map((n) => <NewsCard key={n.id} id={n.id} />)}
          </div>
        ))}

      {view === 'ueberblick' && (
        <div className="card" style={{ maxWidth: 780 }}>
          <h2 style={{ marginBottom: 6 }}>Dein Überblick</h2>
          <p className="faint" style={{ marginBottom: 16 }}>
            Die bis zu zehn wichtigsten Meldungen der letzten 7 Tage zu deinen Abos.
          </p>
          {dayItems.length === 0 ? (
            <p className="muted">Diese Woche gab es keine Meldungen zu deinen Themen.</p>
          ) : (
            <>
              <p className="muted" style={{ marginBottom: 14 }}>
                {dayItems.length} Meldung(en):{' '}
                {(Object.keys(NEWS_KIND_LABEL) as NewsKind[])
                  .map((k) => {
                    const count = dayItems.filter((n) => n.kind === k).length
                    return count ? `${count}× ${NEWS_KIND_LABEL[k]}` : null
                  })
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {dayItems.map((n) => (
                <div key={n.id} style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="badge neutral">{NEWS_KIND_LABEL[n.kind]}</span>
                    <span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{n.headline}</span>
                    <ReliabilityBadge r={n.reliability} />
                  </div>
                  <p className="muted" style={{ marginTop: 4 }}>
                    {n.aiSummary ?? n.summary}
                    {n.sourceUrl && (
                      <>
                        {' '}
                        <a href={n.sourceUrl} target="_blank" rel="noreferrer">{n.sourceName} ↗</a>
                      </>
                    )}
                  </p>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {view === 'abos' && <SubsView />}
      {view === 'einstellungen' && <FeedSettings />}
    </>
  )
}

function NewsCard({ id }: { id: string }) {
  const n = useStore((s) => s.news.find((x) => x.id === id))!
  const works = useStore((s) => s.works)
  const patchNews = useStore((s) => s.patchNews)
  const feedConfig = useStore((s) => s.feedConfig)
  const setFeedConfig = useStore((s) => s.setFeedConfig)
  const removeNewsSub = useStore((s) => s.removeNewsSub)
  const push = useToasts((s) => s.push)
  const [showWhy, setShowWhy] = useState(false)

  return (
    <article className={`news-item${!n.read ? ' unread' : ''}${n.hidden ? ' hidden-item' : ''}`}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="row" style={{ gap: 7, marginBottom: 6 }}>
          <span className="badge neutral">{NEWS_KIND_LABEL[n.kind]}</span>
          <ReliabilityBadge r={n.reliability} />
          {n.isDemo && <span className="badge demo">Demo</span>}
        </div>
        <h3 style={{ fontSize: 15 }}>
          {n.sourceUrl ? (
            <a href={n.sourceUrl} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
              {n.headline}
            </a>
          ) : (
            n.headline
          )}
        </h3>
        {n.aiSummary ? (
          <div className="ai-note">
            <b>KI-Zusammenfassung</b>
            <div>{n.aiSummary}</div>
            <div className="faint" style={{ marginTop: 3 }}>
              Nur aus Überschrift und Teaser erstellt – nicht aus dem vollständigen Artikel.
            </div>
          </div>
        ) : (
          <p className="muted clamp-3" style={{ marginTop: 5 }}>{n.summary}</p>
        )}
        {n.oldValue && n.newValue && (
          <p style={{ marginTop: 6, fontSize: 13 }}>
            <span className="badge red" style={{ textDecoration: 'line-through' }}>{n.oldValue}</span>
            <span style={{ margin: '0 7px', color: 'var(--text-faint)' }}>→</span>
            <span className="badge green">{n.newValue}</span>
            <span className="faint" style={{ marginLeft: 8 }}>Historie bleibt sichtbar</span>
          </p>
        )}
        <div className="row" style={{ marginTop: 9, gap: 10 }}>
          <span className="faint">
            {n.sourceUrl ? (
              <a href={n.sourceUrl} target="_blank" rel="noreferrer">{n.sourceName} ↗</a>
            ) : (
              n.sourceName
            )}
            {' · '}{formatDateTime(n.publishedAt)}
            {' · geprüft: '}{formatDateTime(n.checkedAt)}
          </span>
        </div>
        <div className="row" style={{ marginTop: 6, gap: 8 }}>
          {n.workIds.filter((w) => works[w]).map((w) => (
            <Link key={w} to={`/werk/${w}`} className="badge outline">{works[w]!.title}</Link>
          ))}
          <button className="btn ghost xs" onClick={() => setShowWhy(!showWhy)}>
            Warum sehe ich das?
          </button>
        </div>
        {showWhy && (
          <p className="faint" style={{ marginTop: 6 }}>
            {n.whyInFeed}{' '}
            {n.subId && (
              <button
                className="btn ghost xs"
                onClick={() => {
                  removeNewsSub(n.subId!)
                  push('Thema abbestellt – künftige Meldungen dazu erscheinen nicht mehr')
                }}
              >
                Thema abbestellen
              </button>
            )}
          </p>
        )}
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <button
          className={`btn xs${n.read ? '' : ' primary'}`}
          onClick={() => patchNews(n.id, { read: !n.read })}
          title={n.read ? 'Als ungelesen markieren' : 'Als gelesen abhaken'}
          aria-label={n.read ? 'Als ungelesen markieren' : 'Als gelesen abhaken'}
        >
          <Icon name="check" size={12} />
        </button>
        <button
          className={`btn xs${n.saved ? ' primary' : ''}`}
          onClick={() => patchNews(n.id, { saved: !n.saved })}
          title={n.saved ? 'Nicht mehr speichern' : 'Speichern'}
          aria-label={n.saved ? 'Nicht mehr speichern' : 'Speichern'}
        >
          <Icon name="star" size={12} />
        </button>
        <button
          className="btn xs"
          onClick={() => patchNews(n.id, { hidden: !n.hidden })}
          title={n.hidden ? 'Wieder einblenden' : 'Ausblenden'}
          aria-label={n.hidden ? 'Wieder einblenden' : 'Ausblenden'}
        >
          <Icon name={n.hidden ? 'eye' : 'eyeOff'} size={12} />
        </button>
        {n.workIds[0] && (
          <button
            className="btn xs"
            title="Diesen Titel stummschalten"
            aria-label="Diesen Titel stummschalten"
            onClick={() =>
              setFeedConfig({
                mutedWorkIds: [...new Set([...feedConfig.mutedWorkIds, ...n.workIds])],
              })
            }
          >
            <Icon name="bell" size={12} />
          </button>
        )}
      </div>
    </article>
  )
}

// ─── News-Abos ────────────────────────────────────────────────────────────

function SubsView() {
  const newsSubs = useStore((s) => s.newsSubs)
  const entries = useStore((s) => s.entries)
  const works = useStore((s) => s.works)
  const addNewsSub = useStore((s) => s.addNewsSub)
  const updateNewsSub = useStore((s) => s.updateNewsSub)
  const removeNewsSub = useStore((s) => s.removeNewsSub)
  const push = useToasts((s) => s.push)
  const [label, setLabel] = useState('')
  const [terms, setTerms] = useState('')

  const unsubscribedWorks = Object.values(entries)
    .map((e) => works[e.workId])
    .filter((w): w is NonNullable<typeof w> => !!w && !newsSubs.some((s) => s.workId === w.id))

  return (
    <div className="grid cols-2" style={{ alignItems: 'start' }}>
      <div className="stack">
        <div className="card">
          <div className="card-title">
            <h3>Deine Abos</h3>
            {unsubscribedWorks.length > 0 && (
              <button
                className="btn sm"
                onClick={() => {
                  let n = 0
                  for (const w of unsubscribedWorks) {
                    const s = subForWork(w.id)
                    if (s) {
                      addNewsSub(s)
                      n++
                    }
                  }
                  push(`${n} Abo(s) aus deiner Bibliothek angelegt`)
                }}
              >
                <Icon name="plus" size={13} /> Alle {unsubscribedWorks.length} Bibliothekswerke abonnieren
              </button>
            )}
          </div>
          {newsSubs.length === 0 ? (
            <p className="muted">
              Noch keine. Abonniere Werke aus deiner Bibliothek oder lege rechts ein
              freies Thema an (Reihe, Studio, Autor …).
            </p>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              {newsSubs.map((s) => (
                <div key={s.id} style={{ paddingBottom: 10, borderBottom: '1px solid var(--line)' }}>
                  <div className="row between">
                    <strong style={{ fontSize: 14 }}>
                      {s.workId ? <Link to={`/werk/${s.workId}`} style={{ color: 'inherit' }}>{s.label}</Link> : s.label}
                    </strong>
                    <div className="row" style={{ gap: 8 }}>
                      <Switch checked={s.enabled} onChange={(v) => updateNewsSub(s.id, { enabled: v })} />
                      <button className="btn ghost xs" aria-label={`Abo ${s.label} löschen`} onClick={() => removeNewsSub(s.id)}>
                        <Icon name="trash" size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="row" style={{ gap: 5, marginTop: 5 }}>
                    {s.terms.map((t) => (
                      <span key={t} className="badge outline">{t}</span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="stack">
        <div className="card">
          <h3 style={{ marginBottom: 6 }}>Freies Thema abonnieren</h3>
          <p className="faint" style={{ marginBottom: 12 }}>
            Unabhängig von deiner Bibliothek: eine Reihe, ein Studio, eine Autorin oder
            ein Franchise. Mehrere Suchbegriffe erhöhen die Trefferquote (deutsche,
            englische und japanische Titel).
          </p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const l = label.trim()
              if (!l) return
              const list = [l, ...terms.split(',')]
                .map((t) => t.trim())
                .filter((t, i, a) => t.length >= 2 && a.indexOf(t) === i)
              addNewsSub({ id: uid('sub_'), label: l, terms: list, enabled: true })
              setLabel('')
              setTerms('')
              push(`Abo „${l}“ angelegt`)
            }}
          >
            <label className="field">
              Thema
              <input className="input" placeholder="z. B. „Fate“ oder „FromSoftware“" value={label} onChange={(e) => setLabel(e.target.value)} />
            </label>
            <label className="field">
              Weitere Suchbegriffe (kommagetrennt, optional)
              <input className="input" placeholder="Nasuverse, Type-Moon, Fate/Grand Order" value={terms} onChange={(e) => setTerms(e.target.value)} />
            </label>
            <button className="btn primary" type="submit" disabled={!label.trim()}>
              <Icon name="plus" size={14} /> Abonnieren
            </button>
          </form>
        </div>
        <div className="card flat">
          <div className="row" style={{ gap: 8 }}>
            <Icon name="info" size={15} />
            <p className="faint" style={{ flex: 1 }}>
              Abos sind unabhängig vom Lese- oder Spielstatus: Ein abgeschlossenes Spiel
              kann dich weiter interessieren, wenn ein Nachfolger angekündigt wird. Sehr
              kurze Begriffe (wie „86“) zählen nur als ganzes Wort, um Fehltreffer zu
              vermeiden.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Quellen & Filter ─────────────────────────────────────────────────────

function FeedSettings() {
  const feedConfig = useStore((s) => s.feedConfig)
  const setFeedConfig = useStore((s) => s.setFeedConfig)
  const feedSources = useStore((s) => s.feedSources)
  const setFeedSources = useStore((s) => s.setFeedSources)
  const works = useStore((s) => s.works)
  const [newUrl, setNewUrl] = useState('')
  const [newLabel, setNewLabel] = useState('')

  return (
    <div className="grid cols-2" style={{ alignItems: 'start' }}>
      <div className="stack">
        <div className="card">
          <h3 style={{ marginBottom: 6 }}>RSS-Quellen</h3>
          <p className="faint" style={{ marginBottom: 12 }}>
            Der Abruf läuft über deinen Server (Supabase Edge Function). Gezeigt werden
            Überschrift, Teaser und Link zum Originalartikel.
          </p>
          <div className="stack" style={{ gap: 10 }}>
            {feedSources.map((f) => (
              <div key={f.id} className="row between" style={{ flexWrap: 'nowrap' }}>
                <span style={{ minWidth: 0 }}>
                  <strong style={{ fontSize: 13.5 }}>{f.label}</strong>
                  <div className="faint" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.url}</div>
                </span>
                <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                  <Switch
                    checked={f.enabled}
                    onChange={(v) => setFeedSources(feedSources.map((x) => (x.id === f.id ? { ...x, enabled: v } : x)))}
                  />
                  <button
                    className="btn ghost xs"
                    aria-label={`Quelle ${f.label} entfernen`}
                    onClick={() => setFeedSources(feedSources.filter((x) => x.id !== f.id))}
                  >
                    <Icon name="trash" size={12} />
                  </button>
                </span>
              </div>
            ))}
          </div>
          <hr className="divider" />
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const url = newUrl.trim()
              if (!/^https?:\/\//.test(url)) return
              setFeedSources([
                ...feedSources,
                { id: uid('fs_'), label: newLabel.trim() || new URL(url).hostname, url, enabled: true },
              ])
              setNewUrl('')
              setNewLabel('')
            }}
          >
            <input className="input" placeholder="Feed-URL (RSS/Atom), z. B. eines Verlags- oder Entwicklerblogs" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} />
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="input" placeholder="Bezeichnung (optional)" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
              <button className="btn" type="submit" disabled={!/^https?:\/\//.test(newUrl.trim())}>
                <Icon name="plus" size={14} /> Hinzufügen
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="stack">
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Meldungstypen</h3>
          <div className="row">
            {(Object.keys(NEWS_KIND_LABEL) as NewsKind[]).map((k) => {
              const on = feedConfig.kinds.includes(k)
              return (
                <button
                  key={k}
                  className={`chip${on ? ' on' : ''}`}
                  onClick={() =>
                    setFeedConfig({
                      kinds: on ? feedConfig.kinds.filter((x) => x !== k) : [...feedConfig.kinds, k],
                    })
                  }
                >
                  {NEWS_KIND_LABEL[k]}
                </button>
              )
            })}
          </div>
          <hr className="divider" />
          <Switch
            checked={feedConfig.includeRumors}
            onChange={(v) => setFeedConfig({ includeRumors: v })}
            label="Gerüchte anzeigen"
            hint="Unbestätigte Meldungen bleiben immer als Gerücht gekennzeichnet."
          />
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 12 }}>Stummgeschaltete Titel</h3>
          {feedConfig.mutedWorkIds.length === 0 ? (
            <p className="muted">Keine. Über das Glocken-Symbol an einer Meldung schaltest du Titel stumm.</p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {feedConfig.mutedWorkIds.map((id) => (
                <div key={id} className="row between">
                  <span>{works[id]?.title ?? id}</span>
                  <button
                    className="btn xs"
                    onClick={() => setFeedConfig({ mutedWorkIds: feedConfig.mutedWorkIds.filter((x) => x !== id) })}
                  >
                    Wieder aktivieren
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
