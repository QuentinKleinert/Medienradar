// Eigene Abschnitte je Status (Aktiv, Warten, Pausiert, Geplant, Gelegentlich, Abgebrochen):
// gemeinsam für die Bibliothek und das geteilte Profil.

export type SectionStatus = 'aktiv' | 'warten' | 'pausiert' | 'geplant' | 'gelegentlich' | 'abgebrochen'
export type SectionMode = 'aus' | 'zusammen' | 'getrennt'
export type SectionPref = { mode: SectionMode; pos: 'oben' | 'unten' }
export type SectionPrefs = Partial<Record<SectionStatus, SectionPref>>

// Reihenfolge bei gleicher Position wie hier
export const SECTION_DEFS: { status: SectionStatus; title: string; short: string; dot: string }[] = [
  { status: 'aktiv', title: 'Gerade aktiv', short: 'Aktiv', dot: '' },
  { status: 'warten', title: 'Warten auf Neues', short: 'Warten', dot: 'wait' },
  { status: 'pausiert', title: 'Pausiert', short: 'Pausiert', dot: 'amber' },
  { status: 'geplant', title: 'Geplant', short: 'Geplant', dot: 'neutral' },
  { status: 'gelegentlich', title: 'Gelegentlich', short: 'Gelegentlich', dot: 'violet' },
  { status: 'abgebrochen', title: 'Abgebrochen', short: 'Abgebrochen', dot: 'red' },
]

// Einstellung eines Status – mit Standard (aus; Geplant/Gelegentlich/Abgebrochen unten) und
// der alten Einstellung „Aktive oben“ der Bibliothek
export function sectionPrefOf(
  prefs: SectionPrefs | undefined,
  st: SectionStatus,
  legacyActiveTop?: 'aus' | 'zusammen' | 'getrennt',
): SectionPref {
  return (
    prefs?.[st] ??
    (st === 'aktiv' && legacyActiveTop && legacyActiveTop !== 'aus'
      ? { mode: legacyActiveTop, pos: 'oben' }
      : { mode: 'aus', pos: st === 'geplant' || st === 'gelegentlich' || st === 'abgebrochen' ? 'unten' : 'oben' })
  )
}

// Kurzfassung für Knöpfe: „Aktiv oben, Warten unten“
export function sectionsSummary(prefs: SectionPrefs | undefined, legacyActiveTop?: 'aus' | 'zusammen' | 'getrennt'): string {
  return SECTION_DEFS.filter((d) => sectionPrefOf(prefs, d.status, legacyActiveTop).mode !== 'aus')
    .map((d) => `${d.short} ${sectionPrefOf(prefs, d.status, legacyActiveTop).pos}`)
    .join(', ')
}
