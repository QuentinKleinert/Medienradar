// Status eines angehängten Extras (Film, OVA, Special, eingehängte Serie) –
// gespeichert beim Eintrag der Hauptserie, damit das Extra keine eigene
// Kachel braucht: „Gesehen“ = alle Teile abgehakt, „Geplant“ = vorgemerkt
// zum Schauen (plannedExtras), sonst „offen“.

import { useStore } from './store'
import type { LibraryEntry, Work } from './types'

export type ExtraStatus = 'offen' | 'geplant' | 'gesehen'

export const EXTRA_STATUS_LABEL: Record<ExtraStatus, string> = {
  offen: 'Offen',
  geplant: 'Geplant',
  gesehen: 'Gesehen',
}

// Zeilen des Extras in der Serie (aufgeteilte OVAs haben mehrere)
export function extraEpisodeIds(series: Work, childIds: string[]): string[] {
  return (series.episodes ?? []).filter((e) => e.extraWorkId && childIds.includes(e.extraWorkId)).map((e) => e.id)
}

export function extraStatus(series: Work, entry: LibraryEntry | undefined, childIds: string[]): ExtraStatus {
  if (!entry) return 'offen'
  const ids = extraEpisodeIds(series, childIds)
  const seen = new Set(entry.episodesSeen)
  if (ids.length && ids.every((id) => seen.has(id))) return 'gesehen'
  if (childIds.some((id) => entry.plannedExtras?.includes(id))) return 'geplant'
  return 'offen'
}

export function setExtraStatus(seriesId: string, childIds: string[], status: ExtraStatus) {
  const s = useStore.getState()
  const series = s.works[seriesId]
  const entry = s.entries[seriesId]
  if (!series || !entry) return
  const ids = new Set(extraEpisodeIds(series, childIds))
  const seen = entry.episodesSeen.filter((id) => !ids.has(id))
  const planned = (entry.plannedExtras ?? []).filter((id) => !childIds.includes(id))
  if (status === 'gesehen') seen.push(...ids)
  if (status === 'geplant') planned.push(...childIds)
  s.updateEntry(
    seriesId,
    { episodesSeen: seen, plannedExtras: planned.length ? planned : undefined },
    status === 'gesehen' ? 'Extra abgehakt' : status === 'geplant' ? 'Extra geplant' : 'Extra-Status zurückgesetzt',
  )
  // Gesehen = offenbar verfügbar → Vormerkung „noch nicht verfügbar“ aufheben
  if (status === 'gesehen') childIds.forEach((id) => s.moveExtra(seriesId, id, { pending: false }))
}
