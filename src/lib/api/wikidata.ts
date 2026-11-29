// Wikidata-Adapter: strukturierte Daten unter CC0 – hier als ergänzende
// Suche für Werke, die andere Quellen nicht abdecken, und für
// Verknüpfungen zwischen Datenquellen.

import type { MediaType, Work } from '../types'
import { nowISO, uid } from '../utils'

export const WIKIDATA_ATTRIBUTION = 'Strukturierte Daten von Wikidata (CC0)'

interface WDEntity {
  id: string
  label?: string
  description?: string
  concepturi?: string
}

function guessType(desc = ''): MediaType {
  const d = desc.toLowerCase()
  if (/fernsehserie|tv series|serie/.test(d)) return 'serie'
  if (/anime/.test(d)) return 'anime'
  if (/videospiel|video game|computerspiel/.test(d)) return 'spiel'
  if (/visual novel/.test(d)) return 'visualnovel'
  if (/manga/.test(d)) return 'manga'
  if (/light novel/.test(d)) return 'lightnovel'
  if (/comic/.test(d)) return 'comic'
  if (/roman|novel|buch|book|buchreihe/.test(d)) return 'buch'
  return 'film'
}

export async function searchWikidata(q: string): Promise<Work[]> {
  const res = await fetch(
    `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(q)}&language=de&uselang=de&format=json&origin=*&limit=8&type=item`,
  )
  if (!res.ok) throw new Error(`Wikidata-Fehler (${res.status})`)
  const data: { search?: WDEntity[] } = await res.json()
  return (data.search ?? [])
    .filter((e) => e.label)
    .map((e) => ({
      id: uid('w_'),
      type: guessType(e.description),
      title: e.label!,
      genres: [],
      description: e.description,
      external: {
        source: 'wikidata' as const,
        id: e.id,
        url: `https://www.wikidata.org/wiki/${e.id}`,
        attribution: WIKIDATA_ATTRIBUTION,
        lastChecked: nowISO(),
      },
    } satisfies Work))
}
