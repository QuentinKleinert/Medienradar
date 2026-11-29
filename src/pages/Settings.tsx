// Einstellungen: Profil, Spoilerprofil (F13.3), Import mit Vorschau und
// Bericht (F10), Datenexport, Papierkorb (F13.8), Quellen & Attribution,
// Demodaten und Zurücksetzen.

import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { listAiModels, pingAi } from '../lib/ai'
import { fetchProxyStatus, type ProxyStatus } from '../lib/api/proxied'
import {
  authErrorText,
  authLinkErrorText,
  pullState,
  pushState,
  resendConfirmation,
  restoreBackup,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOut,
  signUpWithEmail,
  useAuth,
} from '../lib/auth'
import { PasswordForm } from '../components/AuthDialogs'
import { deleteBackup, listBackups, readBackup, type BackupMeta } from '../lib/backup'
import { exportAllJSON, useStore, useToasts } from '../lib/store'
import { applyTitlePreference } from '../lib/titles'
import { fetchAuthSettings } from '../lib/supabase'
import { mapStatus, matchRows, parseImportText } from '../lib/importer'
import type { ImportRow, SpoilerMode, Work } from '../lib/types'
import { download, formatDateTime, todayISO, uid } from '../lib/utils'
import { Empty, Icon, Modal, Switch } from '../components/ui'

type Tab = 'konto' | 'profil' | 'titel' | 'apis' | 'spoiler' | 'daten' | 'papierkorb' | 'quellen'

