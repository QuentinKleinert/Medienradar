// Fortschritt direkt auf der Startseite („Gerade aktiv“): eine verständliche
// Zeile („S1 · 6 von 12 Folgen“, „2 von 3 Meilensteinen · Als Nächstes: …“)
// und – wo es geht – ein Knopf für den häufigsten Schritt („+1 Folge“).

import { useStore, useToasts } from './store'
import type { LibraryEntry, Work } from './types'
import {
  episodeLabel,
  isReleased,
  nextEpisode,
  PARTS_GROUP,
  progressEpisodes,
  relativeDays,
  routesSummary,
  todayISO,
  unitSingular,
} from './utils'

export interface QuickAction {
  label: string
  title: string
  run: () => void
}

export interface QuickInfo {
  text: string
  action?: QuickAction
}

const toast = (text: string) => useToasts.getState().push(text, true)

// Alles geschafft, Status noch „Aktiv“ → abschließen anbieten
function finish(work: Work, entry: LibraryEntry): QuickAction | undefined {
  if (entry.status !== 'aktiv') return undefined
  return {
    label: '✓ Abschließen',
    title: 'Status auf „Abgeschlossen“ setzen',
    run: () => {
      useStore.getState().updateEntry(work.id, { status: 'abgeschlossen', endDate: entry.endDate ?? todayISO() }, 'Abgeschlossen')
      toast(`„${work.title}“ abgeschlossen`)
    },
  }
}

export function quickProgress(
  work: Work,
  entry: LibraryEntry,
  entries: Record<string, LibraryEntry>,
  works: Record<string, Work>,
): QuickInfo | undefined {
  const store = useStore.getState

  // Routen (Visual Novels, Spiele mit mehreren Handlungszweigen)
  if (entry.routes?.length) {
    const next = entry.routes.find((r) => !r.done)
    return {
      text: routesSummary(entry.routes)!,
      action: next
        ? {
            label: '✓ Route geschafft',
            title: `„${next.name}“ als geschafft abhaken`,
            run: () => {
              store().updateEntry(
                work.id,
                { routes: entry.routes!.map((r) => (r.id === next.id ? { ...r, done: true, date: todayISO() } : r)) },
                'Route abgehakt',
              )
              toast(`Route „${next.name}“ in „${work.title}“ abgehakt`)
            },
          }
        : finish(work, entry),
    }
  }

  // Serien & Anime: Folgen der aktuellen Staffel
  if (work.episodes?.length && !work.isCollection) {
    const scoped = progressEpisodes(work, entry)
    if (!scoped.length) return undefined
    const next = nextEpisode(work, entry)
    if (!next) {
      return entry.status === 'aktiv' ? { text: 'Alle Folgen gesehen', action: finish(work, entry) } : undefined
    }
    const seen = new Set(entry.episodesSeen)
    const inSeason = scoped.filter((e) => e.season === next.season && !e.extraKind && e.number != null)
    const text =
      next.extraKind || next.number == null || !inSeason.length
        ? `Weiter: ${episodeLabel(next)}`
        : `S${next.season} · ${inSeason.filter((e) => seen.has(e.id)).length} von ${inSeason.length} Folgen`
    if (!isReleased(next, work)) {
      return { text: `${text} · ${episodeLabel(next)} erscheint ${next.airdate ? relativeDays(next.airdate) : 'bald'}` }
    }
    return {
      text,
      action: {
        label: '+1 Folge',
        title: `${episodeLabel(next)}${next.name ? ` „${next.name}“` : ''} als gesehen abhaken`,
        run: () => {
          store().toggleEpisode(work.id, next.id, true)
          toast(`${episodeLabel(next)} von „${work.title}“ abgehakt`)
        },
      },
    }
  }

  // Film- und Buchreihen: Teile der Reihe
  if (work.isCollection) {
    const parts = Object.values(entries)
      .filter((e) => e.parentWorkId === work.id && e.subGroup === PARTS_GROUP && works[e.workId])
      .sort((a, b) => (a.subOrder ?? 0) - (b.subOrder ?? 0))
    if (!parts.length) return undefined
    const done = parts.filter((e) => e.status === 'abgeschlossen').length
    const next = parts.find((e) => e.status !== 'abgeschlossen' && e.status !== 'abgebrochen')
    return {
      text: `${done} von ${parts.length} ${work.unitLabel ?? 'Teilen'}${next ? ` · Als Nächstes: ${works[next.workId]!.title}` : ''}`,
    }
  }

  // Spiele: Meilensteine
  if (entry.milestones.length) {
    const done = entry.milestones.filter((m) => m.done).length
    const next = entry.milestones.find((m) => !m.done)
    return {
      text: `${done} von ${entry.milestones.length} Meilensteinen${next ? ` · Als Nächstes: ${next.text}` : ''}`,
      action: next
        ? {
            label: '✓ Erreicht',
            title: `Meilenstein „${next.text}“ abhaken`,
            run: () => {
              store().updateEntry(
                work.id,
                { milestones: entry.milestones.map((m) => (m.id === next.id ? { ...m, done: true, date: todayISO() } : m)) },
                'Meilenstein abgehakt',
              )
              toast(`Meilenstein „${next.text}“ abgehakt`)
            },
          }
        : finish(work, entry),
    }
  }

  // Bücher, Manga, Visual Novels: Seite / Kapitel / Band
  if (work.unitLabel && (work.totalUnits || entry.unitProgress != null)) {
    const one = unitSingular(work.unitLabel)
    const cur = entry.unitProgress ?? 0
    const step = work.unitLabel === 'Seiten' ? 10 : 1
    const total = work.totalUnits
    const atEnd = !!total && cur >= total
    return {
      text: `${one} ${cur}${total ? ` von ${total}` : ''}`,
      action: atEnd
        ? finish(work, entry)
        : {
            label: `+${step} ${step === 1 ? one : work.unitLabel}`,
            title: `Fortschritt um ${step} erhöhen`,
            run: () => {
              const n = total ? Math.min(total, cur + step) : cur + step
              store().updateEntry(work.id, { unitProgress: n }, 'Fortschritt erhöht')
              toast(`„${work.title}“: ${one} ${n}${total ? ` von ${total}` : ''}`)
            },
          },
    }
  }
  return undefined
}
