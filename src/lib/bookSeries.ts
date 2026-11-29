// Buchreihen als EIN Eintrag (z. B. „Harry Potter“ mit Band 1–7): jedes Buch
// bleibt ein eigenes Werk mit eigenem Status und eigener Bewertung. Nummerierte
// Bände stehen unter „Teile der Reihe“, alles andere (z. B. „Cursed Child“)
// unter „Zusatzbände“ – optional.

import { bookPartToWork, resolveBook, type BookPart, type BookSeriesHit } from './api/bookseries'
import { collectionParts, collectionStatus } from './collections'
import { useStore } from './store'
import type { EntryStatus, Work } from './types'
import { nowISO, PARTS_GROUP, todayISO, uid } from './utils'

export const EXTRA_BOOKS_GROUP = 'Zusatzbände'

// Hauptband: ganze Bandnummer ab 1 (0.5 = Vorgeschichte gilt als Zusatzband)
export function isMainVolume(p: BookPart): boolean {
  return p.order != null && Number.isInteger(p.order) && p.order >= 1
}

export function seriesLabel(hit: Pick<BookSeriesHit, 'labelDe' | 'labelEn'>, lang: 'de' | 'en'): string {
  return (lang === 'en' ? hit.labelEn ?? hit.labelDe : hit.labelDe ?? hit.labelEn) ?? 'Buchreihe'
}

// Schon in der Bibliothek? (Reihe mit dieser Wikidata-ID)
export function bookSeriesContainer(qid: string): string | undefined {
  const { works, entries } = useStore.getState()
  return Object.values(works).find((w) => w.isCollection && w.external.id === `bookseries_${qid}` && entries[w.id])?.id
}

export function bookSeriesQid(w: Work): string | undefined {
  return w.isCollection ? w.external.id?.match(/^bookseries_(Q\d+)$/)?.[1] : undefined
}

export async function importBookSeries(opts: {
  hit: BookSeriesHit
  selected: BookPart[]
  name: string
  status: EntryStatus
  containerId?: string
}): Promise<{ workId: string; added: number }> {
  const { hit, selected, status } = opts
  const lang = useStore.getState().profile.titleLang ?? 'de'
  const infos = await Promise.all(selected.map((p) => resolveBook(p)))

  let containerId = opts.containerId
  if (!containerId) {
    const first = infos.find((i) => i.image)
    const name = opts.name.trim().slice(0, 120) || seriesLabel(hit, lang)
    const auto = name === hit.labelDe || name === hit.labelEn
    const container: Work = {
      id: uid('w_'),
      type: 'buch',
      isCollection: true,
      title: name,
      titleDe: hit.labelDe,
      titleEn: hit.labelEn,
      titleChosen: auto ? undefined : true,
      year: selected.map((p) => p.year).filter((y): y is number => !!y).sort((a, b) => a - b)[0],
      genres: [],
      description: hit.description,
      image: first?.image,
      people: selected.find((p) => p.author) ? [{ name: selected.find((p) => p.author)!.author!, role: 'Autor:in' }] : undefined,
      external: { source: 'wikidata', id: `bookseries_${hit.qid}`, url: `https://www.wikidata.org/wiki/${hit.qid}`, lastChecked: nowISO() },
      totalUnits: selected.filter(isMainVolume).length || selected.length,
      unitLabel: 'Bücher',
    }
    containerId = useStore.getState().upsertWork(container)
    useStore.getState().addToLibrary(useStore.getState().works[containerId]!, 'geplant')
  }

  const thisYear = Number(todayISO().slice(0, 4))
  let added = 0
  selected.forEach((part, i) => {
    const work = bookPartToWork(part, infos[i]!, lang)
    const id = useStore.getState().upsertWork(work)
    const s = useStore.getState()
    if (s.entries[id]?.parentWorkId === containerId) return
    // Noch nicht erschienene Bände bleiben „geplant“
    const released = !part.year || part.year <= thisYear
    if (!s.entries[id]) s.addToLibrary(s.works[id]!, status === 'abgeschlossen' && !released ? 'geplant' : status)
    useStore.getState().setEntryParent(id, containerId, isMainVolume(part) ? PARTS_GROUP : EXTRA_BOOKS_GROUP)
    useStore.getState().updateEntry(id, { subOrder: part.order != null ? part.order : 100 + i })
    added++
  })

  const parts = collectionParts(containerId)
  useStore.getState().updateWork(containerId, { totalUnits: parts.length || undefined })
  useStore.getState().updateEntry(containerId, { status: collectionStatus(parts) })
  return { workId: containerId, added }
}
