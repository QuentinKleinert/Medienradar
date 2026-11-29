// Universen aus einem KI-Vorschlag aufbauen. Die KI liefert nur Titel und
// Reihenfolgen; Cover, Jahr und Beschreibung kommen anschließend aus den
// Katalogquellen (lookup.ts). Nicht gefundene Titel bleiben als „ungeprüft“
// sichtbar – nichts wird stillschweigend als bestätigt ausgegeben.

import { aiUniverse, type AiUniverse } from './ai'
import { lookupWork, mapAiType } from './lookup'
import { useStore } from './store'
import type { Universe, UniversePath, Work } from './types'
import { normTitle, uid } from './utils'

export const AI_UNVERIFIED = 'KI-Vorschlag – noch nicht in den Quellen gefunden'

export const POPULAR_UNIVERSES = [
  'Marvel Cinematic Universe',
  'Star Wars',
  'Fate (Nasuverse)',
  'Metal Gear',
  'Mittelerde (Der Herr der Ringe)',
  'The Witcher',
  'Dragon Ball',
  'Monogatari',
  'The Legend of Zelda',
  'Wizarding World (Harry Potter)',
  'Resident Evil',
  'Kingdom Hearts',
  'Persona',
  'Yakuza / Like a Dragon',
  'DC Extended Universe',
  'Dune',
]

export function isUnverified(work: Work): boolean {
  return work.external.source === 'manuell' && work.external.attribution === AI_UNVERIFIED
}

export function universeFromAi(
  ai: AiUniverse,
  catalog: Record<string, Work>,
): { universe: Universe; newWorks: Work[] } {
  const universeId = uid('uni_')
  const existing = Object.values(catalog)
  const byTitle = new Map<string, string>() // normalisierter Titel → Werk-ID
  const workIds: string[] = []
  const newWorks: Work[] = []

  for (const w of ai.werke) {
    const title = w.titel.trim()
    const key = normTitle(title)
    if (!key || byTitle.has(key)) continue
    const type = mapAiType(w.typ)
    // Bereits im Katalog (z. B. in der Bibliothek)? Dann dieses Werk verwenden.
    const known = existing.find((x) => x.type === type && normTitle(x.title) === key)
    if (known) {
      byTitle.set(key, known.id)
      workIds.push(known.id)
      continue
    }
    const year = typeof w.jahr === 'number' && w.jahr > 1800 && w.jahr < 2100 ? w.jahr : undefined
    const work: Work = {
      id: uid('w_'),
      type,
      title,
      year,
      genres: [],
      description: w.hinweis?.trim() || undefined,
      universeId,
      external: { source: 'manuell', attribution: AI_UNVERIFIED },
    }
    newWorks.push(work)
    byTitle.set(key, work.id)
    workIds.push(work.id)
  }

  // Schritt-Titel den Werken zuordnen: exakt – oder als Kurzform, wenn sie
  // zu genau einem Werk passt („Peace Walker“). Ein längerer Schritt-Titel
  // („Metal Gear Solid 2“) wird nie einem kürzeren Werk („Metal Gear“)
  // zugeschlagen: lieber einen Schritt auslassen als falsch zuordnen.
  const resolve = (title: string): string | undefined => {
    const key = normTitle(title)
    const exact = byTitle.get(key)
    if (exact) return exact
    if (key.length < 4) return undefined
    const candidates = [...byTitle].filter(([k]) => k.includes(key))
    return candidates.length === 1 ? candidates[0]![1] : undefined
  }

  const paths: UniversePath[] = ai.pfade
    .map((p) => {
      const seen = new Set<string>()
      const steps = p.schritte
        .map((s) => ({ workId: resolve(s.titel ?? ''), optional: !!s.optional, note: s.hinweis?.trim() || undefined }))
        .filter((s): s is { workId: string; optional: boolean; note: string | undefined } => {
          if (!s.workId || seen.has(s.workId)) return false
          seen.add(s.workId)
          return true
        })
      return {
        id: uid('p_'),
        name: p.name?.trim() || 'Reihenfolge',
        reason: p.begruendung?.trim() || '',
        source: 'KI-Vorschlag (nicht redaktionell geprüft)',
        steps,
      }
    })
    .filter((p) => p.steps.length > 0)

  const universe: Universe = {
    id: universeId,
    name: ai.name.trim(),
    description: ai.beschreibung?.trim() || '',
    continuityNote: ai.hinweis?.trim() || undefined,
    workIds,
    relations: [],
    paths,
    aiGenerated: true,
  }
  return { universe, newWorks }
}

