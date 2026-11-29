// Einen von der KI genannten Titel in den Katalogquellen nachschlagen.
// Dient als Prüfung („gibt es das Werk wirklich?“) und liefert Cover,
// Jahr und Beschreibung aus der Quelle statt aus der KI.

import { searchAniList, searchPopularPrefix } from './api/anilist'
import { searchBooks } from './api/googlebooks'
import { searchOpenLibrary } from './api/openlibrary'
import { searchComicVine, searchIgdb } from './api/proxied'
import { searchTmdb } from './api/tmdb'
import { searchShows } from './api/tvmaze'
import { searchVndb } from './api/vndb'
import type { MediaType, Work } from './types'
import { normTitle } from './utils'

// Freie Typangabe der KI („Anime-Film“, „Videospiel“ …) auf unsere Typen abbilden
export function mapAiType(typ?: string): MediaType {
  const t = (typ ?? '').toLowerCase()
  if (/visual/.test(t)) return 'visualnovel'
  if (/light.?novel/.test(t)) return 'lightnovel'
  if (/web.?novel/.test(t)) return 'webnovel'
  if (/manga|manhwa|manhua/.test(t)) return 'manga'
  if (/comic/.test(t)) return 'comic'
  if (/spiel|game/.test(t)) return 'spiel'
  if (/film|movie/.test(t)) return 'film'
  if (/anime/.test(t)) return 'anime'
  if (/serie|series|show/.test(t)) return 'serie'
  if (/buch|roman|book|novel/.test(t)) return 'buch'
  return 'film'
}

function pick(list: Work[], title: string, year?: number): Work | null {
  const want = normTitle(title)
  const exact = list.filter((w) =>
    [w.title, ...(w.altTitles ?? [])].some((t) => normTitle(t) === want),
  )
  if (exact.length) {
    // Bei mehreren gleichnamigen Werken das mit passendem Jahr bevorzugen
    return (
      (year ? exact.find((w) => w.year && Math.abs(w.year - year) <= 1) : undefined) ?? exact[0]!
    )
  }
  const loose = list.find((w) => {
    const n = normTitle(w.title)
    return n.length >= 4 && (n.includes(want) || want.includes(n))
  })
  if (loose && (!year || !loose.year || Math.abs(loose.year - year) <= 2)) return loose
  return null
}

async function tryAll(runs: (() => Promise<Work[]>)[], title: string, year?: number) {
  for (const run of runs) {
    try {
      const hit = pick(await run(), title, year)
      if (hit) return hit
    } catch {
      /* Quelle nicht erreichbar → nächste probieren */
    }
  }
  return null
}

export async function lookupWork(
  title: string,
  type: MediaType,
  year?: number,
): Promise<Work | null> {
  switch (type) {
    case 'anime':
      return tryAll(
        [() => searchPopularPrefix(title), () => searchAniList(title, 'ANIME'), () => searchShows(title)],
        title,
        year,
      )
    case 'manga':
    case 'lightnovel':
    case 'webnovel':
      return tryAll([() => searchPopularPrefix(title), () => searchAniList(title, 'MANGA')], title, year)
    case 'serie':
      return tryAll([() => searchShows(title), () => searchTmdb(title)], title, year)
    case 'film':
      // Anime-Filme stehen bei AniList, Realfilme bei TMDB
      return tryAll([() => searchTmdb(title), () => searchAniList(title, 'ANIME')], title, year)
    case 'spiel':
      return tryAll([() => searchIgdb(title)], title, year)
    case 'visualnovel':
      return tryAll([() => searchVndb(title), () => searchIgdb(title)], title, year)
    case 'buch':
      return tryAll([() => searchOpenLibrary(title), () => searchBooks(title)], title, year)
    case 'comic':
      return tryAll([() => searchComicVine(title)], title, year)
  }
}

// ─── Nachschlagen mit Einschätzung (KI-Assistent) ─────────────────────────
// `sure` = eindeutig; sonst steht in `why` der Grund und in `options` die
// Möglichkeiten zur Auswahl.

export interface LookupResult {
  work: Work
  sure: boolean
  why?: string
  options: Work[]
}

const KINDS: Record<MediaType, MediaType[]> = {
  film: ['film'],
  serie: ['serie', 'anime'],
  anime: ['anime', 'film', 'serie'],
  spiel: ['spiel'],
  visualnovel: ['visualnovel', 'spiel'],
  buch: ['buch'],
  manga: ['manga'],
  lightnovel: ['lightnovel'],
  webnovel: ['webnovel', 'lightnovel'],
  comic: ['comic'],
}

const PART: Record<string, string> = { i: '1', one: '1', eins: '1', two: '2', zwei: '2', three: '3', drei: '3' }
const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9' }

