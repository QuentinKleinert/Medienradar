// OVAs mit mehreren Folgen in einzelne Zeilen aufteilen – z. B. „Attack on
// Titan: Lost Girls“ → „Wall Sina, Goodbye: Part 1“, „… Part 2“, „Lost in the
// Cruel World“. Titel kommen von Kitsu (über die MyAnimeList-Nummer),
// notfalls von MyAnimeList (Jikan).

import { aniListMalInfo } from './api/anilist'
import { fetchJikanEpisodes } from './api/jikan'
import { kitsuEpisodesByMal } from './api/kitsu'
import { useStore } from './store'
import type { Work } from './types'

async function malIdOf(w: Work): Promise<number | undefined> {
  // AniList-Werke heißen intern „ANIME_18397“, Jikan-Werke tragen die MAL-Nummer
  const num = (w.external.id ?? '').match(/(?:^|_)(\d+)$/)?.[1]
  if (!num) return undefined
  if (w.external.source === 'jikan') return Number(num)
  if (w.external.source === 'anilist') return (await aniListMalInfo(Number(num))).idMal
  return undefined
}

export async function loadExtraParts(w: Work): Promise<{ name: string; airdate?: string }[]> {
  const mal = await malIdOf(w)
  if (!mal) return []
  let list: { name: string; airdate?: string; number: number }[] = (await kitsuEpisodesByMal(mal).catch(() => [])).map(
    (e) => ({ name: e.title, airdate: e.airdate, number: e.number }),
  )
  if (list.length < 2) {
    list = (await fetchJikanEpisodes(String(mal)).catch(() => [])).map((e) => ({
      name: e.name,
      airdate: e.airdate,
      number: e.number ?? 0,
    }))
  }
  return list
    .sort((a, b) => a.number - b.number)
    .map((e, i) => ({ name: e.name || `${w.title} – Teil ${i + 1}`, airdate: e.airdate }))
}

// Eine OVA jetzt aufteilen; liefert die Zahl der gefundenen Folgen
export async function splitExtraNow(seriesId: string, childId: string): Promise<number> {
  const w = useStore.getState().works[childId]
  if (!w) return 0
  const parts = await loadExtraParts(w).catch(() => [])
  if (parts.length >= 2) useStore.getState().splitExtra(seriesId, childId, parts)
  else useStore.getState().markExtraTried(seriesId, childId)
  return parts.length
}

// Automatisch beim Öffnen des Fortschritts: OVAs/Specials einer Anime-Serie,
// die noch nicht geprüft wurden (jede nur einmal)
const running = new Set<string>()
export async function autoSplitExtras(seriesId: string): Promise<number> {
  if (running.has(seriesId)) return 0
  running.add(seriesId)
  try {
    const series = useStore.getState().works[seriesId]
    if (!series || series.type !== 'anime') return 0
    const todo = [
      ...new Set(
        (series.episodes ?? [])
          .filter(
            (e) =>
              e.extraWorkId &&
              (e.extraKind === 'ova' || e.extraKind === 'special') &&
              !e.extraParts &&
              // Version 2: erste Fassung erkannte AniList-OVAs nicht → erneut versuchen
              (e.extraSplitChecked ?? 0) < 2 &&
              !e.extraNoSplit,
          )
          .map((e) => e.extraWorkId!),
      ),
    ]
    let split = 0
    for (const id of todo) if ((await splitExtraNow(seriesId, id)) >= 2) split++
    return split
  } finally {
    running.delete(seriesId)
  }
}
