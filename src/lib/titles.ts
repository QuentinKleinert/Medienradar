// Titel umschalten: Deutsch ↔ Englisch (TMDB) oder ein eigener Titel.
// „Selbst ist die Braut“ ↔ „The Proposal“, „Schuld: London Filmreihe“ ↔
// „Fault: London Filmreihe“. Selbst gewählte Titel bleiben immer stehen.

import { fetchTmdbTitles } from './api/tmdb'
import { useStore } from './store'
import type { Work } from './types'
import { collectionTitle, mergeAltTitles, normTitle, tmdbTitleKey, todayISO, withPreferredTitle } from './utils'

// Fehlende Titel bei TMDB nachschlagen und am Werk speichern. Bei
// „Englisch bevorzugen“ wird der englische Titel gleich übernommen.
export async function ensureTitles(workIds: string[], force = false): Promise<void> {
  const { works } = useStore.getState()
  const todo = new Map<string, string[]>() // TMDB-Schlüssel → Werke
  for (const id of workIds) {
    const w = works[id]
    const key = w ? tmdbTitleKey(w) : null
    if (!w || !key || (!force && w.titlesChecked)) continue
    todo.set(key, [...(todo.get(key) ?? []), id])
  }
  if (!todo.size) return
  const res = await fetchTmdbTitles([...todo.keys()])
  const st = useStore.getState()
  const lang = st.profile.titleLang
  const today = todayISO()
  const patches: Record<string, Partial<Work>> = {}
  for (const [key, ids] of todo) {
    const t = res[key]
    const isColl = key.startsWith('collection_')
    const fix = (s?: string) => (s ? (isColl ? collectionTitle(s) : s) : undefined)
    for (const id of ids) {
      const w = st.works[id]
      if (!w) continue
      // Ohne deutsche Übersetzung läuft der Film hier unter dem Originaltitel
      let next: Work = {
        ...w,
        titleEn: fix(t?.en) ?? w.titleEn,
        titleDe: fix(t?.de) ?? w.titleDe ?? (isColl ? undefined : t?.original),
        titlesChecked: today,
      }
      if (lang === 'en') next = withPreferredTitle(next, 'en')
      patches[id] = next
    }
  }
  useStore.getState().updateWorks(patches)
}

// Titel selbst wählen (Vorschlag antippen oder frei eingeben). Entspricht er
// der bevorzugten Sprache, gilt wieder „automatisch“.
export function chooseTitle(workId: string, title: string) {
  const st = useStore.getState()
  const w = st.works[workId]
  const t = title.trim().slice(0, 200)
  if (!w || !t) return
  const pref = (st.profile.titleLang ?? 'de') === 'en' ? w.titleEn : w.titleDe
  const isAuto = !!pref && normTitle(pref) === normTitle(t)
  st.updateWork(workId, {
    title: t,
    titleChosen: !isAuto,
    altTitles: mergeAltTitles([w.title, ...(w.altTitles ?? [])], t),
  })
}

// Ganze Bibliothek auf die gewählte Sprache umstellen.
// Liefert die Zahl der geänderten Titel.
export async function applyTitlePreference(lang: 'de' | 'en'): Promise<number> {
  const ids = Object.keys(useStore.getState().entries)
  const before = new Map(ids.map((id) => [id, useStore.getState().works[id]?.title]))
  if (lang === 'en') await ensureTitles(ids)
  const { works } = useStore.getState()
  const patches: Record<string, Partial<Work>> = {}
  for (const id of ids) {
    const w = works[id]
    if (!w || !tmdbTitleKey(w)) continue
    const next = withPreferredTitle(w, lang)
    if (next !== w) patches[id] = next
  }
  useStore.getState().updateWorks(patches)
  const after = useStore.getState().works
  return ids.filter((id) => after[id] && after[id]!.title !== before.get(id)).length
}
