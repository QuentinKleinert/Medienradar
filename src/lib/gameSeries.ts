// Spielereihen als EIN Eintrag (z. B. „FIFA / EA Sports FC“): Die Reihe selbst
// hat Status und Bewertung – einzelne Teile kann man dazu eintragen, muss aber
// nicht. Mehrere IGDB-Reihen lassen sich zusammenlegen (FIFA → EA Sports FC).

import { IGDB_ATTRIBUTION, type IgdbSeriesHit } from './api/proxied'
import { resortParts } from './collections'
import { useStore } from './store'
import type { EntryStatus, Work } from './types'
import { nowISO, PARTS_GROUP, uid } from './utils'

// Bekannte Nachfolger (umbenannte Reihen) – werden im Dialog vorgeschlagen
export const SERIES_SUCCESSORS: Record<string, { kind: 'collection' | 'franchise'; id: number; name: string; note: string }[]> = {
  c91: [{ kind: 'collection', id: 10199, name: 'EA Sports FC', note: 'seit 2023 – FIFA wurde umbenannt' }],
  c10199: [{ kind: 'collection', id: 91, name: 'FIFA', note: 'bis 2022 – Vorgänger' }],
}

export function seriesKey(h: { kind: 'collection' | 'franchise'; id: number }): string {
  return `${h.kind === 'franchise' ? 'f' : 'c'}${h.id}`
}

// „series_c91_c10199“ → [{ kind: 'collection', id: 91 }, …]
export function gameSeriesOf(w: Work): { kind: 'collection' | 'franchise'; id: number; key: string }[] | null {
  if (!w.isCollection || w.type !== 'spiel') return null
  const m = (w.external.id ?? '').match(/^series_((?:[cf]\d+_?)+)$/)
  if (!m) return null
  return m[1]!
    .split('_')
    .filter(Boolean)
    .map((k) => ({ kind: k[0] === 'f' ? ('franchise' as const) : ('collection' as const), id: Number(k.slice(1)), key: k }))
}

// Schon in der Bibliothek? (eine Reihe, die mindestens eine dieser IGDB-Reihen enthält)
export function gameSeriesContainer(keys: string[]): string | undefined {
  const { works, entries } = useStore.getState()
  return Object.values(works).find(
    (w) => entries[w.id] && gameSeriesOf(w)?.some((s) => keys.includes(s.key)),
  )?.id
}

function yearSpan(games: Work[]): string {
  const ys = games.map((g) => g.year).filter((y): y is number => !!y)
  if (!ys.length) return ''
  const a = Math.min(...ys)
  const b = Math.max(...ys)
  return a === b ? String(a) : `${a}–${b}`
}

// Reihe übernehmen (oder bei vorhandener Reihe nur Teile nachtragen)
export function importGameSeries(opts: {
  containerId?: string
  name: string
  series: (IgdbSeriesHit & { games: Work[] })[]
  playedKeys: string[] // external.id der Teile, die du gespielt hast (optional)
  status: EntryStatus
}): { workId: string; parts: number } {
  const all = opts.series.flatMap((s) => s.games)
  let containerId = opts.containerId
  if (!containerId) {
    const thisYear = new Date().getFullYear()
    const released = all.filter((g) => g.year && g.year <= thisYear && g.image)
    const cover = released[released.length - 1] ?? all.find((g) => g.image)
    const genreCount = new Map<string, number>()
    for (const g of all) for (const x of g.genres) genreCount.set(x, (genreCount.get(x) ?? 0) + 1)
    const container: Work = {
      id: uid('w_'),
      type: 'spiel',
      isCollection: true,
      title: opts.name.trim().slice(0, 120) || opts.series.map((s) => s.name).join(' / '),
      titleChosen: true,
      year: all.map((g) => g.year).filter((y): y is number => !!y).sort((a, b) => a - b)[0],
      genres: [...genreCount.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g).slice(0, 4),
      description: `Spielereihe: ${opts.series.map((s) => `${s.name} (${yearSpan(s.games)})`).join(' · ')} – ${all.length} Hauptspiele.`,
      image: cover?.image,
      people: cover?.people,
      external: {
        source: 'igdb',
        id: `series_${opts.series.map(seriesKey).join('_')}`,
        attribution: IGDB_ATTRIBUTION,
        lastChecked: nowISO(),
      },
      seriesSources: opts.series.map((s) => ({ key: seriesKey(s), name: s.name })),
      totalUnits: all.length,
      unitLabel: 'Spiele',
    }
    containerId = useStore.getState().upsertWork(container)
    useStore.getState().addToLibrary(useStore.getState().works[containerId]!, opts.status)
  }

  let parts = 0
  for (const g of all) {
    if (!opts.playedKeys.includes(g.external.id ?? '')) continue
    const id = useStore.getState().upsertWork(g)
    const s = useStore.getState()
    if (s.entries[id]?.parentWorkId === containerId) continue
    if (!s.entries[id]) s.addToLibrary(s.works[id]!, 'abgeschlossen')
    useStore.getState().setEntryParent(id, containerId, PARTS_GROUP)
    parts++
  }
  if (parts) resortParts(containerId)
  return { workId: containerId, parts }
}
