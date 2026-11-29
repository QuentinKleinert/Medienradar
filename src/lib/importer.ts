// Listenimport (Konzept F10, S. 8): eingefügter Text, CSV oder JSON.
// Vorschau mit Katalogtreffern; unsichere Zuordnungen werden nicht
// stillschweigend übernommen, sondern als „offen“ markiert.

import type { EntryStatus, ImportRow, Work } from './types'
import { normTitle } from './utils'

const STATUS_MAP: Record<string, EntryStatus> = {
  aktiv: 'aktiv',
  watching: 'aktiv',
  playing: 'aktiv',
  reading: 'aktiv',
  pausiert: 'pausiert',
  paused: 'pausiert',
  'on hold': 'pausiert',
  onhold: 'pausiert',
  geplant: 'geplant',
  planned: 'geplant',
  'plan to watch': 'geplant',
  ptw: 'geplant',
  abgeschlossen: 'abgeschlossen',
  completed: 'abgeschlossen',
  fertig: 'abgeschlossen',
  abgebrochen: 'abgebrochen',
  dropped: 'abgebrochen',
}

export function parseImportText(text: string): ImportRow[] {
  const trimmed = text.trim()
  if (!trimmed) return []

  // JSON-Array?
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed)
      if (Array.isArray(arr)) {
        return arr
          .filter((x) => x && (x.title || x.titel || x.name))
          .map((x) => ({
            raw: JSON.stringify(x),
            title: String(x.title ?? x.titel ?? x.name),
            status: x.status ? String(x.status) : undefined,
            progress: x.progress ?? x.fortschritt ? String(x.progress ?? x.fortschritt) : undefined,
            decision: 'offen' as const,
          }))
      }
    } catch {
      // weiter unten als Text behandeln
    }
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim())
  // CSV mit Kopfzeile?
  const sep = lines[0]?.includes(';') ? ';' : ','
  const head = lines[0]?.toLowerCase() ?? ''
  const hasHeader = /titel|title|name/.test(head)

  if (hasHeader && lines.length > 1) {
    const cols = lines[0]!.split(sep).map((c) => c.trim().toLowerCase())
    const ti = cols.findIndex((c) => /titel|title|name/.test(c))
    const si = cols.findIndex((c) => /status/.test(c))
    const pi = cols.findIndex((c) => /fortschritt|progress|folge|episode|seite|page/.test(c))
    return lines.slice(1).map((line) => {
      const parts = line.split(sep).map((p) => p.trim())
      return {
        raw: line,
        title: parts[ti] ?? line,
        status: si >= 0 ? parts[si] : undefined,
        progress: pi >= 0 ? parts[pi] : undefined,
        decision: 'offen' as const,
      }
    })
  }

  // Einfache Liste: "Titel" oder "Titel – Status"
  return lines.map((line) => {
    const m = line.split(/\s[–-]\s/)
    return {
      raw: line,
      title: (m[0] ?? line).trim(),
      status: m[1]?.trim(),
      decision: 'offen' as const,
    }
  })
}

export function mapStatus(s?: string): EntryStatus {
  if (!s) return 'geplant'
  return STATUS_MAP[s.toLowerCase().trim()] ?? 'geplant'
}

export function matchRows(rows: ImportRow[], works: Record<string, Work>): ImportRow[] {
  const byNorm = new Map<string, Work>()
  for (const w of Object.values(works)) byNorm.set(normTitle(w.title), w)

  return rows.map((row) => {
    const norm = normTitle(row.title)
    const exact = byNorm.get(norm)
    if (exact) {
      return {
        ...row,
        match: { workId: exact.id, title: exact.title, confidence: 'sicher' },
        decision: 'uebernehmen',
      }
    }
    // Teiltreffer = unsichere Zuordnung → bleibt "offen"
    const partial = Object.values(works).find((w) => {
      const wn = normTitle(w.title)
      return wn.includes(norm) || norm.includes(wn)
    })
    if (partial && norm.length >= 4) {
      return {
        ...row,
        match: { workId: partial.id, title: partial.title, confidence: 'unsicher' },
        decision: 'offen',
      }
    }
    return { ...row, decision: 'offen' }
  })
}