// Schreibweisen angleichen: „Baldur’s Gate 3“ = „Baldur's Gate III“, „Élite“ = „Elite“,
// „Fast and Furious“ = „Fast & Furious“, „GTA V“ = „Grand Theft Auto 5“,
// „Der Pate – Teil II“ = „Der Pate 2“, „Dune: Part Two“ = „Dune 2“
export function titleKey(t: string): string {
  const plain = t
    .normalize('NFD')
    .replace(/[̀-ͯ’'`´]/g, '')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\bund\b/gi, 'and')
    .replace(/\bgta\b/gi, 'Grand Theft Auto')
    .replace(/[:–—/]/g, ' ')
  return normTitle(plain)
    .replace(/ (?:teil|part|volume|vol|kapitel|chapter) (\d+|i{1,3}|iv|vi{0,3}|ix|one|two|three|eins|zwei|drei)\b/g, (_, n: string) => ` ${PART[n] ?? n}`)
    .split(' ')
    .map((w, i) => (i > 0 && ROMAN[w]) || w)
    .join(' ')
}
const noArticle = (k: string) => k.replace(/^(the|der|die|das|a|an) /, '')
const mainKeys = (w: Work) => [w.title, w.titleDe, w.titleEn].filter((t): t is string => !!t).map(titleKey)
const keysOf = (w: Work) => [...mainKeys(w), ...(w.altTitles ?? []).map(titleKey)]
const fame = (w?: Work) => w?.fame ?? 0

// Die Spiele-Quelle verträgt nur wenige Anfragen pro Sekunde: eine nach der
// anderen mit Pause (und Wiederholung), sonst gehen bei langen Listen Spiele verloren
let gameLine: Promise<unknown> = Promise.resolve()
const pause = (ms: number) => new Promise((x) => setTimeout(x, ms))
export function inLine<T>(run: () => Promise<T>): Promise<T> {
  const job = gameLine.then(async () => {
    for (let i = 1; ; i++) {
      try {
        return await run()
      } catch (e) {
        if (i >= 4 || (e as { missingSecret?: boolean }).missingSecret) throw e
        await pause(i * 1500)
      }
    }
  })
  gameLine = job.catch(() => null).then(() => pause(700))
  return job
}

function runsFor(title: string, type: MediaType): (() => Promise<Work[]>)[] {
  switch (type) {
    case 'anime':
      return [() => searchPopularPrefix(title), () => searchAniList(title, 'ANIME'), () => searchShows(title)]
    case 'manga':
    case 'lightnovel':
    case 'webnovel':
      return [() => searchAniList(title, 'MANGA')]
    case 'serie':
      return [() => searchShows(title), () => searchTmdb(title, 20)]
    case 'film':
      return [() => searchTmdb(title, 20), () => searchAniList(title, 'ANIME')]
    case 'spiel':
      return [() => inLine(() => searchIgdb(title))]
    case 'visualnovel':
      return [() => searchVndb(title), () => inLine(() => searchIgdb(title))]
    case 'buch':
      return [() => searchOpenLibrary(title), () => searchBooks(title)]
    case 'comic':
      return [() => searchComicVine(title)]
  }
}

// Eindeutig unter mehreren? Ja, wenn der erste deutlich bekannter ist
const clear = (pool: Work[], gap = 2) => pool.length === 1 || (pool.length > 1 && fame(pool[0]) - fame(pool[1]) >= gap)

// Zur Auswahl: ohne völlig Unbekannte neben Bekanntem und ohne Doppelte
function choices(list: Work[]): Work[] {
  const top = Math.max(...list.map(fame))
  const seen = new Set<string>()
  return list
    .filter((w) => top - fame(w) < 3)
    .filter((w) => {
      const k = `${titleKey(w.title)} ${w.year ?? ''}`
      return !seen.has(k) && !!seen.add(k)
    })
    .slice(0, 4)
}

// Einschätzung einer Trefferliste. `final` = nicht weitersuchen.
// `partial`: lückenhafte Liste, nur genaue Treffer zählen.
export function judge(list: Work[], title: string, year?: number, partial = false): { r: LookupResult; final: boolean } | null {
  if (!list.length) return null
  const want = titleKey(title)
  const bare = noArticle(want)
  const words = bare.split(' ')
  const numbered = /\b\d+\b/.test(bare)
  const inYear = (w: Work) => !year || (!!w.year && Math.abs(w.year - year) <= 1)
  const byFame = (a: Work, b: Work) => fame(b) - fame(a)
  // Beginnt mit dem Gesuchten oder enthält alle seine Wörter
  const begins = (w: Work) => keysOf(w).some((k) => noArticle(k).startsWith(`${bare} `))
  const holds = (w: Work) => keysOf(w).some((k) => words.every((x) => k.split(' ').includes(x)))
  // Fortsetzung („Die Eiskönigin 2“), obwohl nach keiner Nummer gefragt wurde
  const sequel = (w: Work) => !numbered && keysOf(w).some((k) => noArticle(k).startsWith(`${bare} `) && /^([2-9]|\d\d)\b/.test(noArticle(k).slice(bare.length + 1)))
  // „Kill Bill“ gibt es nur als Teil 1 und 2 → fragen
  const parted = (l: Work[]) => !numbered && l.some((w) => keysOf(w).some((k) => noArticle(k).startsWith(`${bare} 1`)))

  // Genau so geschrieben geht vor „ohne Artikel gleich“ („Dark“ ≠ „The Dark“)
  // und der Haupttitel vor Nebentiteln („Dragon Ball“ ≠ „Dragon Ball Z“)
  const tiers = [
    (w: Work) => mainKeys(w).includes(want),
    (w: Work) => keysOf(w).includes(want),
    (w: Work) => keysOf(w).some((k) => noArticle(k) === bare),
  ].map((ok) => list.filter(ok))
  // Mit Jahr: die Stufe nehmen, in der das Jahr passt
  const exact = (year ? tiers.find((l) => l.some(inYear)) : undefined) ?? tiers.find((l) => l.length) ?? []
  const rest = list.filter((w) => !exact.includes(w))
  const starts = rest.filter(begins)
  // „alle Wörter kommen vor“ zählt nur ohne Nummer („Harry Potter 1“ ist nicht „… Teil 1“)
  const near = (starts.length ? starts : words.length > 1 && !numbered ? rest.filter(holds) : []).sort(byFame)
  const leads = near.filter((w) => !sequel(w))
  if (leads.length) near.sort((a, b) => Number(sequel(a)) - Number(sequel(b)) || byFame(a, b))

  if (exact.length) {
    const sameYear = year ? exact.filter((w) => w.year === year) : []
    const matchYear = sameYear.length ? sameYear : exact.filter(inYear)
    const pool = (matchYear.length ? matchYear : exact).sort(byFame)
    // „Die Eiskönigin“ heißt genau nur ein unbekannter Film – gemeint ist der
    // berühmte „Die Eiskönigin – Völlig unverfroren“
    if (!year && near[0] && fame(near[0]) >= 4 && fame(near[0]) - fame(pool[0]) >= 3)
      return { r: { work: near[0], sure: clear(leads) && !parted(near), why: 'mehrere passende Titel', options: choices([...near, ...pool]) }, final: true }
    if (year && !matchYear.length) return { r: { work: pool[0]!, sure: false, why: `kein Treffer aus ${year}`, options: choices(pool) }, final: true }
    // Titel und Jahr genau: eine Stufe bekannter reicht
    return { r: { work: pool[0]!, sure: clear(pool, sameYear.length ? 1 : 2), why: 'mehrere mit diesem Titel', options: choices(pool) }, final: true }
  }

  if (partial) return null
  if (near.length) {
    const pool = near.filter(inYear).length ? near.filter(inYear) : near
    const top = pool[0]!
    // Nur ein bekannter passender Titel („Der Marsianer“ → „… Rettet Mark Watney“)
    // oder der erste Teil, von dem die anderen Fortsetzungen sind („Code Geass“)
    const firstOfSeries =
      fame(top) >= 3 && pool.every((w) => w === top || keysOf(w).some((k) => keysOf(top).some((t) => k.startsWith(`${t} `))))
    const sure = fame(top) >= 3 && bare.length >= 4 && inYear(top) && !parted(pool) && (clear(pool.filter((w) => !sequel(w))) || firstOfSeries)
    return { r: { work: top, sure, why: 'Titel passt nicht genau', options: choices(pool) }, final: sure }
  }
  // Einziger Fund zu einem mehrteiligen Titel und bekannt: anderer Name in der
  // Quelle („Star Wars: Episode IV …“ → „Krieg der Sterne“)
  const known = list.filter(inYear).sort(byFame)
  if (list.length === 1 && known.length === 1 && words.length >= 3 && fame(known[0]) >= 4)
    return { r: { work: known[0]!, sure: true, options: known }, final: true }
  return { r: { work: (known[0] ?? list[0])!, sure: false, why: 'Titel passt nicht genau', options: choices(known.length ? known : list) }, final: false }
}

export async function lookupBest(title: string, type: MediaType, year?: number): Promise<LookupResult | null> {
  let fallback: LookupResult | null = null
  let failed = false
  for (const [i, run] of runsFor(title, type).entries()) {
    let list: Work[]
    try {
      list = (await run()).filter((w) => KINDS[type].includes(w.type))
    } catch {
      failed = true // Quelle nicht erreichbar → nächste
      continue
    }
    // Die Beliebtheitsliste ist lückenhaft („Dragon Ball“ fehlt, „… Z“ nicht):
    // dort zählen nur genaue Treffer
    const j = judge(list, title, year, type === 'anime' && i === 0)
    if (!j) continue
    if (j.final) return j.r
    fallback ??= j.r
  }
  // „Nicht gefunden“ und „nicht erreichbar“ auseinanderhalten
  if (!fallback && failed) throw new Error('unreachable')
  return fallback
}
