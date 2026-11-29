// Release-Radar (F03): verfolgte Werke, kommende Termine, Staffelstand
// und manuelles Quellen-Update (der „Hintergrundjob“ des Prototyps).

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { runRadarUpdate, upcomingReleases, type RadarResult } from '../lib/radar'
import { useStore, useToasts } from '../lib/store'
import { formatDate, formatDateTime, relativeDays, seasonSummaries } from '../lib/utils'
import { Cover, Empty, Icon, ReleaseBadge } from '../components/ui'

export default function Radar() {
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const lastRun = useStore((s) => s.lastRadarRun)
  const push = useToasts((s) => s.push)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RadarResult | null>(null)

  const upcoming = useMemo(() => upcomingReleases(90), [works, entries])
  const tracked = useMemo(
    () =>
      Object.values(entries)
        .map((e) => works[e.workId]!)
        .filter((w) => w && (w.episodes?.length || w.external.source === 'tvmaze')),
    [entries, works],
  )

  async function update() {
    setRunning(true)
    setResult(null)
    try {
      const r = await runRadarUpdate()
      setResult(r)
      push(
        r.newsCreated > 0
          ? `${r.newsCreated} neue Meldung(en) – ${r.checked} Serien geprüft`
          : `Keine Änderungen – ${r.checked} Serien geprüft`,
      )
    } catch (e) {
      push('Update fehlgeschlagen – Quellen gerade nicht erreichbar')
    } finally {
      setRunning(false)
    }
  }

  const byMonth = useMemo(() => {
    const map = new Map<string, typeof upcoming>()
    for (const u of upcoming) {
      const key = u.date.slice(0, 7)
      map.set(key, [...(map.get(key) ?? []), u])
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [upcoming])

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Release-Radar</h1>
          <p className="sub">
            Was passiert als Nächstes mit den Werken, die dich interessieren? Verfolgt
            werden alle Serien deiner Bibliothek mit TVmaze-Verknüpfung.
          </p>
        </div>
        <div className="stack" style={{ alignItems: 'flex-end', gap: 6 }}>
          <button className="btn primary" onClick={update} disabled={running}>
            <Icon name="refresh" size={15} /> {running ? 'Prüft Quellen …' : 'Quellen aktualisieren'}
          </button>
          <span className="faint">
            Letzter erfolgreicher Abruf: {lastRun ? formatDateTime(lastRun) : 'noch nie'}
          </span>
        </div>
      </div>

      {result && result.failed.length > 0 && (
        <div className="card flat" style={{ borderColor: 'rgba(245,185,80,.4)', marginBottom: 14 }}>
          <div className="row" style={{ color: 'var(--amber)' }}>
            <Icon name="warn" />
            {result.failed.length} Abruf(e) fehlgeschlagen – wird beim nächsten Update erneut versucht:
            {' '}{result.failed.map((f) => f.title).join(', ')}
          </div>
        </div>
      )}

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        {/* Kommende Termine */}
        <section>
          <h2 style={{ marginBottom: 12 }}>Nächste 90 Tage</h2>
          {upcoming.length === 0 ? (
            <Empty title="Keine bekannten Termine">
              Füge Serien über die TVmaze-Suche hinzu oder aktualisiere die Quellen.
              Fehlende regionale Angaben bleiben offen sichtbar.
            </Empty>
          ) : (
            <div className="timeline">
              {byMonth.map(([month, items]) => (
                <div key={month}>
                  <div className="faint" style={{ marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 700, fontSize: 11 }}>
                    {new Date(month + '-01T12:00:00').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}
                  </div>
                  {items.map((u, i) => (
                    <div key={i} className={`timeline-item${u.kind === 'release' ? ' amber' : ''}`}>
                      <div className="row between">
                        <Link to={`/werk/${u.workId}`} style={{ color: 'inherit', fontWeight: 600, fontSize: 14 }}>
                          {u.workTitle}
                        </Link>
                        <span className="badge neutral">{relativeDays(u.date)}</span>
                      </div>
                      <div className="muted">{u.label} · {formatDate(u.date)}</div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Verfolgte Serien mit Staffelstand */}
        <section>
          <h2 style={{ marginBottom: 12 }}>Verfolgte Serien</h2>
          <div className="stack">
            {tracked.length === 0 && (
              <Empty title="Noch keine verfolgten Serien">
                Der Radar verfolgt Serien und Anime aus deiner Bibliothek. Spiele, Bücher
                und Manga lassen sich manuell mit Terminen versehen.
              </Empty>
            )}
            {tracked.map((w) => {
              const seasons = seasonSummaries(w)
              const last = seasons.at(-1)
              return (
                <Link key={w.id} to={`/werk/${w.id}`} className="work-card">
                  <Cover title={w.title} image={w.image} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row between">
                      <strong style={{ fontSize: 14.5 }}>{w.title}</strong>
                      <ReleaseBadge status={w.releaseStatus} />
                    </div>
                    {last && (
                      <div className="muted" style={{ marginTop: 5 }}>
                        Staffel {last.season}: {last.aired}/{last.total} Folgen erschienen
                        {last.complete && ' · vollständig'}
                        {last.expectedComplete &&
                          ` · voraussichtlich vollständig ab ${formatDate(last.expectedComplete)} (berechnet)`}
                        {last.open && ' · Abschluss offen'}
                      </div>
                    )}
                    <div className="faint" style={{ marginTop: 4 }}>
                      Quelle: {w.external.source === 'tvmaze' ? 'TVmaze' : 'manuell'} · geprüft:{' '}
                      {w.external.lastChecked ? formatDateTime(w.external.lastChecked) : 'nie'}
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>

          <div className="card flat" style={{ marginTop: 14 }}>
            <div className="row" style={{ gap: 8 }}>
              <Icon name="info" size={15} />
              <p className="faint" style={{ flex: 1 }}>
                Verlässlichkeit und Datum werden getrennt behandelt: Meldungen tragen
                Quelle, Veröffentlichungsdatum und Prüfzeitpunkt. Ein berechneter Termin
                ist von einem bestätigten Finale unterscheidbar. Benachrichtigungen
                entstehen nur bei tatsächlichen Änderungen – kein doppelter Hinweis bei
                wiederholtem Abruf.
              </p>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
