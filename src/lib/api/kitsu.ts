// Kitsu: Folgentitel für Anime (z. B. die einzelnen OVAs von Attack on Titan:
// „Ilse's Notebook“, „The Sudden Visitor“, „Distress“). Öffentliche API ohne
// Schlüssel; Zuordnung über die MyAnimeList-Nummer.

const BASE = 'https://kitsu.io/api/edge'

async function get<T>(path: string): Promise<T> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 9000)
  try {
    const res = await fetch(`${BASE}${path}`, { signal: ctl.signal, headers: { Accept: 'application/vnd.api+json' } })
    if (!res.ok) throw new Error(`Kitsu-Fehler (${res.status})`)
    return (await res.json()) as T
  } finally {
    clearTimeout(t)
  }
}

export interface KitsuEpisode {
  number: number
  title: string
  airdate?: string
}

export async function kitsuEpisodesByMal(malId: number): Promise<KitsuEpisode[]> {
  const map = await get<{ included?: { id: string; type: string }[] }>(
    `/mappings?filter[externalSite]=myanimelist/anime&filter[externalId]=${malId}&include=item`,
  )
  const kid = map.included?.find((x) => x.type === 'anime')?.id
  if (!kid) return []
  const eps = await get<{
    data?: { attributes: { number?: number; canonicalTitle?: string | null; airdate?: string | null } }[]
  }>(`/anime/${kid}/episodes?page[limit]=20&sort=number`)
  return (eps.data ?? [])
    .map((e) => ({
      number: e.attributes.number ?? 0,
      title: (e.attributes.canonicalTitle ?? '').trim(),
      airdate: e.attributes.airdate ?? undefined,
    }))
    .filter((e) => e.number > 0)
}