// ─── Prüfen und Zusammenstellen (für Universen-Seite und Werkseite) ──────

// Von der KI genannte Titel in den Katalogquellen nachschlagen und Cover,
// Jahr usw. übernehmen. Rückgabe: wie viele gefunden wurden.
export async function verifyUniverse(
  u: Universe,
  onProgress?: (done: number, total: number) => void,
): Promise<{ found: number; total: number }> {
  const ids = u.workIds.filter((id) => {
    const w = useStore.getState().works[id]
    return w && isUnverified(w)
  })
  let found = 0
  for (let i = 0; i < ids.length; i++) {
    const w = useStore.getState().works[ids[i]!]
    if (w) {
      const hit = await lookupWork(w.title, w.type, w.year)
      if (hit) {
        found++
        useStore.getState().updateWork(w.id, {
          image: hit.image,
          year: w.year ?? hit.year,
          genres: hit.genres,
          // Kurzbeschreibung der KI behalten, sonst die der Quelle
          description: w.description ?? hit.description,
          altTitles: hit.altTitles,
          people: hit.people,
          releaseStatus: hit.releaseStatus,
          totalUnits: hit.totalUnits,
          unitLabel: hit.unitLabel,
          avgRuntime: hit.avgRuntime,
          external: hit.external,
        })
      }
    }
    onProgress?.(i + 1, ids.length)
    await new Promise((r) => setTimeout(r, 300))
  }
  return { found, total: ids.length }
}

// Universum, in dem ein Werk vorkommt (gleiches Werk oder gleicher Titel und Typ)
export function universeOfWork(work: Work, universes: Universe[], works: Record<string, Work>): Universe | undefined {
  const key = normTitle(work.title)
  return (
    universes.find((u) => u.id === work.universeId) ??
    universes.find((u) => u.workIds.includes(work.id)) ??
    universes.find((u) =>
      u.workIds.some((id) => {
        const w = works[id]
        return w && w.type === work.type && normTitle(w.title) === key
      }),
    )
  )
}

// Universum per KI zusammenstellen und speichern; das Ausgangswerk wird
// dabei als bereits vorhandenes Werk wiederverwendet (gleicher Titel).
export async function createUniverse(
  name: string,
): Promise<{ universe?: Universe; error?: string; needsLogin?: boolean }> {
  const r = await aiUniverse(name)
  if (r.error || !r.data) return { error: r.error ?? 'Unbekannter Fehler', needsLogin: r.needsLogin }
  const { universe, newWorks } = universeFromAi(r.data, useStore.getState().works)
  if (universe.workIds.length === 0) return { error: 'Die KI hat keine Werke geliefert – bitte anders formulieren.' }
  useStore.getState().addUniverse(universe, newWorks)
  return { universe }
}

// Zwei Werke von Hand verknüpfen (z. B. The Terminal List ↔ Dark Wolf), ohne
// KI: Gibt es schon ein Universum mit einem der beiden, kommt das andere
// dazu – sonst entsteht ein neues, benannt nach dem Ausgangswerk.
export function linkWorks(base: Work, other: Work): Universe {
  const st = useStore.getState()
  const existing = universeOfWork(base, st.universes, st.works) ?? universeOfWork(other, st.universes, st.works)
  if (existing) {
    st.updateUniverse(existing.id, (u) => ({ ...u, workIds: [...new Set([...u.workIds, base.id, other.id])] }))
    return useStore.getState().universes.find((u) => u.id === existing.id) ?? existing
  }
  const universe: Universe = {
    id: uid('uni_'),
    name: base.seriesName || base.title,
    description: '',
    workIds: [base.id, other.id],
    relations: [],
    paths: [],
  }
  st.addUniverse(universe, [])
  return universe
}
