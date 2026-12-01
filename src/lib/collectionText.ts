// Eine Sammlung als Text – für den Profil-Text und „Alles für meine KI“.
// Beschreibung und Begründungen stehen immer vollständig drin.

import type { CollectionItem, CollectionKind, Tier } from './types'
import { COLLECTION_KIND_LABEL } from './types'

type TextItem = Pick<CollectionItem, 'label' | 'sublabel' | 'tierId' | 'position' | 'reason' | 'tiedWithPrev'>

export interface TextCollection {
  kind: CollectionKind
  title: string
  description?: string
  tiers: Tier[]
  items: TextItem[]
}

const joined = (t: string) => t.replace(/\s*\n+\s*/g, ' ').trim()

const itemText = (i: TextItem) => `${i.label}${i.sublabel ? ` (${i.sublabel})` : ''}`
const withReason = (i: TextItem) => `${itemText(i)}${i.reason?.trim() ? ` – ${joined(i.reason)}` : ''}`

// Platznummern unter Berücksichtigung gleicher Plätze
export function rankNumbers(sorted: { tiedWithPrev?: boolean }[]): number[] {
  let rank = 0
  return sorted.map((item, i) => {
    if (i === 0 || !item.tiedWithPrev) rank = i + 1
    return rank
  })
}

// `pool`: auch noch nicht eingeordnete Einträge einer Tierliste (nur für dich)
export function collectionLines(c: TextCollection, opts: { pool?: boolean } = {}): string[] {
  const lines = [`### ${COLLECTION_KIND_LABEL[c.kind]}: ${c.title}`]
  if (c.description?.trim()) lines.push(c.description.trim(), '')
  const sorted = [...c.items].sort((a, b) => a.position - b.position)
  if (c.kind === 'tierlist') {
    const group = (name: string, items: TextItem[]) => {
      if (!items.length) return
      // Mit Begründungen: jeder Eintrag in seiner eigenen Zeile
      if (items.some((i) => i.reason?.trim())) lines.push(`- ${name}:`, ...items.map((i) => `  - ${withReason(i)}`))
      else lines.push(`- ${name}: ${items.map(itemText).join(', ')}`)
    }
    for (const t of c.tiers) group(`Stufe ${t.name}`, sorted.filter((i) => i.tierId === t.id))
    if (opts.pool) group('Noch nicht eingeordnet', sorted.filter((i) => !c.tiers.some((t) => t.id === i.tierId)))
  } else if (c.kind === 'ranking') {
    const ranks = rankNumbers(sorted)
    sorted.forEach((i, idx) => lines.push(`${ranks[idx]}. ${withReason(i)}`))
  } else {
    for (const i of sorted) lines.push(`- ${withReason(i)}`)
  }
  return lines
}
