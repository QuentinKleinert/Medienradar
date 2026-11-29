// Einstellfeld für die Abschnitte nach Status: je Status Aus / Zusammen /
// Je Kategorie und Oben / Unten – in der Bibliothek und unter „Mein Profil“.

import type { ReactNode } from 'react'
import { SECTION_DEFS, sectionPrefOf, type SectionPref, type SectionPrefs, type SectionStatus } from '../lib/statusSections'

export default function StatusSectionsEditor({
  prefs,
  legacyActiveTop,
  onChange,
  onlyThere,
  onOnlyThere,
  children,
}: {
  prefs: SectionPrefs | undefined
  legacyActiveTop?: 'aus' | 'zusammen' | 'getrennt'
  onChange: (next: SectionPrefs) => void
  onlyThere: boolean
  onOnlyThere: (v: boolean) => void
  children?: ReactNode // weitere Schalter (z. B. „Geplant zeigt auch …“)
}) {
  function set(st: SectionStatus, patch: Partial<SectionPref>) {
    // Alle Status ausschreiben, damit die alte „Aktive oben“-Einstellung nicht mehr greift
    const full: SectionPrefs = {}
    for (const d of SECTION_DEFS) full[d.status] = sectionPrefOf(prefs, d.status, legacyActiveTop)
    full[st] = { ...full[st]!, ...patch }
    onChange(full)
  }
  return (
    <div className="status-sections">
      {SECTION_DEFS.map((d) => {
        const p = sectionPrefOf(prefs, d.status, legacyActiveTop)
        return (
          <div key={d.status} className="status-section-row">
            <span className="status-section-label">
              <span className={`active-dot ${d.dot}`} aria-hidden /> {d.short}
            </span>
            <span className="row" style={{ gap: 4 }}>
              {(
                [
                  ['aus', 'Aus'],
                  ['zusammen', 'Zusammen'],
                  ['getrennt', 'Je Kategorie'],
                ] as const
              ).map(([k, label]) => (
                <button key={k} className={`chip sm${p.mode === k ? ' on' : ''}`} onClick={() => set(d.status, { mode: k })}>
                  {label}
                </button>
              ))}
            </span>
            <span className="row" style={{ gap: 4, opacity: p.mode === 'aus' ? 0.45 : 1 }}>
              {(
                [
                  ['oben', 'Oben'],
                  ['unten', 'Unten'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  className={`chip sm${p.pos === k ? ' on' : ''}`}
                  disabled={p.mode === 'aus'}
                  onClick={() => set(d.status, { pos: k })}
                >
                  {label}
                </button>
              ))}
            </span>
          </div>
        )
      })}
      <label className="row" style={{ gap: 10, cursor: 'pointer', marginTop: 4 }}>
        <span className="switch">
          <input type="checkbox" checked={onlyThere} onChange={(e) => onOnlyThere(e.target.checked)} />
          <span className="track" />
        </span>
        <span style={{ fontSize: 13 }}>Nicht zusätzlich in ihrer Kategorie zeigen</span>
      </label>
      {children}
    </div>
  )
}
