// Doppel-Editionen als EIN Spiel: „Pokémon Schwarz / Weiß“, „Inazuma Eleven 2:
// Firestorm / Blizzard“. Ein Eintrag, ein Status, eine Bewertung – die
// Editionen stehen am Werk (`editions`) und lassen sich wieder trennen.

import { useStore } from './store'
import type { Work } from './types'
import { mergeAltTitles, uid } from './utils'

// Gemeinsamer Name: gleicher Anfang und gleiches Ende bleiben, die
// Unterschiede werden mit „ / “ verbunden.
//   „Pokémon Schwarz“ + „Pokémon Weiß“ → „Pokémon Schwarz / Weiß“
//   „Pokémon Black Version“ + „Pokémon White Version“ → „Pokémon Black / White Version“
export function combineEditionTitles(titles: string[]): string {
  const list = titles.map((t) => t.trim()).filter(Boolean)
  if (list.length < 2) return list[0] ?? ''
  const words = list.map((t) => t.split(/\s+/))
  const minLen = Math.min(...words.map((w) => w.length))
  let pre = 0
  while (pre < minLen - 1 && words.every((w) => w[pre] === words[0]![pre])) pre++
  let suf = 0
  while (suf < minLen - pre - 1 && words.every((w) => w[w.length - 1 - suf] === words[0]![words[0]!.length - 1 - suf])) suf++
  const middles = words.map((w) => w.slice(pre, w.length - suf).join(' '))
  if (!pre && !suf) return list.join(' / ')
  return [words[0]!.slice(0, pre).join(' '), middles.join(' / '), words[0]!.slice(words[0]!.length - suf).join(' ')]
    .filter(Boolean)
    .join(' ')
}

function sameRef(a: Work['external'], b: Work['external']): boolean {
  return a.source === b.source && !!a.id && a.id === b.id
}

// Weitere Edition an das Spiel `mainId` hängen. Steht sie schon als eigener
// Eintrag in der Bibliothek, wandert der in den Papierkorb (Bewertung/Status
// werden übernommen, falls beim Hauptspiel noch nichts gesetzt ist).
export function mergeEdition(mainId: string, other: Work, name: string): { removed: boolean } {
  const st = useStore.getState()
  const main = st.works[mainId]
  if (!main) return { removed: false }
  const local = Object.values(st.works).find((w) => w.id !== mainId && sameRef(w.external, other.external))
  const otherEntry = local ? st.entries[local.id] : undefined
  const mainEntry = st.entries[mainId]

  // Zuerst entfernen: „Rückgängig“ stellt dann alles wieder her
  if (local && otherEntry) st.removeEntry(local.id)
  if (mainEntry && otherEntry) {
    const patch: Record<string, unknown> = {}
    if (mainEntry.rating == null && otherEntry.rating != null) patch.rating = otherEntry.rating
    if (mainEntry.status !== 'abgeschlossen' && otherEntry.status === 'abgeschlossen') patch.status = 'abgeschlossen'
    if (Object.keys(patch).length) useStore.getState().updateEntry(mainId, patch)
  }

  const editions = main.editions?.length
    ? [...main.editions]
    : [{ title: main.title, external: main.external, image: main.image, year: main.year }]
  if (!editions.some((e) => sameRef(e.external, other.external))) {
    editions.push({ title: other.title, external: other.external, image: other.image, year: other.year })
  }
  const title = name.trim().slice(0, 120) || combineEditionTitles(editions.map((e) => e.title))
  useStore.getState().updateWork(mainId, {
    title,
    titleChosen: true,
    editions,
    altTitles: mergeAltTitles(
      [main.title, ...(main.altTitles ?? []), ...editions.map((e) => e.title), ...(other.altTitles ?? [])],
      title,
    ),
  })
  return { removed: !!otherEntry }
}

// Edition wieder als eigenes Spiel führen (mit gleichem Status wie das Hauptspiel)
export function splitEdition(mainId: string, index: number): string | undefined {
  const st = useStore.getState()
  const main = st.works[mainId]
  const ed = main?.editions?.[index]
  if (!main || !ed || index === 0) return undefined
  const rest = main.editions!.filter((_, i) => i !== index)
  const own: Work = {
    id: uid('w_'),
    type: main.type,
    title: ed.title,
    year: ed.year,
    image: ed.image,
    genres: main.genres,
    people: main.people,
    external: ed.external,
  }
  const id = useStore.getState().upsertWork(own)
  const s = useStore.getState()
  if (!s.entries[id]) s.addToLibrary(s.works[id]!, s.entries[mainId]?.status ?? 'geplant')
  const single = rest.length < 2
  useStore.getState().updateWork(mainId, {
    editions: single ? undefined : rest,
    title: single ? rest[0]!.title : combineEditionTitles(rest.map((e) => e.title)),
    titleChosen: single ? false : true,
  })
  return id
}