export default function Settings() {
  // Der Reiter steht in der Adresse – so wirken auch Links wie „Wieder anmelden“
  const [params, setParams] = useSearchParams()
  const isAdmin = useAuth((st) => st.isAdmin)
  const tab = (params.get('tab') as Tab) || 'konto'
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true })
  // Die technische Einrichtung sieht nur der Betreiber
  const activeTab: Tab = tab === 'apis' && !isAdmin ? 'konto' : tab

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Einstellungen</h1>
          <p className="sub">Konto, Profil, Spoilerschutz, Datenkontrolle und Quellen.</p>
        </div>
      </div>

      <div className="tabs">
        {(
          [
            ['konto', 'Konto & Sync'],
            ['profil', 'Profil'],
            ['titel', 'Titel & Sprache'],
            ...(isAdmin ? ([['apis', 'Betreiber: APIs & KI']] as [Tab, string][]) : []),
            ['spoiler', 'Spoilerprofil'],
            ['daten', 'Import & Export'],
            ['papierkorb', 'Papierkorb'],
            ['quellen', 'Quellen & Attribution'],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button key={t} className={`tab${activeTab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'konto' && <AccountTab />}
      {activeTab === 'profil' && <ProfileTab />}
      {activeTab === 'titel' && <TitleTab />}
      {activeTab === 'apis' && <ApiTab />}
      {activeTab === 'spoiler' && <SpoilerTab />}
      {activeTab === 'daten' && <DataTab />}
      {activeTab === 'papierkorb' && <TrashTab />}
      {activeTab === 'quellen' && <SourcesTab />}
    </>
  )
}

// ─── Profil ───────────────────────────────────────────────────────────────

function ProfileTab() {
  const profile = useStore((s) => s.profile)
  const setProfile = useStore((s) => s.setProfile)

  return (
    <div className="card" style={{ maxWidth: 560 }}>
      <div className="stack">
        <label className="field">
          Anzeigename
          <input className="input" value={profile.displayName} onChange={(e) => setProfile({ displayName: e.target.value })} />
        </label>
        <label className="field">
          Kurzbeschreibung
          <textarea className="textarea" value={profile.bio} onChange={(e) => setProfile({ bio: e.target.value })} />
        </label>
        <label className="field">
          Akzentfarbe
          <input type="color" className="input" style={{ height: 42, padding: 4 }} value={profile.accent} onChange={(e) => setProfile({ accent: e.target.value })} />
        </label>
        <p className="faint">
          Ob und wie dein Profil geteilt wird, steuerst du auf der Seite{' '}
          <Link to="/profil">Mein Profil</Link>.
        </p>
      </div>
    </div>
  )
}

// ─── Titel: Deutsch oder Englisch ─────────────────────────────────────────

function TitleTab() {
  const lang = useStore((s) => s.profile.titleLang ?? 'de')
  const setProfile = useStore((s) => s.setProfile)
  const push = useToasts((s) => s.push)
  const [busy, setBusy] = useState(false)

  async function choose(next: 'de' | 'en') {
    if (busy || next === lang) return
    setProfile({ titleLang: next })
    setBusy(true)
    try {
      const n = await applyTitlePreference(next)
      const word = next === 'en' ? 'Englisch' : 'Deutsch'
      push(n ? `${n} Titel auf ${word} umgestellt` : `Alle Titel stehen schon auf ${word}`)
    } catch {
      push('TMDB ist gerade nicht erreichbar – die Titel werden später umgestellt')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <h3 style={{ marginBottom: 6 }}>Titel von Filmen & Serien</h3>
      <p className="faint" style={{ marginBottom: 14 }}>
        Filme und Serien gibt es meist mit deutschem und englischem Titel – z. B. „Selbst ist
        die Braut“ / „The Proposal“ oder „Haus des Geldes“ / „Money Heist“. Wähle, welcher in
        deiner Bibliothek, auf deinem Profil und in der Suche stehen soll.
      </p>
      <div className="row" style={{ gap: 8 }}>
        {(
          [
            ['de', 'Deutsch', 'Selbst ist die Braut'],
            ['en', 'Englisch', 'The Proposal'],
          ] as const
        ).map(([k, label, example]) => (
          <button
            key={k}
            className={`lang-option${lang === k ? ' on' : ''}`}
            onClick={() => void choose(k)}
            disabled={busy}
            aria-pressed={lang === k}
          >
            <span className="lang-option-label">
              {lang === k && <Icon name="check" size={14} />} {label}
            </span>
            <span className="faint">„{example}“</span>
          </button>
        ))}
      </div>
      {busy && (
        <p className="row faint" style={{ gap: 8, marginTop: 12 }}>
          <span className="spinner" /> Schlägt die Titel bei TMDB nach und stellt deine Bibliothek um …
        </p>
      )}
      <ul className="faint" style={{ marginTop: 14, paddingLeft: 18, lineHeight: 1.7 }}>
        <li>Gilt für alles, was schon in deiner Bibliothek ist, und für alles, was du neu hinzufügst.</li>
        <li>
          Einzelne Werke stellst du auf ihrer Seite unter der Überschrift um (Titel antippen oder
          „Eigener“). Selbst gewählte Titel bleiben, auch wenn du hier umschaltest.
        </li>
        <li>Anime-Titel kommen von AniList und stehen meist schon auf Englisch.</li>
      </ul>
    </div>
  )
}

// ─── Spoilerprofil (F13.3) ────────────────────────────────────────────────

function SpoilerTab() {
  const sp = useStore((s) => s.spoilerProfile)
  const setSp = useStore((s) => s.setSpoilerProfile)

  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <h3 style={{ marginBottom: 6 }}>Persönliches Spoilerprofil</h3>
      <p className="faint" style={{ marginBottom: 16 }}>
        Wirkt auf Beschreibungen und Folgentitel in der ganzen App. Automatische Filter
        können keine absolute Spoilerfreiheit garantieren – unsichere Inhalte bleiben
        sichtbar verdeckt statt heimlich gezeigt.
      </p>
      <div className="row" style={{ marginBottom: 18 }}>
        {(
          [
            ['streng', 'Streng', 'Ungeprüfte Inhalte zuerst verbergen; Folgentitel ungesehener Episoden verdeckt.'],
            ['standard', 'Standard', 'Markierte Spoiler werden verdeckt – in der Suche auch die Beschreibungen von Fortsetzungen.'],
            ['offen', 'Offen', 'Alles sichtbar.'],
          ] as [SpoilerMode, string, string][]
        ).map(([mode, label, desc]) => (
          <button
            key={mode}
            className="card flat"
            style={{
              flex: 1,
              minWidth: 150,
              cursor: 'pointer',
              textAlign: 'left',
              borderColor: sp.mode === mode ? 'var(--accent)' : undefined,
              background: sp.mode === mode ? 'var(--accent-soft)' : undefined,
            }}
            onClick={() => setSp({ mode })}
          >
            <strong>{label}</strong>
            <p className="faint" style={{ marginTop: 4 }}>{desc}</p>
          </button>
        ))}
      </div>
      <div className="stack">
        <Switch checked={sp.showReleaseDates} onChange={(v) => setSp({ showReleaseDates: v })} label="Veröffentlichungstermine zeigen" />
        <Switch checked={sp.showTrailers} onChange={(v) => setSp({ showTrailers: v })} label="Trailer-Meldungen zeigen" />
        <Switch checked={sp.showCharacterNames} onChange={(v) => setSp({ showCharacterNames: v })} label="Bekannte Figurennamen zeigen" />
        <Switch
          checked={sp.showPlotDetails}
          onChange={(v) => setSp({ showPlotDetails: v })}
          label="Handlungsdetails zeigen"
          hint="Im strengen Modus werden Beschreibungen sonst erst nach Klick aufgedeckt."
        />
      </div>
      <p className="faint" style={{ marginTop: 14 }}>
        Dein bekannter Stand je Werk (z. B. „Anime komplett, Manga bis Band 12“) lässt
        sich auf jeder Werkseite unter „Wiedereinstieg“ notieren. Anime-Folge 8 sagt
        nichts über deinen Manga-Fortschritt aus – solche Zuordnungen bleiben manuell.
      </p>
    </div>
  )
}

// ─── Import & Export (F10) ────────────────────────────────────────────────

function DataTab() {
  const push = useToasts((s) => s.push)
  const importReports = useStore((s) => s.importReports)
  const importAll = useStore((s) => s.importAll)
  const [showImport, setShowImport] = useState(false)
  const [restoreText, setRestoreText] = useState('')

  return (
    <div className="grid cols-2" style={{ alignItems: 'start' }}>
      <div className="stack">
        <div className="card">
          <h3 style={{ marginBottom: 6 }}>Listen importieren</h3>
          <p className="faint" style={{ marginBottom: 12 }}>
            Eingefügter Text, CSV (Titel;Status;Fortschritt) oder JSON. Mit Vorschau,
            Katalog-Abgleich und Bericht – unsichere Zuordnungen werden nie
            stillschweigend übernommen, und der Import ist rückgängig machbar.
          </p>
          <button className="btn primary" onClick={() => setShowImport(true)}>
            <Icon name="upload" size={14} /> Import starten
          </button>
          {importReports.length > 0 && (
            <>
              <hr className="divider" />
              <h3 style={{ marginBottom: 8 }}>Bisherige Importberichte</h3>
              {importReports.map((r, i) => (
                <div key={i} className="row between" style={{ padding: '5px 0', fontSize: 13 }}>
                  <span className="faint">{formatDateTime(r.date)}</span>
                  <span>
                    <span className="badge green">{r.taken} übernommen</span>{' '}
                    <span className="badge neutral">{r.skipped} übersprungen</span>{' '}
                    <span className="badge amber">{r.open} offen</span>
                  </span>
                </div>
              ))}
            </>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginBottom: 6 }}>Deine Daten exportieren</h3>
          <p className="faint" style={{ marginBottom: 12 }}>
            Vollständiger Export als JSON – Bibliothek, Fortschritt, Sammlungen,
            Meldungen, Einstellungen. Deine Daten gehören dir.
          </p>
          <div className="row">
            <button
              className="btn"
              onClick={() => {
                download(`medienradar-export-${todayISO()}.json`, exportAllJSON(), 'application/json')
                push('Export heruntergeladen')
              }}
            >
              <Icon name="download" size={14} /> JSON-Export
            </button>
          </div>
          <hr className="divider" />
          <h3 style={{ marginBottom: 8 }}>Export wiederherstellen</h3>
          <textarea
            className="textarea"
            placeholder="Inhalt einer Export-Datei hier einfügen …"
            value={restoreText}
            onChange={(e) => setRestoreText(e.target.value)}
          />
          <button
            className="btn sm"
            style={{ marginTop: 8 }}
            disabled={!restoreText.trim()}
            onClick={() => {
              const result = importAll(restoreText)
              push(result.message, result.ok)
              if (result.ok) setRestoreText('')
            }}
          >
            Wiederherstellen (ersetzt aktuelle Daten, rückgängig machbar)
          </button>
        </div>
      </div>

      <DangerZone />

      {showImport && <ImportWizard onClose={() => setShowImport(false)} />}
    </div>
  )
}

function ImportWizard({ onClose }: { onClose: () => void }) {
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)
  const addToLibrary = useStore((s) => s.addToLibrary)
  const updateEntry = useStore((s) => s.updateEntry)
  const addImportReport = useStore((s) => s.addImportReport)
  const push = useToasts((s) => s.push)
  const [text, setText] = useState('')
  const [rows, setRows] = useState<ImportRow[] | null>(null)

  function preview() {
    const parsed = parseImportText(text)
    if (!parsed.length) {
      push('Keine Einträge erkannt – Format prüfen')
      return
    }
    setRows(matchRows(parsed, works))
  }

  function setDecision(i: number, decision: ImportRow['decision']) {
    setRows((r) => r!.map((row, j) => (j === i ? { ...row, decision } : row)))
  }

  function run() {
    if (!rows) return
    let taken = 0
    let skipped = 0
    let open = 0
    for (const row of rows) {
      if (row.decision === 'ueberspringen') {
        skipped++
        continue
      }
      if (row.decision === 'offen') {
        open++
        continue
      }
      const status = mapStatus(row.status)
      if (row.match) {
        if (!entries[row.match.workId]) {
          addToLibrary(works[row.match.workId]!, status)
        } else {
          updateEntry(row.match.workId, { status })
        }
      } else {
        const work: Work = {
          id: uid('w_'),
          type: 'serie',
          title: row.title,
          genres: [],
          external: { source: 'manuell', attribution: 'Importiert (privat)' },
        }
        addToLibrary(work, status)
      }
      taken++
    }
    addImportReport({ date: new Date().toISOString(), taken, skipped, open })
    push(`Import abgeschlossen: ${taken} übernommen, ${skipped} übersprungen, ${open} offen`, true)
    onClose()
  }

  return (
    <Modal title="Listen importieren" onClose={onClose} wide>
      {!rows ? (
        <div className="stack">
          <p className="muted">
            Einfügen: eine Zeile pro Titel („Titel – Status“), CSV mit Kopfzeile
            (Titel;Status;Fortschritt) oder ein JSON-Array mit title/status.
          </p>
          <textarea
            className="textarea"
            style={{ minHeight: 180 }}
            placeholder={'Frieren – aktiv\nVinland Saga – abgeschlossen\nBaldur’s Gate 3 – geplant'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoFocus
          />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn primary" onClick={preview} disabled={!text.trim()}>
              Vorschau anzeigen
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="muted" style={{ marginBottom: 12 }}>
            {rows.length} Einträge erkannt. Unsichere Zuordnungen stehen auf „offen“ und
            werden nicht automatisch übernommen – entscheide selbst.
          </p>
          <div style={{ maxHeight: 380, overflowY: 'auto' }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Titel</th>
                  <th>Status</th>
                  <th>Katalogtreffer</th>
                  <th>Entscheidung</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>
                    <td><strong>{row.title}</strong></td>
                    <td>{mapStatus(row.status)}</td>
                    <td>
                      {row.match ? (
                        <span className={`badge ${row.match.confidence === 'sicher' ? 'green' : 'amber'}`}>
                          {row.match.title} ({row.match.confidence})
                        </span>
                      ) : (
                        <span className="badge neutral">neu (manuell, privat)</span>
                      )}
                    </td>
                    <td>
                      <select
                        className="select"
                        style={{ padding: '4px 26px 4px 8px', fontSize: 12.5 }}
                        value={row.decision}
                        onChange={(e) => setDecision(i, e.target.value as ImportRow['decision'])}
                      >
                        <option value="uebernehmen">Übernehmen</option>
                        <option value="ueberspringen">Überspringen</option>
                        <option value="offen">Offen lassen</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 14 }}>
            <button className="btn ghost" onClick={() => setRows(null)}>← Zurück</button>
            <button className="btn primary" onClick={run}>
              <Icon name="check" size={14} /> Import ausführen
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}

function DangerZone() {
  const removeDemoData = useStore((s) => s.removeDemoData)
  const loadDemoData = useStore((s) => s.loadDemoData)
  const resetAll = useStore((s) => s.resetAll)
  const push = useToasts((s) => s.push)
  const works = useStore((s) => s.works)
  const demoCount = Object.values(works).filter((w) => w.isDemo).length

  return (
    <div className="stack">
      <div className="card">
        <h3 style={{ marginBottom: 6 }}>Demodaten</h3>
        <p className="faint" style={{ marginBottom: 12 }}>
          {demoCount > 0
            ? `${demoCount} Beispiel-Werke samt Beispiel-Universum, -Sammlungen und -Meldungen sind geladen.`
            : 'Keine Beispieldaten geladen. Neue Nutzer starten leer; zum Ausprobieren lassen sie sich hier einblenden.'}
        </p>
        <div className="row">
          <button
            className="btn"
            disabled={demoCount === 0}
            onClick={() => {
              removeDemoData()
              push('Demodaten entfernt', true)
            }}
          >
            <Icon name="trash" size={14} /> Demodaten entfernen
          </button>
          {demoCount === 0 && (
            <button
              className="btn"
              onClick={() => {
                loadDemoData()
                push('Beispieldaten geladen', true)
              }}
            >
              <Icon name="download" size={14} /> Beispieldaten laden
            </button>
          )}
        </div>
      </div>
      <div className="card" style={{ borderColor: 'rgba(232,101,95,.35)' }}>
        <h3 style={{ marginBottom: 6, color: 'var(--red)' }}>Alles zurücksetzen</h3>
        <p className="faint" style={{ marginBottom: 12 }}>
          Löscht alle Daten in diesem Browser und startet leer. Endgültig – vorher
          exportieren!
        </p>
        <button
          className="btn danger"
          onClick={() => {
            if (window.confirm('Wirklich alle Daten zurücksetzen? Das kann nicht rückgängig gemacht werden.')) {
              resetAll()
              push('App zurückgesetzt')
            }
          }}
        >
          Zurücksetzen
        </button>
      </div>
    </div>
  )
}

// ─── Papierkorb (F13.8) ──────────────────────────────────────────────────

function TrashTab() {
  const trash = useStore((s) => s.trash)
  const restoreFromTrash = useStore((s) => s.restoreFromTrash)
  const purgeTrashItem = useStore((s) => s.purgeTrashItem)
  const emptyTrash = useStore((s) => s.emptyTrash)
  const push = useToasts((s) => s.push)

  return (
    <div className="card" style={{ maxWidth: 680 }}>
      <div className="row between" style={{ marginBottom: 12 }}>
        <h3>Papierkorb ({trash.length})</h3>
        {trash.length > 0 && (
          <button
            className="btn sm danger"
            onClick={() => {
              if (window.confirm(`${trash.length} Element(e) endgültig löschen? Das kann nicht rückgängig gemacht werden.`)) {
                emptyTrash()
                push('Papierkorb geleert')
              }
            }}
          >
            Papierkorb leeren
          </button>
        )}
      </div>
      <p className="faint" style={{ marginBottom: 14 }}>
        Entfernte Einträge und Sammlungen landen hier. Endgültiges Löschen bleibt eine
        bewusste, bestätigte Aktion.
      </p>
      {trash.length === 0 ? (
        <Empty title="Leer">Nichts im Papierkorb.</Empty>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {trash.map((t) => (
            <div key={t.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <span>
                <strong>{t.label}</strong>
                <span className="faint" style={{ marginLeft: 8 }}>
                  {t.kind === 'entry' ? 'Bibliothekseintrag' : 'Sammlung'} · {formatDateTime(t.deletedAt)}
                </span>
              </span>
              <span className="row" style={{ gap: 6 }}>
                <button className="btn xs" onClick={() => { restoreFromTrash(t.id); push(`„${t.label}“ wiederhergestellt`) }}>
                  <Icon name="undo" size={12} /> Wiederherstellen
                </button>
                <button
                  className="btn xs danger"
                  onClick={() => {
                    if (window.confirm(`„${t.label}“ endgültig löschen?`)) purgeTrashItem(t.id)
                  }}
                >
                  Endgültig
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Konto & Cloud-Sync (F10) ────────────────────────────────────────────

const PROJECT_REF = 'mqyucvgccfoauxclnoxn'
const DASHBOARD = `https://supabase.com/dashboard/project/${PROJECT_REF}`

function AccountTab() {
  const session = useAuth((s) => s.session)
  const ready = useAuth((s) => s.ready)

  if (!ready) return <p className="muted">Lädt Konto …</p>
  return session ? <SignedIn /> : <SignIn />
}

function SignedIn() {
  const session = useAuth((s) => s.session)!
  const link = useAuth((s) => s.link)
  const syncStatus = useAuth((s) => s.syncStatus)
  const syncError = useAuth((s) => s.syncError)
  const lastSyncedAt = useAuth((s) => s.lastSyncedAt)
  const choice = useAuth((s) => s.choice)
  const push = useToasts((s) => s.push)
  const [pwOpen, setPwOpen] = useState(false)

  return (
    <div className="grid cols-2" style={{ alignItems: 'start' }}>
      <div className="stack">
        <div className="card">
          <h3 style={{ marginBottom: 10 }}>Angemeldet</h3>
          {link?.error && (
            <p role="alert" className="notice warn" style={{ marginBottom: 12 }}>
              {authLinkErrorText(link)} Du bist weiterhin angemeldet; dein Passwort kannst du auch hier ändern.
            </p>
          )}
          <div className="row" style={{ gap: 12, flexWrap: 'nowrap' }}>
            <div
              className="cover"
              style={{ width: 46, height: 46, borderRadius: '50%', background: 'linear-gradient(135deg, var(--accent), #28667f)', fontSize: 18, flexShrink: 0 }}
            >
              {(session.user.email ?? '?')[0]!.toUpperCase()}
            </div>
            <div style={{ minWidth: 0 }}>
              <strong style={{ overflowWrap: 'anywhere' }}>{session.user.email}</strong>
              <div className="faint">
                Anmeldung über {session.user.app_metadata?.provider === 'google' ? 'Google' : 'E-Mail & Passwort'}
              </div>
            </div>
          </div>
          <hr className="divider" />
          <div className="row" style={{ gap: 8 }}>
            <button
              className="btn"
              onClick={async () => {
                const r = await signOut()
                push(
                  r.cleared
                    ? 'Auf diesem Gerät abgemeldet – deine Daten sind in deinem Konto gesichert und wurden aus diesem Browser entfernt'
                    : 'Abgemeldet – die letzten Änderungen konnten nicht gesichert werden und bleiben deshalb in diesem Browser',
                )
              }}
            >
              Abmelden
            </button>
            <button className="btn ghost sm" onClick={() => setPwOpen((v) => !v)} aria-expanded={pwOpen}>
              Passwort ändern
            </button>
          </div>
          {pwOpen && (
            <div style={{ marginTop: 14 }}>
              <PasswordForm
                submitLabel="Neues Passwort speichern"
                email={session.user.email}
                onDone={() => {
                  setPwOpen(false)
                  push('Passwort geändert')
                }}
              />
            </div>
          )}
          <p className="faint" style={{ marginTop: 12 }}>
            „Abmelden“ gilt nur für dieses Gerät.{' '}
            <button
              className="link-btn"
              onClick={async () => {
                if (!window.confirm('Auf allen Geräten abmelden? Du musst dich dann überall neu anmelden, auch hier.')) return
                const r = await signOut('global')
                push(r.error ?? 'Auf allen Geräten abgemeldet')
              }}
            >
              Auf allen Geräten abmelden
            </button>
          </p>
        </div>
        <Backups userId={session.user.id} />
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 10 }}>Cloud-Sync</h3>
        {choice && (
          <div className="notice" style={{ marginBottom: 12 }}>
            <p>In deinem Konto und in diesem Browser liegen verschiedene Daten. Bis du entscheidest, wird nichts hochgeladen.</p>
            <button className="btn sm primary" style={{ marginTop: 8 }} onClick={() => useAuth.setState({ choiceOpen: true })}>
              Jetzt entscheiden
            </button>
          </div>
        )}
        <div className="row" style={{ gap: 8 }}>
          <span className={`badge ${syncStatus === 'error' ? 'red' : syncStatus === 'syncing' || choice ? 'amber' : 'green'}`}>
            {choice ? 'Entscheidung offen' : syncStatus === 'syncing' ? 'Synchronisiert …' : syncStatus === 'error' ? 'Fehler' : 'Aktiv'}
          </span>
          <span className="faint">
            Letzter Abgleich: {lastSyncedAt ? formatDateTime(lastSyncedAt) : 'noch keiner'}
          </span>
        </div>
        {syncError && <p style={{ color: 'var(--red)', fontSize: 13, marginTop: 8 }}>{syncError}</p>}
        <p className="faint" style={{ margin: '10px 0' }}>
          Änderungen werden wenige Sekunden später automatisch in dein Konto
          gesichert. Auf einem anderen Gerät meldest du dich einfach an – der neueste
          Stand wird geladen. Nur du kannst deine Daten lesen.
        </p>
        <div className="row">
          <button
            className="btn sm"
            disabled={!!choice}
            onClick={async () => push((await pushState()) ? 'In die Cloud hochgeladen' : 'Hochladen fehlgeschlagen')}
          >
            <Icon name="upload" size={13} /> Jetzt hochladen
          </button>
          <button
            className="btn sm"
            onClick={async () => {
              if (!window.confirm('Cloud-Stand laden? Das ersetzt die Daten in diesem Browser (der bisherige Stand wird gesichert).')) return
              push((await pullState()) ? 'Cloud-Stand geladen' : 'Kein Cloud-Stand gefunden', true)
            }}
          >
            <Icon name="download" size={13} /> Cloud-Stand laden
          </button>
        </div>
      </div>
    </div>
  )
}

// Sicherungen in diesem Browser – entstehen, bevor ein Stand ersetzt wird
function Backups({ userId }: { userId?: string }) {
  const push = useToasts((s) => s.push)
  const synced = useAuth((s) => s.lastSyncedAt)
  const [list, setList] = useState<BackupMeta[]>([])
  const load = () => void listBackups(userId).then(setList)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [userId, synced])
  if (!list.length) return null
  return (
    <div className="card">
      <h3 style={{ marginBottom: 6 }}>Sicherungen in diesem Browser</h3>
      <p className="faint" style={{ marginBottom: 10 }}>Bevor ein Stand ersetzt wurde, hat die App ihn hier aufgehoben.</p>
      <div className="stack" style={{ gap: 8 }}>
        {list.map((b) => (
          <div key={b.id} className="row between" style={{ gap: 8 }}>
            <span style={{ minWidth: 0, fontSize: 13 }}>
              <strong>{b.works} {b.works === 1 ? 'Werk' : 'Werke'}</strong> · {formatDateTime(b.at)}
              {b.unsaved && <span className="badge amber" style={{ marginLeft: 6 }}>nicht im Konto</span>}
              <span className="faint" style={{ display: 'block' }}>{b.reason}</span>
            </span>
            <span className="row" style={{ gap: 4 }}>
              <button
                className="btn xs"
                onClick={async () => {
                  if (!window.confirm(`Diese Sicherung (${b.works} ${b.works === 1 ? 'Werk' : 'Werke'}) zurückholen? Der jetzige Stand wird vorher ebenfalls gesichert.`)) return
                  push((await restoreBackup(b.id)) ? 'Sicherung zurückgeholt' : 'Sicherung konnte nicht gelesen werden')
                  load()
                }}
              >
                Zurückholen
              </button>
              <button
                className="btn xs ghost"
                onClick={async () => {
                  const json = await readBackup(b.id)
                  if (json) download(`medienradar-sicherung-${b.at.slice(0, 10)}.json`, json, 'application/json')
                }}
              >
                Datei
              </button>
              <button
                className="btn xs ghost"
                aria-label="Sicherung löschen"
                onClick={async () => {
                  if (!window.confirm('Diese Sicherung endgültig löschen?')) return
                  await deleteBackup(b.id)
                  load()
                }}
              >
                <Icon name="x" size={12} />
              </button>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function SignIn() {
  const lastAccount = useAuth((s) => s.lastAccount)
  const link = useAuth((s) => s.link)
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>(() => (link?.error ? 'reset' : 'login'))
  const [email, setEmail] = useState(lastAccount?.email ?? '')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string; resend?: boolean } | null>(null)
  const [wait, setWait] = useState(0) // Sekunden bis zur nächsten E-Mail
  const [googleEnabled, setGoogleEnabled] = useState(false)

  useEffect(() => {
    fetchAuthSettings().then((a) => setGoogleEnabled(a.google))
  }, [])
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  function go(m: 'login' | 'signup' | 'reset') {
    setMode(m)
    setMsg(null)
    useAuth.setState({ link: null })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const mail = email.trim()
    setBusy(true)
    setMsg(null)
    useAuth.setState({ link: null })
    try {
      if (mode === 'reset') {
        const { error } = await sendPasswordReset(mail)
        if (error) setMsg({ ok: false, text: authErrorText(error) })
        else
          setMsg({
            ok: true,
            text: 'Wenn es zu dieser Adresse ein Konto gibt, ist jetzt eine E-Mail unterwegs (auch im Spam-Ordner nachsehen). Öffne den Link – danach legst du hier direkt ein neues Passwort fest.',
          })
        if (!error || error.status === 429) setWait(60)
      } else if (mode === 'signup') {
        const { data, error, exists } = await signUpWithEmail(mail, password)
        if (error) setMsg({ ok: false, text: authErrorText(error) })
        else if (exists) {
          setMsg({ ok: false, text: 'Zu dieser E-Mail gibt es schon ein Konto. Melde dich an – oder setze über „Passwort vergessen?“ ein neues Passwort.' })
        } else if (!data.session) {
          setPassword('')
          setMode('login')
          setMsg({
            ok: true,
            resend: true,
            text: 'Fast geschafft: Wir haben dir eine Bestätigungs-E-Mail geschickt (auch im Spam-Ordner nachsehen). Klick auf den Link – dann bist du angemeldet.',
          })
          setWait(60)
        }
      } else {
        const { error } = await signInWithEmail(mail, password)
        if (error) setMsg({ ok: false, text: authErrorText(error), resend: error.code === 'email_not_confirmed' })
      }
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    const { error } = await resendConfirmation(email.trim())
    setMsg(error ? { ok: false, text: authErrorText(error), resend: true } : { ok: true, text: 'Bestätigungs-E-Mail noch einmal verschickt.', resend: true })
    setWait(60)
  }

  const title = mode === 'login' ? (lastAccount ? 'Wieder anmelden' : 'Anmelden') : mode === 'signup' ? 'Konto anlegen' : 'Passwort vergessen'

  return (
    <div className="grid cols-2" style={{ alignItems: 'start' }}>
      <div className="card auth-card">
        <h2 style={{ marginBottom: 4 }}>{title}</h2>
        <p className="faint" style={{ marginBottom: 16 }}>
          {mode === 'reset'
            ? 'Wir schicken dir einen Link. Damit legst du ein neues Passwort fest.'
            : lastAccount && mode === 'login'
              ? 'Du bist auf diesem Gerät nicht mehr angemeldet. Deine Daten sind noch hier und werden nach dem Anmelden wieder gesichert.'
              : 'Mit Konto wird deine Bibliothek gesichert und ist auf mehreren Geräten verfügbar.'}
        </p>

        {link?.error && (
          <p role="alert" className="notice warn" style={{ marginBottom: 14 }}>{authLinkErrorText(link)}</p>
        )}

        {googleEnabled && mode !== 'reset' && (
          <>
            <button
              className="btn google-btn"
              onClick={async () => {
                const { error } = await signInWithGoogle()
                if (error) setMsg({ ok: false, text: authErrorText(error) })
              }}
            >
              <GoogleIcon />
              Mit Google fortfahren
            </button>

            <div className="or-line">oder mit E-Mail</div>
          </>
        )}

        <form className="stack" onSubmit={submit}>
          <label className="field">
            E-Mail
            <input
              className="input"
              type="email"
              name="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {mode !== 'reset' && (
            <>
              <label className="field">
                Passwort {mode === 'signup' && '(mindestens 6 Zeichen)'}
                <input
                  className="input"
                  type={show ? 'text' : 'password'}
                  name="password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <label className="row" style={{ gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Passwort anzeigen
              </label>
            </>
          )}
          <button className="btn primary" type="submit" disabled={busy || (mode === 'reset' && wait > 0)}>
            {busy
              ? 'Bitte warten …'
              : mode === 'login'
                ? 'Anmelden'
                : mode === 'signup'
                  ? 'Konto anlegen'
                  : wait > 0
                    ? `Neuer Link in ${wait} s möglich`
                    : 'Link schicken'}
          </button>
        </form>

        {msg && (
          <p role="status" style={{ marginTop: 12, fontSize: 13.5, color: msg.ok ? 'var(--green)' : 'var(--red)' }}>
            {msg.text}
          </p>
        )}
        {msg?.resend && (
          <button className="link-btn" style={{ marginTop: 6 }} disabled={wait > 0 || !email.trim()} onClick={() => void resend()}>
            {wait > 0 ? `Bestätigungs-E-Mail erneut senden (in ${wait} s)` : 'Bestätigungs-E-Mail erneut senden'}
          </button>
        )}

        <div className="row between" style={{ marginTop: 14 }}>
          <button className="btn ghost sm" onClick={() => go(mode === 'login' ? 'signup' : 'login')}>
            {mode === 'login' ? 'Noch kein Konto? Registrieren' : 'Schon ein Konto? Anmelden'}
          </button>
          {mode !== 'reset' && (
            <button className="btn ghost sm" onClick={() => go('reset')}>
              Passwort vergessen?
            </button>
          )}
        </div>
      </div>

      <div className="stack">
        <div className="card flat">
          <h3 style={{ marginBottom: 6 }}>Ohne Konto weiter nutzen</h3>
          <p className="muted">
            Die App funktioniert auch ohne Anmeldung – dann bleiben alle Daten nur in
            diesem Browser. Nach dem ersten Anmelden wird dein lokaler Stand in dein
            Konto übernommen.
          </p>
        </div>
        <div className="card flat">
          <h3 style={{ marginBottom: 6 }}>Was bringt ein Konto?</h3>
          <p className="muted">
            Deine Bibliothek wird gesichert und ist auf jedem Gerät da. Außerdem
            funktionieren dann KI-Empfehlungen, Universen, Nachrichten und das Teilen
            von Sammlungen und Profil per Link.
          </p>
        </div>
        <Backups userId={lastAccount?.userId} />
      </div>
    </div>
  )
}

function GoogleIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.800-6.800C35.800 2.500 30.300 0 24 0 14.600 0 6.500 5.400 2.600 13.200l7.900 6.100C12.400 13.600 17.700 9.500 24 9.500z" />
      <path fill="#4285F4" d="M46.500 24.500c0-1.600-.100-3.100-.400-4.500H24v9h12.700c-.600 3-2.300 5.500-4.800 7.200l7.600 5.900c4.400-4.100 7-10.100 7-17.600z" />
      <path fill="#FBBC05" d="M10.500 28.700A14.500 14.500 0 0 1 9.500 24c0-1.600.300-3.200.800-4.700l-7.900-6.100A24 24 0 0 0 0 24c0 3.900.900 7.500 2.600 10.800l7.900-6.100z" />
      <path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.600-5.900c-2.100 1.400-4.900 2.300-8.300 2.300-6.300 0-11.600-4.200-13.500-9.900l-7.900 6.100C6.500 42.600 14.600 48 24 48z" />
    </svg>
  )
}

// ─── APIs & KI ───────────────────────────────────────────────────────────

function ApiTab() {
  const apiConfig = useStore((s) => s.apiConfig)
  const setApiConfig = useStore((s) => s.setApiConfig)
  const [status, setStatus] = useState<ProxyStatus | null | 'loading'>('loading')
  const [aiTest, setAiTest] = useState<string | null>(null)
  const [models, setModels] = useState<{ models: string[]; selected: string | null } | null>(null)

  useEffect(() => {
    fetchProxyStatus().then(setStatus)
    listAiModels().then((r) => setModels(r.data ?? null))
  }, [])

  const st = status === 'loading' ? null : status
  const secretRows: { name: string; ok: boolean | undefined; secrets: string; get: string; url: string; use: string }[] = [
    { name: 'Groq (KI)', ok: st?.groq, secrets: 'GROQ_API_KEY', get: 'console.groq.com/keys', url: 'https://console.groq.com/keys', use: 'Empfehlungen, News-Zusammenfassungen' },
    { name: 'TMDB (Filme & Serien)', ok: st?.tmdb, secrets: 'TMDB_API_KEY', get: 'themoviedb.org → Einstellungen → API', url: 'https://www.themoviedb.org/settings/api', use: 'Filmsuche mit Postern' },
    { name: 'IGDB (Spiele)', ok: st?.igdb, secrets: 'TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET', get: 'dev.twitch.tv/console/apps', url: 'https://dev.twitch.tv/console/apps', use: 'Videospiel-Suche mit Covern' },
    { name: 'Google Books (optional)', ok: st?.googlebooks, secrets: 'GOOGLE_BOOKS_API_KEY', get: 'Google Cloud Console → Books API', url: 'https://console.cloud.google.com/apis/library/books.googleapis.com', use: 'Nur nötig, wenn das freie Kontingent leer ist – sonst übernimmt Open Library' },
    { name: 'Comic Vine', ok: st?.comicvine, secrets: 'COMICVINE_API_KEY', get: 'comicvine.gamespot.com/api', url: 'https://comicvine.gamespot.com/api/', use: 'Comic-Suche' },
    { name: 'Metron', ok: st?.metron, secrets: 'METRON_USER, METRON_PASS', get: 'metron.cloud', url: 'https://metron.cloud/', use: 'Comic-Serien und Hefte' },
    { name: 'AnimeSchedule', ok: st?.animeschedule, secrets: 'ANIMESCHEDULE_TOKEN', get: 'animeschedule.net (Konto → API)', url: 'https://animeschedule.net/', use: 'Anime-Veröffentlichungsplan' },
  ]

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="card">
        <h3 style={{ marginBottom: 6 }}>Schlüssel auf dem Server – nur für dich als Betreiber</h3>
        <p className="faint" style={{ marginBottom: 12 }}>
          Diese Dienste brauchen einen kostenlosen Schlüssel. Du hinterlegst ihn einmal
          als „Secret“ in deinem Supabase-Projekt – danach funktioniert der Dienst für
          alle, die die App nutzen, ohne dass sie etwas einrichten. Eintragen unter{' '}
          <a href={`${DASHBOARD}/functions/secrets`} target="_blank" rel="noreferrer">
            Supabase-Dashboard → Edge Functions → Secrets
          </a>{' '}
          (Name exakt wie in der Tabelle).
        </p>
        <table className="data">
          <thead>
            <tr>
              <th>Dienst</th>
              <th>Status</th>
              <th>Secret-Name(n)</th>
              <th>Schlüssel holen</th>
            </tr>
          </thead>
          <tbody>
            {secretRows.map((r) => (
              <tr key={r.name}>
                <td>
                  <strong>{r.name}</strong>
                  <div className="faint">{r.use}</div>
                </td>
                <td>
                  {status === 'loading' ? (
                    <span className="badge neutral">prüft …</span>
                  ) : st === null ? (
                    <span className="badge red">Server nicht erreichbar</span>
                  ) : r.ok ? (
                    <span className="badge green"><Icon name="check" size={11} /> eingerichtet</span>
                  ) : (
                    <span className="badge amber">fehlt noch</span>
                  )}
                </td>
                <td>
                  {r.secrets.split(', ').map((sec) => (
                    <div key={sec} style={{ marginBottom: 3 }}>
                      <code className="inline">{sec}</code>
                    </div>
                  ))}
                </td>
                <td><a href={r.url} target="_blank" rel="noreferrer">{r.get} ↗</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn sm" onClick={() => { setStatus('loading'); fetchProxyStatus().then(setStatus) }}>
            <Icon name="refresh" size={13} /> Status neu prüfen
          </button>
        </div>
      </div>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 style={{ marginBottom: 6 }}>KI-Modell (Groq)</h3>
          <label className="field">
            Modell
            <select className="select" value={apiConfig.aiModel} onChange={(e) => setApiConfig({ aiModel: e.target.value })}>
              <option value="auto">
                Automatisch{models?.selected ? ` (aktuell ${models.selected})` : ''} – empfohlen
              </option>
              {(models?.models ?? []).map((id) => (
                <option key={id} value={id}>{id}</option>
              ))}
            </select>
          </label>
          <div className="row" style={{ marginTop: 10 }}>
            <button
              className="btn sm"
              onClick={async () => {
                setAiTest('Teste …')
                const r = await pingAi()
                setAiTest(r.error ? `Nicht bereit: ${r.error}` : 'KI ist erreichbar – Schlüssel ist gesetzt.')
              }}
            >
              <Icon name="sparkle" size={13} /> KI testen
            </button>
            {aiTest && <span className="faint" style={{ flex: 1 }}>{aiTest}</span>}
          </div>
          <p className="faint" style={{ marginTop: 10 }}>
            Die Liste kommt direkt von Groq und ändert sich, wenn dort Modelle
            abgeschaltet werden. Mit „Automatisch“ wählt der Server immer ein
            verfügbares Modell. Die Auswahl gilt nur für dich; alle anderen nutzen
            die Automatik. Die KI bekommt nur Titel, Status, Bewertungen bzw.
            Meldungstexte – keine privaten Notizen.
          </p>
        </div>

        <div className="card flat">
          <h3 style={{ marginBottom: 6 }}>Für deine Freunde</h3>
          <p className="muted">
            Niemand außer dir muss hier etwas eintragen. Alle Schlüssel liegen auf dem
            Server; wer die App nutzt, meldet sich nur an. Die KI hat pro Konto ein
            Tageslimit, damit das kostenlose Kontingent für alle reicht.
          </p>
        </div>
      </div>

      <GoogleSetup />

      <div className="card flat">
        <h3 style={{ marginBottom: 6 }}>Ohne Schlüssel sofort nutzbar</h3>
        <p className="muted">
          TVmaze (Serien), AniList und MyAnimeList/Jikan (Anime, Manga, Light Novels,
          Charaktere), MangaUpdates, VNDB (Visual Novels), Google Books, Open Library
          und Wikidata.
        </p>
      </div>
    </div>
  )
}

function GoogleSetup() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  useEffect(() => {
    fetchAuthSettings().then((a) => setEnabled(a.google))
  }, [])
  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 6 }}>
        <h3>Google-Login</h3>
        {enabled === null ? (
          <span className="badge neutral">prüft …</span>
        ) : enabled ? (
          <span className="badge green"><Icon name="check" size={11} /> aktiv</span>
        ) : (
          <span className="badge amber">nicht eingerichtet</span>
        )}
      </div>
      <p className="faint">
        E-Mail & Passwort funktionieren immer. Der Knopf „Mit Google fortfahren“ erscheint
        auf der Anmeldeseite erst, wenn Google hier aktiviert ist:
      </p>
      <ol className="steps">
        <li>
          In der <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Google Cloud Console</a> eine
          „OAuth-Client-ID“ (Typ Webanwendung) anlegen.
        </li>
        <li>
          Als autorisierte Weiterleitungs-URI eintragen:{' '}
          <code>https://{PROJECT_REF}.supabase.co/auth/v1/callback</code>
        </li>
        <li>
          Client-ID und Secret im <a href={`${DASHBOARD}/auth/providers`} target="_blank" rel="noreferrer">Supabase-Dashboard → Authentication → Providers → Google</a> eintragen
          und aktivieren.
        </li>
      </ol>
    </div>
  )
}

