// Startseite (Konzept S. 3): „Gerade aktiv“, „Weiter bei Folge oder
// Kapitel“, „Als Nächstes“, „Warte auf neue Inhalte“, „Zuletzt
// abgeschlossen“ – plus Schnellerfassung (F13.8).

import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import WorkCard from '../components/WorkCard'
import FriendActivity from '../components/FriendActivity'
import { useAuth } from '../lib/auth'
import { friendName, useFriendNet } from '../lib/friends'
import { upcomingReleases } from '../lib/radar'
import { useStore, useToasts } from '../lib/store'
import {
  episodeLabel,
  formatDate,
  nextEpisode,
  plannedParts,
  relativeDays,
  uid,
  waitingReason,
  todayISO,
} from '../lib/utils'
import { Empty, Icon } from '../components/ui'

export default function Dashboard() {
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const toggleEpisode = useStore((s) => s.toggleEpisode)
  const updateEntry = useStore((s) => s.updateEntry)
  const addToLibrary = useStore((s) => s.addToLibrary)
  const profile = useStore((s) => s.profile)
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()
  const session = useAuth((st) => st.session)
  const lastAccount = useAuth((st) => st.lastAccount)
  const loadDemoData = useStore((s) => s.loadDemoData)
  const isEmpty = Object.keys(entries).length === 0
  const incoming = useFriendNet((s) =>
    s.friendships.filter((f) => f.status === 'pending' && f.direction === 'eingehend'),
  )
  const [quickTitle, setQuickTitle] = useState('')

  const lists = useMemo(() => {
    const all = Object.values(entries)
    const active = all.filter((e) => e.status === 'aktiv')
    // Warten: eigener Wartegrund – oder alles Erschienene gesehen und eine
    // neue Staffel ist angekündigt (z. B. Kaiju No. 8 Staffel 3)
    const waiting = all
      .map((e) => {
        const reason = waitingReason(works[e.workId], e)
        return reason ? { entry: e, reason } : null
      })
      .filter((x): x is { entry: (typeof all)[number]; reason: string } => !!x)
      // Mit Termin zuerst (nächster zuerst), dann der Rest
      .sort((a, b) => (a.entry.waitUntil ?? '9999').localeCompare(b.entry.waitUntil ?? '9999'))
    // Eigene Vorhaben (z. B. „alternative Route schauen“), geplante Staffeln und
    // geplante Filme/Bücher einer Reihe – bei Werken, die nicht ganz geplant sind
    const plans = all
      .filter((e) => e.status !== 'abgebrochen' && works[e.workId])
      .map((e) => ({
        entry: e,
        parts: plannedParts(works[e.workId]!, e, entries, works).filter(
          (p) => p.kind === 'vorhaben' || e.status !== 'geplant',
        ),
      }))
      .filter((x) => x.parts.length)
    const planned = all.filter((e) => e.status === 'geplant' && !e.waitReason)
    const paused = all.filter((e) => e.status === 'pausiert' && !e.waitReason)
    const done = all
      .filter((e) => e.status === 'abgeschlossen')
      .sort((a, b) => (b.endDate ?? '').localeCompare(a.endDate ?? ''))
    const continueWatching = active
      .map((e) => ({ entry: e, next: nextEpisode(works[e.workId]!, e) }))
      .filter((x) => x.next)
    return { active, waiting, plans, planned, paused, done, continueWatching }
  }, [entries, works])

  const upcoming = useMemo(() => upcomingReleases(30).slice(0, 5), [works, entries])

  function quickCapture() {
    const title = quickTitle.trim()
    if (!title) return
    navigate(`/suche?q=${encodeURIComponent(title)}`)
  }

  const greeting = (() => {
    const h = new Date().getHours()
    if (h < 11) return 'Guten Morgen'
    if (h < 18) return 'Hallo'
    return 'Guten Abend'
  })()

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greeting}{profile.displayName ? `, ${profile.displayName}` : ''}</h1>
          <p className="sub">
            Dein Überblick über alles, was du gerade schaust, liest und spielst.
          </p>
        </div>
        <Link className="btn primary" to="/suche">
          <Icon name="search" size={15} /> Werk suchen
        </Link>
      </div>

      {/* Schnellsuche (F13.8) */}
      <form
        className="row card flat"
        style={{ padding: 12, marginBottom: 20 }}
        onSubmit={(e) => {
          e.preventDefault()
          quickCapture()
        }}
      >
        <Icon name="search" size={15} />
        <input
          className="input"
          style={{ flex: 1, border: 'none', background: 'transparent', padding: '4px 6px' }}
          placeholder="Schnellsuche: Titel eintippen und Enter – findet Anime, Serien, Spiele, Manga, Bücher …"
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
        />
        {quickTitle.trim() && (
          <button className="btn sm primary" type="submit">Suchen</button>
        )}
      </form>

      {incoming.length > 0 && (
        <Link to="/freunde" className="card flat request-card incoming dash-request">
          <Icon name="users" size={18} />
          <span style={{ flex: 1 }}>
            <strong>
              {incoming.length === 1
                ? `${friendName(incoming[0]!)} möchte mit dir befreundet sein`
                : `${incoming.length} Freundschaftsanfragen warten auf dich`}
            </strong>
          </span>
          <span className="btn sm primary">Ansehen</span>
        </Link>
      )}

      {isEmpty && (
        <div className="card welcome">
          <h2>Willkommen bei Medienradar</h2>
          <p className="muted" style={{ marginTop: 6, maxWidth: 620 }}>
            Halte an einem Ort fest, was du schaust, liest und spielst – mit Covern,
            Fortschritt, Tierlisten und Empfehlungen. Such einfach dein erstes Werk.
          </p>
          <div className="row" style={{ marginTop: 16 }}>
            <Link className="btn primary" to="/suche">
              <Icon name="search" size={15} /> Erstes Werk suchen
            </Link>
            {!session && (
              <Link className="btn" to="/einstellungen?tab=konto">
                <Icon name="user" size={15} /> Konto anlegen
              </Link>
            )}
            <button
              className="btn ghost"
              onClick={() => {
                loadDemoData()
                push('Beispieldaten geladen – entfernen unter Einstellungen → Import & Export', true)
              }}
            >
              Mit Beispieldaten ausprobieren
            </button>
          </div>
          <div className="grid cols-3" style={{ marginTop: 20 }}>
            <div>
              <strong><Icon name="library" size={14} /> Bibliothek</strong>
              <p className="faint" style={{ marginTop: 4 }}>
                Anime, Serien, Filme, Spiele, Manga, Bücher – mit Status, Bewertung und
                genau den Staffeln, die für dich zählen.
              </p>
            </div>
            <div>
              <strong><Icon name="layers" size={14} /> Sammlungen</strong>
              <p className="faint" style={{ marginTop: 4 }}>
                Tierlisten und Rankings für Werke und Charaktere – per Link teilbar.
              </p>
            </div>
            <div>
              <strong><Icon name="sparkle" size={14} /> Empfehlungen</strong>
              <p className="faint" style={{ marginTop: 4 }}>
                Die KI schlägt Neues vor, passend zu deinen Lieblingswerken und -figuren.
              </p>
            </div>
          </div>
          {!session && (
            <p className="faint" style={{ marginTop: 16 }}>
              Du kannst alles als Gast ausprobieren – deine Daten bleiben dann nur in
              diesem Browser. Mit einem Konto werden sie gesichert und beim ersten
              Anmelden automatisch übernommen; KI, Nachrichten und Teilen brauchen ein Konto.
            </p>
          )}
        </div>
      )}

      {!isEmpty && !session && (
        <div className="card flat" style={{ marginBottom: 20, padding: 12 }}>
          <div className="row" style={{ gap: 8 }}>
            <Icon name="info" size={15} />
            <span className="muted" style={{ flex: 1 }}>
              {lastAccount
                ? 'Du bist auf diesem Gerät nicht mehr angemeldet. Deine Daten sind noch da – melde dich wieder an, damit sie gesichert werden.'
                : 'Du bist als Gast unterwegs – deine Bibliothek liegt nur in diesem Browser.'}
            </span>
            <Link className="btn sm" to="/einstellungen?tab=konto">{lastAccount ? 'Wieder anmelden' : 'Konto anlegen & sichern'}</Link>
          </div>
        </div>
      )}

      {/* Weiter bei Folge oder Kapitel */}
      {lists.continueWatching.length > 0 && (
        <section style={{ marginBottom: 26 }}>
          <h2 style={{ marginBottom: 12 }}>Weiter bei Folge</h2>
          <div className="grid cards-auto">
            {lists.continueWatching.map(({ entry, next }) => {
              const work = works[entry.workId]!
              return (
                <div key={entry.workId} className="card flat" style={{ padding: 14 }}>
                  <div className="row between">
                    <Link to={`/werk/${work.id}`} style={{ color: 'inherit', fontWeight: 600 }}>
                      {work.title}
                    </Link>
                    <span className="badge accent">{episodeLabel(next!)}</span>
                  </div>
                  <p className="muted" style={{ marginTop: 4 }}>
                    {next!.name}
                    {next!.airdate && next!.airdate > todayISO()
                      ? ` · erscheint ${relativeDays(next!.airdate)}`
                      : ''}
                  </p>
                  <div className="row" style={{ marginTop: 10 }}>
                    <button
                      className="btn sm primary"
                      onClick={() => {
                        toggleEpisode(work.id, next!.id, true)
                        push(`${episodeLabel(next!)} von „${work.title}“ abgehakt`, true)
                      }}
                    >
                      <Icon name="check" size={13} /> Als gesehen
                    </button>
                    <Link to={`/werk/${work.id}`} className="btn sm ghost">
                      Alle Folgen
                    </Link>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <div className="grid cols-2 dash-grid" style={{ alignItems: 'start', display: isEmpty ? 'none' : undefined }}>
        <div>
          {/* Gerade aktiv */}
          <section style={{ marginBottom: 26 }}>
            <div className="row between" style={{ marginBottom: 12 }}>
              <h2>Gerade aktiv</h2>
              <Link to="/bibliothek?status=aktiv" className="faint">Alle →</Link>
            </div>
            <div className="grid cards-auto">
              {lists.active.map((e) => (
                <WorkCard key={e.workId} work={works[e.workId]!} entry={e} quick />
              ))}
              {lists.active.length === 0 && (
                <Empty title="Nichts aktiv">
                  Füge ein Werk hinzu oder setze eines auf „Aktiv“. Mehrere parallele Titel
                  sind ausdrücklich erlaubt.
                </Empty>
              )}
            </div>
          </section>

          {/* Als Nächstes */}
          <section style={{ marginBottom: 26 }}>
            <div className="row between" style={{ marginBottom: 12 }}>
              <h2>Als Nächstes</h2>
              <Link to="/bibliothek?status=geplant" className="faint">Alle →</Link>
            </div>
            {/* 4 Karten – auf breiten Bildschirmen 6 bzw. 10 (zwei volle Reihen) */}
            <div className="grid cards-auto dash-next">
              {lists.planned.slice(0, 10).map((e) => (
                <WorkCard key={e.workId} work={works[e.workId]!} entry={e} />
              ))}
              {lists.planned.length === 0 && (
                <p className="muted">Keine geplanten Titel.</p>
              )}
            </div>
          </section>
        </div>

        <div className="dash-side">
          {/* Neues von Freunden (nur mit Konto und bestätigten Freunden) */}
          <FriendActivity compact limit={5} />

          {/* Nächste Veröffentlichungen */}
          <section className="card" style={{ marginBottom: 14 }}>
            <div className="card-title">
              <h3><Icon name="radar" size={15} /> Nächste Veröffentlichungen</h3>
              <Link to="/radar" className="faint">Radar →</Link>
            </div>
            {upcoming.length === 0 ? (
              <p className="muted">
                Keine bekannten Termine in den nächsten 30 Tagen. Füge Serien über die
                TVmaze-Suche hinzu, damit der Radar Termine kennt.
              </p>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {upcoming.map((u) => (
                  <Link key={u.workId + u.date + u.label} to={`/werk/${u.workId}`} className="row between" style={{ color: 'inherit' }}>
                    <span style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 13.5 }}>{u.workTitle}</strong>
                      <div className="faint">{u.label}</div>
                    </span>
                    <span className="badge amber">{relativeDays(u.date)}</span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Warte auf neue Inhalte */}
          <section className="card" style={{ marginBottom: 14 }}>
            <div className="card-title">
              <h3><Icon name="clock" size={15} /> Warte auf neue Inhalte</h3>
            </div>
            {lists.waiting.length === 0 ? (
              <p className="muted">Nichts, worauf du wartest – keine angekündigten Staffeln.</p>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {lists.waiting.map(({ entry: e, reason }) => (
                  <Link key={e.workId} to={`/werk/${e.workId}`} style={{ color: 'inherit' }}>
                    <strong style={{ fontSize: 13.5 }}>{works[e.workId]!.title}</strong>
                    <div className="faint">{reason}</div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Eigene Vorhaben */}
          {lists.plans.length > 0 && (
            <section className="card" style={{ marginBottom: 14 }}>
              <div className="card-title">
                <h3><Icon name="note" size={15} /> Vorgenommen</h3>
              </div>
              <div className="stack" style={{ gap: 10 }}>
                {lists.plans.map(({ entry: e, parts }) => (
                  <Link key={e.workId} to={`/werk/${e.workId}`} style={{ color: 'inherit' }}>
                    <strong style={{ fontSize: 13.5 }}>{works[e.workId]!.title}</strong>
                    {parts.map((p) => (
                      <div key={p.kind} className="faint">
                        {p.kind === 'vorhaben' ? p.text : p.text.charAt(0).toUpperCase() + p.text.slice(1)}
                      </div>
                    ))}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Pausiert mit Wiedereinstieg */}
          {lists.paused.length > 0 && (
            <section className="card" style={{ marginBottom: 14 }}>
              <div className="card-title">
                <h3><Icon name="note" size={15} /> Pausiert – Wiedereinstieg bereit</h3>
              </div>
              <div className="stack" style={{ gap: 10 }}>
                {lists.paused.map((e) => (
                  <Link key={e.workId} to={`/werk/${e.workId}`} style={{ color: 'inherit' }}>
                    <strong style={{ fontSize: 13.5 }}>{works[e.workId]!.title}</strong>
                    {e.reentry && <div className="faint clamp-2">{e.reentry.lastState}</div>}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Zuletzt abgeschlossen */}
          <section className="card">
            <div className="card-title">
              <h3><Icon name="check" size={15} /> Zuletzt abgeschlossen</h3>
            </div>
            {lists.done.length === 0 ? (
              <p className="muted">Noch nichts abgeschlossen.</p>
            ) : (
              <div className="stack" style={{ gap: 10 }}>
                {lists.done.slice(0, 4).map((e) => (
                  <Link key={e.workId} to={`/werk/${e.workId}`} className="row between" style={{ color: 'inherit' }}>
                    <strong style={{ fontSize: 13.5 }}>{works[e.workId]!.title}</strong>
                    <span className="faint">{e.endDate ? formatDate(e.endDate) : ''}</span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

    </>
  )
}