// ─── Quellen & Attribution (Konzept S. 9) ────────────────────────────────

function SourcesTab() {
  const lastRadarRun = useStore((s) => s.lastRadarRun)
  const rows: [string, string, string][] = [
    ['TVmaze', 'Serien, Staffeln, Episoden, Sendetermine', 'CC BY-SA – Quellenangabe & ShareAlike'],
    ['TMDB', 'Filme, Serien (eigener API-Key)', 'Nichtkommerziell kostenlos; „Diese App verwendet die TMDB-API, wird aber von TMDB weder unterstützt noch zertifiziert.“'],
    ['AniList', 'Anime, Manga, Light Novels, Charaktere, Beliebtheits-Index', 'Private Nutzung; Bedingungen schränken öffentliche konkurrierende Tracker ein'],
    ['MyAnimeList (Jikan)', 'Anime, Manga, Charaktere, Personen, Episodenlisten', 'Inoffizielle API, Abruflimits beachten'],
    ['MangaUpdates', 'Manga-Suche (über Server-Proxy)', 'Quellenangabe, Abstände zwischen Anfragen'],
    ['VNDB', 'Visual Novels, Charaktere', 'Nichtkommerziell; Datenlizenz beachten'],
    ['Google Books', 'Bücher und Ausgaben', 'Sparsame Abfragen'],
    ['Open Library', 'Ergänzende Buchsuche', 'Nur gezielte, nutzerveranlasste Abfragen'],
    ['IGDB', 'Videospiele (Server-Secret)', 'Kostenlos mit Twitch-App; Attribution'],
    ['Comic Vine', 'Comics (Server-Secret)', 'Ausschließlich nichtkommerziell, Quellenlinks'],
    ['Metron', 'Comic-Serien (Server-Secret)', 'CC BY-SA 4.0'],
    ['AnimeSchedule', 'Anime-Veröffentlichungsplan (Server-Secret)', 'Quellenangabe; kein KI-Training mit API-Inhalten'],
    ['Wikidata', 'Ergänzende Suche, Verknüpfungen', 'CC0'],
    ['RSS-Feeds', 'GameStar, FILMSTARTS, Anime2You (anpassbar)', 'Nur Überschrift, Teaser und Link zum Originalartikel'],
  ]
  return (
    <div className="card" style={{ maxWidth: 860 }}>
      <h3 style={{ marginBottom: 6 }}>Datenquellen</h3>
      <p className="faint" style={{ marginBottom: 14 }}>
        Für jede Quelle sind Einsatz und Bedingungen festgehalten. Jede Quelle bleibt
        austauschbar – dein Fortschritt liegt in deiner eigenen Datenhaltung. An jedem
        Werk stehen Herkunft und letzter Prüfzeitpunkt.
      </p>
      <table className="data">
        <thead>
          <tr>
            <th>Quelle</th>
            <th>Einsatz</th>
            <th>Bedingungen</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, use, terms]) => (
            <tr key={name}>
              <td><strong>{name}</strong></td>
              <td>{use}</td>
              <td className="muted">{terms}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="faint" style={{ marginTop: 12 }}>
        Letzter Radar-Abruf: {lastRadarRun ? formatDateTime(lastRadarRun) : 'noch keiner'}.
      </p>
    </div>
  )
}
