import type { DatePrecision, Episode, ExcludedPart, LibraryEntry, RouteItem, Work } from './types'

// Bekanntheit 0–5 aus einer Kennzahl der Quelle (Stimmen, Nutzer, Gewicht):
// Zahl der überschrittenen Schwellen
export function fameTier(value: number | null | undefined, limits: number[]): number | undefined {
  if (value == null) return undefined
  return limits.filter((l) => value >= l).length
}

export function uid(prefix = ''): string {
  return (
    prefix +
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8)
  )
}

// Kalendertag nach der Uhr des Geräts (nicht nach Weltzeit – sonst wäre kurz
// nach Mitternacht noch „gestern“)
export function dayISO(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function todayISO(): string {
  return dayISO()
}

export function nowISO(): string {
  return new Date().toISOString()
}

export function formatDate(iso?: string, precision: DatePrecision = 'tag'): string {
  if (!iso) return 'unbekannt'
  const d = new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''))
  if (Number.isNaN(d.getTime())) return iso
  switch (precision) {
    case 'jahr':
      return String(d.getFullYear())
    case 'quartal':
      return `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`
    case 'monat':
      return d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
    case 'unbekannt':
      return 'unbekannt'
    default:
      return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
  }
}

export function formatDateTime(iso?: string): string {
  if (!iso) return 'unbekannt'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    ', ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr'
}

export function relativeDays(iso?: string): string {
  if (!iso) return ''
  const target = new Date(iso + (iso.length === 10 ? 'T12:00:00' : ''))
  const now = new Date()
  const diff = Math.round((target.getTime() - now.getTime()) / 86400000)
  if (diff === 0) return 'heute'
  if (diff === 1) return 'morgen'
  if (diff === -1) return 'gestern'
  if (diff > 1 && diff < 30) return `in ${diff} Tagen`
  if (diff < -1 && diff > -30) return `vor ${-diff} Tagen`
  return formatDate(iso)
}

export function stripHtml(html?: string): string {
  if (!html) return ''
  const el = document.createElement('div')
  el.innerHTML = html
  return el.textContent?.trim() ?? ''
}

// Special aus der Quelle (ohne Folgennummer, z. B. OVA bei TVmaze)? Zählt nur
// mit, wenn man es so eingestellt hat. Selbst zugeordnete Extras zählen immer.
export function isSourceSpecial(e: Episode): boolean {
  return e.number == null && !e.extraWorkId
}

// Special der Quelle, das man selbst schon als Extra zugeordnet hat (z. B.
// TVmaze führt El Camino als Special, und man hat den Film dazugehängt) –
// dann wird es nicht doppelt gezeigt
export function isCoveredSpecial(e: Episode, all: Episode[]): boolean {
  if (!isSourceSpecial(e)) return false
  const name = normTitle(e.name)
  return all.some((x) => {
    if (!x.extraWorkId) return false
    return [x.name, ...(x.extraAltTitles ?? [])].some((t) => {
      const n = normTitle(t)
      return n === name || (n.length > 6 && name.length > 6 && (n.includes(name) || name.includes(n)))
    })
  })
}

// ─── Erschienen oder angekündigt? ─────────────────────────────────────────
// Mit Datum: erschienen, sobald das Datum erreicht ist. Ohne Datum: Bei
// Quellen mit Terminen (TVmaze) ist das ein Platzhalter („TBA“) → noch nicht
// erschienen; bei Quellen ganz ohne Termine (AniList-Kette) gilt die Folge als
// erschienen. Selbst zugeordnete Extras gelten immer als erschienen.

const datedCache = new WeakMap<Episode[], boolean>()
function hasAirdates(work: Work): boolean {
  const eps = work.episodes
  if (!eps) return false
  let v = datedCache.get(eps)
  if (v === undefined) {
    v = eps.some((e) => !!e.airdate && !e.extraWorkId)
    datedCache.set(eps, v)
  }
  return v
}

export function isReleased(e: Episode, work: Work, today = todayISO()): boolean {
  if (e.extraWorkId) return !e.extraPending
  if (e.airdate) return e.airdate <= today
  return !hasAirdates(work)
}

// Staffeln mit mindestens einer erschienenen Folge
export function releasedSeasons(work: Work): number[] {
  const today = todayISO()
  return [
    ...new Set((work.episodes ?? []).filter((e) => !e.extraWorkId && isReleased(e, work, today)).map((e) => e.season)),
  ].sort((a, b) => a - b)
}

export interface AnnouncedSeason {
  season: number
  from?: string // erster bekannter Termin
  episodes: number
}

// Staffeln, die gelistet, aber noch nicht gestartet sind (z. B. Kaiju No. 8 Staffel 3)
export function announcedSeasons(work: Work): AnnouncedSeason[] {
  const released = new Set(releasedSeasons(work))
  const map = new Map<number, AnnouncedSeason>()
  for (const e of work.episodes ?? []) {
    if (e.extraWorkId || e.number == null || released.has(e.season)) continue
    const a = map.get(e.season) ?? { season: e.season, episodes: 0 }
    a.episodes++
    if (e.airdate && (!a.from || e.airdate < a.from)) a.from = e.airdate
    map.set(e.season, a)
  }
  return [...map.values()].sort((a, b) => a.season - b.season)
}

// „Staffel 3 angekündigt“ / „Staffel 3 ab 05.07.2026“
export function announcementLabel(list: AnnouncedSeason[]): string | undefined {
  if (!list.length) return undefined
  const first = list[0]!
  const label = seasonRangeLabel(list.map((a) => a.season))
  return first.from ? `${label} ab ${formatDate(first.from)}` : `${label} angekündigt`
}

// Zählen Specials der Quelle mit? Eigene Einstellung je Serie, sonst bei
// Anime ja (OVAs sind dort meist Teil der Geschichte), bei Serien nein.
export function specialsCount(work: Work, entry?: LibraryEntry): boolean {
  return entry?.includeSpecials ?? work.type === 'anime'
}

// Episoden, die zum persönlichen Umfang gehören (alle Staffeln, wenn keiner
// gesetzt ist) – Specials der Quelle nur, wenn sie mitzählen
// Angekündigte Staffeln gehören automatisch dazu – außer man hat den Rest
// bewusst ausgelassen. Erst wenn sie erscheinen, entscheidet der Umfang.
export function inScope(work: Work, entry: LibraryEntry | undefined, season: number): boolean {
  const scope = entry?.seasonScope
  if (!scope?.length || scope.includes(season)) return true
  if (entry?.scopeRest === 'ausgelassen') return false
  return !releasedSeasons(work).includes(season)
}

export function scopedEpisodes(work: Work, entry?: LibraryEntry): Episode[] {
  const all = work.episodes ?? []
  const withSpecials = specialsCount(work, entry)
  const scopeOk = new Map<number, boolean>()
  return all.filter((e) => {
    if (!scopeOk.has(e.season)) scopeOk.set(e.season, inScope(work, entry, e.season))
    return scopeOk.get(e.season)! && (withSpecials || !isSourceSpecial(e)) && !isCoveredSpecial(e, all)
  })
}

// Was schon erschienen ist und mitzählt – Grundlage für Fortschritt,
// „x/y gesehen“ und „Weiter bei Folge“
export function progressEpisodes(work: Work, entry?: LibraryEntry): Episode[] {
  const today = todayISO()
  return scopedEpisodes(work, entry).filter((e) => isReleased(e, work, today))
}

// ─── Umfang mit Absicht & Extras – für Kacheln, Profil und KI-Text ──────

export interface ScopeInfo {
  label: string // „Staffel 1–2“
  rest: string // „Staffel 3–8“
  intent?: 'ausgelassen' | 'geplant'
  badge: string // Kachel: „Nur Staffel 1–2“
  restBadge?: string // „Staffel 2 geplant“
  text: string // ausformuliert für Profil und KI
}

export function scopeInfo(work: Work, entry?: LibraryEntry): ScopeInfo | undefined {
  const label = scopeLabel(work, entry)
  if (!label || !entry?.seasonScope) return undefined
  const scope = entry.seasonScope
  const rest = seasonRangeLabel(releasedSeasons(work).filter((s) => !scope.includes(s)))
  const intent = entry.scopeRest
  if (intent === 'ausgelassen') {
    return { label, rest, intent, badge: `Nur ${label}`, text: `nur ${label} zählt für mich – ${rest} bewusst ausgelassen` }
  }
  if (intent === 'geplant') {
    return { label, rest, intent, badge: label, restBadge: `${rest} geplant`, text: `${label} gesehen – ${rest} will ich noch schauen` }
  }
  return { label, rest, badge: label, text: `nur ${label} zählt für mich` }
}

export interface ExtraSummary {
  key: string
  singular: string
  plural: string
  count: number
  seen: number
  titles: string[] // nur bei selbst zugeordneten Extras
}

// Zur Serie gehörende Filme, OVAs und Specials (nur, was im Umfang liegt und mitzählt)
export function extrasSummary(work: Work, entry?: LibraryEntry): ExtraSummary[] {
  const all = work.episodes ?? []
  if (!all.length) return []
  const seen = new Set(entry?.episodesSeen ?? [])
  const isIn = (e: Episode) => inScope(work, entry, e.season)
  const NAMES: Record<string, [string, string]> = {
    film: ['Film', 'Filme'],
    ova: ['OVA', 'OVAs'],
    special: ['Special', 'Specials'],
    quelle: work.type === 'anime' ? ['OVA/Special', 'OVAs & Specials'] : ['Special', 'Specials'],
  }
  const groups = new Map<string, ExtraSummary>()
  const add = (key: string, e: Episode, title?: string) => {
    const g = groups.get(key) ?? { key, singular: NAMES[key]![0], plural: NAMES[key]![1], count: 0, seen: 0, titles: [] }
    g.count++
    if (seen.has(e.id)) g.seen++
    if (title && !g.titles.includes(title)) g.titles.push(title)
    groups.set(key, g)
  }
  for (const e of all) {
    if (!isIn(e)) continue
    // Aufgeteilte OVA: jede Folge zählt, der Titel erscheint einmal
    if (e.extraWorkId && !e.extraPending) add(e.extraKind ?? 'special', e, e.extraTitle ?? e.name)
  }
  if (specialsCount(work, entry)) {
    for (const e of all) if (isIn(e) && isSourceSpecial(e) && !isCoveredSpecial(e, all) && isReleased(e, work)) add('quelle', e)
  }
  return ['film', 'ova', 'special', 'quelle'].map((k) => groups.get(k)).filter((g): g is ExtraSummary => !!g)
}

// Vorgemerkte Extras (erschienen, aber noch nicht verfügbar) im Umfang
export function pendingExtras(work: Work, entry?: LibraryEntry): Episode[] {
  const seen = new Set(entry?.episodesSeen ?? [])
  return (work.episodes ?? []).filter(
    (e) => e.extraWorkId && e.extraPending && !seen.has(e.id) && inScope(work, entry, e.season),
  )
}

const KIND_NAME: Record<string, [string, string]> = {
  film: ['Film', 'Filme'],
  ova: ['OVA', 'OVAs'],
  special: ['Special', 'Specials'],
}

// Kachel: „Film vorgemerkt“ / „2 Extras vorgemerkt“
export function pendingBadge(list: Episode[]): string | undefined {
  if (!list.length) return undefined
  if (list.length === 1) return `${KIND_NAME[list[0]!.extraKind ?? 'special']![0]} vorgemerkt`
  const kinds = new Set(list.map((e) => e.extraKind ?? 'special'))
  return kinds.size === 1
    ? `${list.length} ${KIND_NAME[[...kinds][0]!]![1]} vorgemerkt`
    : `${list.length} Extras vorgemerkt`
}

// Profil/KI: „Film „Yotsuba …“ vorgemerkt (noch nicht verfügbar)“
export function pendingText(list: Episode[]): string | undefined {
  if (!list.length) return undefined
  return list
    .map((e) => `${KIND_NAME[e.extraKind ?? 'special']![0]} „${e.name}“ vorgemerkt (bei mir noch nicht verfügbar)`)
    .join(', ')
}

// ─── Untergeordnete Einträge (Ableger unter einer Serie) ────────────────

// Steht der Eintrag unter einer anderen Serie (und ist die noch in der Bibliothek)?
export function isSubEntry(entry: LibraryEntry, entries: Record<string, LibraryEntry>): boolean {
  return !!entry.parentWorkId && !!entries[entry.parentWorkId]
}

export function subEntriesOf(parentId: string, entries: Record<string, LibraryEntry>): LibraryEntry[] {
  return Object.values(entries).filter((e) => e.parentWorkId === parentId)
}

export const DEFAULT_SUB_GROUP = 'Ableger'
// Die Filme einer Filmreihe selbst (John Wick 1–4)
export const PARTS_GROUP = 'Teile der Reihe'
export const SUB_GROUP_PRESETS = ['Ableger', 'Alternative Zeitlinie', 'Andere Route', 'Neuerzählung', 'Fortsetzung', PARTS_GROUP]
// Spiele: Original und Neuauflagen (ARK: Survival Evolved ↔ Ascended)
export const GAME_GROUP_PRESETS = ['Original', 'Remake', 'Remaster', 'Ableger']

// Lese-Reihen außer Büchern: Manga, Light Novels, Web Novels, Comics
export const READ_SERIES_TYPES: Work['type'][] = ['manga', 'lightnovel', 'webnovel', 'comic']

// „Filmreihe“, „Buchreihe“, „Mangareihe“ … (für Abzeichen, Profil, KI-Text)
export function seriesKindLabel(type: Work['type']): string {
  switch (type) {
    case 'spiel':
      return 'Spielereihe'
    case 'buch':
      return 'Buchreihe'
    case 'manga':
      return 'Mangareihe'
    case 'lightnovel':
      return 'Light-Novel-Reihe'
    case 'webnovel':
      return 'Web-Novel-Reihe'
    case 'comic':
      return 'Comicreihe'
    default:
      return 'Filmreihe'
  }
}

// Teile einer Reihe: „Filme“, „Spiele“, „Bücher“ – bei Manga & Co. „Teile“
export function seriesPartsNoun(type: Work['type'], n = 2): string {
  if (type === 'spiel') return n === 1 ? 'Spiel' : 'Spiele'
  if (type === 'buch') return n === 1 ? 'Buch' : 'Bücher'
  if (READ_SERIES_TYPES.includes(type)) return n === 1 ? 'Teil' : 'Teile'
  return n === 1 ? 'Film' : 'Filme'
}

// Überschriften, die unter diesem Werk zur Auswahl stehen
export function subGroupPresets(parent: Work): string[] {
  if (parent.isCollection && parent.type === 'spiel') return [PARTS_GROUP, 'Ableger']
  if (parent.isCollection && parent.type === 'buch') return [PARTS_GROUP, 'Zusatzbände', 'Ableger', 'Vorgeschichte']
  if (parent.isCollection && READ_SERIES_TYPES.includes(parent.type)) return [PARTS_GROUP, 'Ableger', 'Nebengeschichte', 'Vorgeschichte']
  if (parent.type === 'spiel') return GAME_GROUP_PRESETS
  if (parent.isCollection) return [PARTS_GROUP, ...SUB_GROUP_PRESETS.filter((g) => g !== PARTS_GROUP)]
  return SUB_GROUP_PRESETS
}

// „gesehen“ / „gespielt“ / „gelesen“ je nach Art des Werks
export function doneWord(type?: Work['type']): string {
  if (type === 'spiel') return 'gespielt'
  if (type === 'film' || type === 'serie' || type === 'anime') return 'gesehen'
  return 'gelesen'
}

// Untergeordnete Einträge nach Überschrift gruppieren (Reihenfolge wie angelegt)
export function groupSubEntries(list: LibraryEntry[]): { label: string; entries: LibraryEntry[] }[] {
  const map = new Map<string, LibraryEntry[]>()
  for (const e of list) {
    const label = e.subGroup?.trim() || DEFAULT_SUB_GROUP
    map.set(label, [...(map.get(label) ?? []), e])
  }
  // Teile einer Filmreihe zuerst, bei Spielen Original vor Remake/Remaster
  const rank = (l: string) => {
    const i = [PARTS_GROUP, 'Original', 'Remake', 'Remaster'].indexOf(l)
    return i < 0 ? 99 : i
  }
  return [...map.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([label, entries]) => ({
      label,
      entries: [...entries].sort((x, y) => (x.subOrder ?? 999) - (y.subOrder ?? 999)),
    }))
}

// Kachel je Gruppe: „+ Ableger ✓“, „+ Alternative Zeitlinie (geplant)“, „+ Alternative Zeitlinie (1/4)“
function groupBadge(label: string, list: LibraryEntry[], games = false, books: boolean | 'teile' = false): string {
  const done = list.filter((e) => e.status === 'abgeschlossen').length
  // Spielereihe: nur die Teile, die man angegeben hat („3 Teile gespielt“)
  if (label === PARTS_GROUP && games) {
    const n = list.length
    return done === n ? `${n} ${n === 1 ? 'Teil' : 'Teile'} gespielt` : `${done}/${n} Teile gespielt`
  }
  // Filme bzw. Bücher einer Reihe: „4/4 Filme ✓“, „7/7 Bücher ✓“ statt „+ …“
  // (Manga & Light Novels: „2/3 Teile“)
  if (label === PARTS_GROUP) {
    const noun = books
      ? books === 'teile'
        ? list.length === 1 ? 'Teil' : 'Teile'
        : list.length === 1 ? 'Buch' : 'Bücher'
      : list.length === 1 ? 'Film' : 'Filme'
    return `${done}/${list.length} ${noun}${done === list.length ? ' ✓' : ''}`
  }
  if (done === list.length) return `+ ${label} ✓`
  if (done > 0) return `+ ${label} (${done}/${list.length})`
  if (list.some((e) => e.status === 'aktiv')) return `+ ${label} (läuft)`
  if (list.every((e) => e.status === 'geplant')) return `+ ${label} (geplant)`
  return `+ ${label}`
}

// Unterscheidender Teil gleich beginnender Titel: „Der Herr der Ringe - Die
// Gefährten“ → „Die Gefährten“ (der erste Teil darf leer bleiben → voller Titel)
// Gemeinsamen Wortanfang nur bis zu einem Trennzeichen kürzen („-“, „–“, „:“),
// damit Artikel wie „Die“ stehen bleiben
function commonPrefixWords(words: string[][]): number {
  // Doppelpunkt am Wortende zählt nicht als Unterschied („Wick“ = „Wick:“)
  const bare = (w?: string) => w?.replace(/:$/, '')
  let i = 0
  while (words.every((w) => w[i] !== undefined && bare(w[i]) === bare(words[0]![i]))) i++
  for (let j = i; j > 0; j--) {
    const sep = words.some((w) => {
      const x = w[j - 1]
      // „Harry Potter und …“ / „Harry Potter and the …“ – auch nach „und“/„and (the)“ kürzen
      const conj = /^(und|and|&)$/i.test(x ?? '') || (/^the$/i.test(x ?? '') && /^and$/i.test(w[j - 2] ?? ''))
      return x === '-' || x === '–' || !!x?.endsWith(':') || w.length === j || conj
    })
    if (sep) return j
  }
  return 0
}

export function shortTitles(titles: string[]): string[] {
  if (titles.length < 2) return titles
  const words = titles.map((t) => t.split(' '))
  const i = commonPrefixWords(words)
  const prefix = words[0]!.slice(0, i).join(' ')
  if (prefix.replace(/[\s:–-]+$/, '').length < 6) return titles
  return words.map((w, k) => w.slice(i).join(' ').replace(/^[\s:–-]+/, '').trim() || titles[k]!)
}

// Mehrere Titel mit gemeinsamem Anfang kompakt: „Code Geass: Akito the Exiled
// („The Wyvern Arrives“, „The Wyvern Divided“, …)“
export function compactTitles(titles: string[]): string {
  if (titles.length < 2) return titles.map((t) => `„${t}“`).join(', ')
  const words = titles.map((t) => t.split(' '))
  const i = commonPrefixWords(words)
  const prefix = words[0]!.slice(0, i).join(' ').replace(/[\s:–-]+$/, '')
  if (prefix.length < 8) return titles.map((t) => `„${t}“`).join(', ')
  const rests = words.map((w, k) => w.slice(i).join(' ').replace(/^[\s:–-]+/, '').trim() || titles[k]!)
  return `${prefix} (${rests.map((r) => `„${r}“`).join(', ')})`
}

const SUB_STATUS: Record<string, string> = {
  aktiv: 'schaue ich gerade',
  pausiert: 'pausiert',
  geplant: 'will ich noch schauen',
  abgeschlossen: 'gesehen',
  gelegentlich: 'ab und zu geschaut',
  abgebrochen: 'abgebrochen',
}
const SUB_STATUS_GAME: Record<string, string> = {
  aktiv: 'spiele ich gerade',
  pausiert: 'pausiert',
  geplant: 'will ich noch spielen',
  abgeschlossen: 'gespielt',
  gelegentlich: 'ab und zu gespielt',
  abgebrochen: 'abgebrochen',
}
const SUB_STATUS_READ: Record<string, string> = {
  aktiv: 'lese ich gerade',
  pausiert: 'pausiert',
  geplant: 'will ich noch lesen',
  abgeschlossen: 'gelesen',
  gelegentlich: 'ab und zu gelesen',
  abgebrochen: 'abgebrochen',
}
function subStatusWord(status: string, type?: Work['type']): string {
  const map = type === 'spiel' ? SUB_STATUS_GAME : doneWord(type) === 'gelesen' ? SUB_STATUS_READ : SUB_STATUS
  return map[status] ?? status
}

// Profil/KI: „inkl. Alternative Zeitlinie: „I – Initiation“ (will ich noch schauen), …“
export function subText(list: LibraryEntry[], works: Record<string, Work>, label?: string): string | undefined {
  if (!list.length) return undefined
  const one = (e: LibraryEntry) => {
    const parts = [subStatusWord(e.status, works[e.workId]?.type)]
    if (e.rating != null) parts.push(`${formatRating(e.rating)}/10`)
    return `„${works[e.workId]?.title ?? 'Unbekannt'}“ (${parts.join(', ')})`
  }
  // Alle gleich (z. B. alles „will ich noch schauen“, ohne Bewertung) → einmal nennen
  const sameStatus = list.every((e) => e.status === list[0]!.status && e.rating == null)
  if (label && sameStatus && list.length > 1) {
    const titles = list.map((e) => works[e.workId]?.title ?? 'Unbekannt')
    return `inkl. ${label} – ${subStatusWord(list[0]!.status, works[list[0]!.workId]?.type)}: ${compactTitles(titles)}`
  }
  if (label) return `inkl. ${label}: ${list.map(one).join(', ')}`
  return groupSubEntries(list)
    .map((g) => `inkl. ${g.label}: ${g.entries.map(one).join(', ')}`)
    .join('; ')
}

export function subBadges(
  list: LibraryEntry[],
  works: Record<string, Work>,
): { label: string; badge: string; text: string }[] {
  return groupSubEntries(list).map((g) => ({
    label: g.label,
    badge: groupBadge(
      g.label,
      g.entries,
      g.entries.every((e) => works[e.workId]?.type === 'spiel'),
      g.entries.every((e) => works[e.workId]?.type === 'buch')
        ? true
        : g.entries.every((e) => ['buch', 'manga', 'lightnovel', 'webnovel', 'comic'].includes(works[e.workId]?.type ?? ''))
          ? 'teile'
          : false,
    ),
    text: subText(g.entries, works, g.label)!,
  }))
}

// ─── Bewusst weggelassene Filme einer Reihe ──────────────────────────────

function joinAnd(list: string[]): string {
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} & ${list[list.length - 1]}`
}

// Kachel: „ohne Teil 4“, „ohne Teil 2 & 4“, „2 Filme weggelassen“
export function excludedBadge(list?: ExcludedPart[]): string | undefined {
  if (!list?.length) return undefined
  if (list.every((p) => p.order)) {
    const nums = [...list].sort((a, b) => a.order! - b.order!).map((p) => String(p.order))
    return `ohne Teil ${joinAnd(nums)}`
  }
  return list.length === 1 ? `ohne „${list[0]!.title}“` : `${list.length} Filme weggelassen`
}

export function excludedReason(p: ExcludedPart): string {
  return p.seen ? 'gesehen – gehört für mich nicht dazu' : 'nicht gesehen – lasse ich bewusst aus'
}

// Profil/KI: „bewusst weggelassen: „Matrix Resurrections“ (Teil 4, gesehen –
// gehört für mich nicht dazu, 3/10)“
export function excludedText(list?: ExcludedPart[]): string | undefined {
  if (!list?.length) return undefined
  const one = (p: ExcludedPart) => {
    const bits = [p.order ? `Teil ${p.order}` : '', excludedReason(p), p.rating != null ? `${formatRating(p.rating)}/10` : '']
    return `„${p.title}“ (${bits.filter(Boolean).join(', ')})`
  }
  return `bewusst weggelassen: ${[...list].sort((a, b) => (a.order ?? 99) - (b.order ?? 99)).map(one).join(', ')}`
}

// „+ Film ✓“, „+ 8 OVAs & Specials ✓“, „+ 2 Filme (1/2)“
export function extraBadge(x: ExtraSummary, withSeen = true): string {
  const name = x.count > 1 ? `${x.count} ${x.plural}` : x.singular
  if (!withSeen) return `+ ${name}`
  const state = x.seen === x.count ? ' ✓' : x.seen > 0 ? ` (${x.seen}/${x.count})` : ''
  return `+ ${name}${state}`
}

// „inkl. Film „El Camino“ (gesehen)“ – für den Profiltext
export function extraText(x: ExtraSummary): string {
  const name = x.count > 1 ? `${x.count} ${x.plural}` : x.singular
  const titles = x.titles.length ? ` ${compactTitles(x.titles)}` : ''
  const state =
    x.seen === x.count
      ? x.count > 1 ? ' (alle gesehen)' : ' (gesehen)'
      : x.seen > 0
        ? ` (${x.seen} gesehen)`
        : ' (noch nicht gesehen)'
  return `inkl. ${name}${titles}${state}`
}

// Reihenfolge: Staffel, dann Folgennummer. Specials ohne Nummer stehen nach
// Sendedatum zwischen den Folgen, selbst zugeordnete Extras am Staffelende.
export function sortEpisodes(eps: Episode[]): Episode[] {
  const key = new Map<Episode, number>()
  for (const e of eps) {
    if (e.number != null) key.set(e, e.number)
    else if (e.extraWorkId) key.set(e, 100000 + (e.extraOrder ?? 0))
    else if (e.airdate) {
      const before = eps.filter(
        (n) => n.season === e.season && n.number != null && n.airdate && n.airdate <= e.airdate!,
      )
      key.set(e, before.length ? Math.max(...before.map((n) => n.number!)) + 0.5 : -1)
    } else key.set(e, 99999)
  }
  // Aufgeteilte OVAs bleiben zusammen (Teil 1, 2, 3) und kommen in der
  // Reihenfolge ihres ersten Erscheinens; sonst wie hinzugefügt
  const groupDate = new Map<string, string>()
  const firstIdx = new Map<string, number>()
  eps.forEach((e, i) => {
    if (!e.extraWorkId) return
    if (!firstIdx.has(e.extraWorkId)) firstIdx.set(e.extraWorkId, i)
    const g = groupDate.get(e.extraWorkId)
    if (e.airdate && (!g || e.airdate < g)) groupDate.set(e.extraWorkId, e.airdate)
  })
  const extraCmp = (a: Episode, b: Episode): number => {
    if (!a.extraWorkId || !b.extraWorkId) return 0
    if (a.extraWorkId === b.extraWorkId) return (a.extraPart ?? 0) - (b.extraPart ?? 0)
    return (
      (groupDate.get(a.extraWorkId) ?? '9999').localeCompare(groupDate.get(b.extraWorkId) ?? '9999') ||
      firstIdx.get(a.extraWorkId)! - firstIdx.get(b.extraWorkId)!
    )
  }
  return [...eps].sort(
    (a, b) =>
      a.season - b.season ||
      key.get(a)! - key.get(b)! ||
      extraCmp(a, b) ||
      (a.airdate ?? '').localeCompare(b.airdate ?? ''),
  )
}

// Lesbare Kurzform des Umfangs: „Staffel 1–2“, „Staffel 1, 3“ – oder
// undefined, wenn alle Staffeln dazugehören.
export function scopeLabel(work: Work, entry?: LibraryEntry): string | undefined {
  const scope = entry?.seasonScope
  if (!scope?.length || !work.episodes?.length) return undefined
  // Nur erschienene Staffeln zählen: Wer alles Erschienene im Umfang hat,
  // hat keinen eingeschränkten Umfang (angekündigte Staffeln kommen dazu)
  const released = releasedSeasons(work)
  if (released.every((s) => scope.includes(s))) return undefined
  return seasonRangeLabel(scope.filter((s) => released.includes(s)))
}

// [1, 2, 3, 5] → „Staffel 1–3, 5“
export function seasonRangeLabel(seasons: number[]): string {
  const sorted = [...new Set(seasons)].sort((a, b) => a - b)
  if (!sorted.length) return ''
  const ranges: string[] = []
  let start = sorted[0]!
  let prev = start
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i]
    if (cur !== undefined && cur === prev + 1) {
      prev = cur
      continue
    }
    ranges.push(start === prev ? `${start}` : `${start}–${prev}`)
    if (cur !== undefined) {
      start = cur
      prev = cur
    }
  }
  return `Staffel ${ranges.join(', ')}`
}

// Nächste ungesehene Episode innerhalb des persönlichen Umfangs
// „Gelegentlich“: ungefähre Menge statt genauem Fortschritt („ca. 250 Folgen“)
export function approxUnit(type: Work['type']): string {
  if (type === 'serie' || type === 'anime') return 'Folgen'
  if (type === 'spiel' || type === 'visualnovel') return 'Stunden'
  if (type === 'film') return 'Filme'
  return type === 'buch' ? 'Seiten' : 'Kapitel'
}
export const approxText = (work: Work, entry: LibraryEntry) =>
  entry.approxSeen ? `ca. ${entry.approxSeen} ${approxUnit(work.type)}` : undefined

export function nextEpisode(work: Work, entry: LibraryEntry): Episode | undefined {
  // Kreuz und quer geschaut – es gibt keine „nächste Folge“
  if (entry.status === 'gelegentlich') return undefined
  const eps = progressEpisodes(work, entry)
  if (!eps.length) return undefined
  const seen = new Set(entry.episodesSeen)
  return sortEpisodes(eps).find((e) => !seen.has(e.id))
}

const EXTRA_LABEL = { film: 'Film', ova: 'OVA', special: 'Special' } as const

export function episodeLabel(e: Episode): string {
  // Aufgeteilte OVA: „OVA 2/3“
  if (e.extraKind && e.extraParts) return `${EXTRA_LABEL[e.extraKind]} ${e.extraPart}/${e.extraParts}`
  if (e.extraKind) return EXTRA_LABEL[e.extraKind]
  const season = `S${String(e.season).padStart(2, '0')}`
  if (e.number == null) return `${season} Special`
  return `${season}E${String(e.number).padStart(2, '0')}`
}

// "Voraussichtlich vollständig ab …" je Staffel (Konzept S. 4):
// berechneter Termin, klar von bestätigtem Finale unterscheidbar.
export interface SeasonSummary {
  season: number
  episodes: Episode[]
  aired: number
  total: number
  lastAirdate?: string
  complete: boolean // alle bekannten Folgen erschienen
  expectedComplete?: string // letztes bekanntes Datum (berechnet)
  open: boolean // Abschluss offen (unbekannte Termine)
}

export function seasonSummaries(work: Work): SeasonSummary[] {
  if (!work.episodes?.length) return []
  const bySeason = new Map<number, Episode[]>()
  for (const e of work.episodes) {
    const list = bySeason.get(e.season) ?? []
    list.push(e)
    bySeason.set(e.season, list)
  }
  const today = todayISO()
  return [...bySeason.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([season, eps]) => {
      const sorted = sortEpisodes(eps)
      // Termine und „vollständig“ nur nach regulären Folgen beurteilen
      const regular = sorted.filter((e) => e.number != null)
      const withDate = regular.filter((e) => e.airdate)
      const aired = withDate.filter((e) => e.airdate! <= today).length
      const lastAirdate = withDate.length
        ? withDate.map((e) => e.airdate!).sort().at(-1)
        : undefined
      const allDated = withDate.length === regular.length && regular.length > 0
      const complete = allDated && aired === regular.length
      return {
        season,
        episodes: sorted,
        aired,
        total: sorted.length,
        lastAirdate,
        complete,
        expectedComplete: !complete && allDated ? lastAirdate : undefined,
        open: !allDated,
      }
    })
}

// Neue Episodenliste aus der Quelle übernehmen, selbst zugeordnete Extras
// (Filme, OVAs) dabei behalten
export function withExtras(next: Episode[], previous?: Episode[]): Episode[] {
  const extras = (previous ?? []).filter((e) => e.extraWorkId && !next.some((n) => n.id === e.id))
  return extras.length ? [...next, ...extras] : next
}

// Geschätzte Zeit (immer als Schätzung kennzeichnen, Konzept S. 3)
export function estimatedMinutes(work: Work, entry: LibraryEntry): number {
  if (work.episodes?.length) {
    const seen = new Set(entry.episodesSeen)
    return work.episodes
      .filter((e) => seen.has(e.id))
      .reduce((sum, e) => sum + (e.runtime ?? work.avgRuntime ?? 0), 0)
  }
  return 0
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

export function download(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime + ';charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

// Einfache Titel-Normalisierung für Dublettenerkennung & Import-Matching
export function normTitle(t: string): string {
  return t
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// ─── Titel in Deutsch / Englisch ─────────────────────────────────────────

// TMDB-Schlüssel für die Titel-Abfrage („movie_18240“, „tv_71446“,
// „collection_263“). Eigene Reihen und Teilauswahlen haben keinen.
export function tmdbTitleKey(w: Work): string | null {
  if (w.external.source !== 'tmdb') return null
  const id = w.external.id ?? ''
  return /^(movie|tv|collection)_\d+$/.test(id) ? id : null
}

// „Fault: London Collection“ → „Fault: London Filmreihe“
export function collectionTitle(name: string): string {
  return name.replace(/\s+Collection$/i, ' Filmreihe').trim()
}

// Weitere Titel zusammenführen – ohne Dubletten und ohne den angezeigten
export function mergeAltTitles(list: (string | undefined)[], shown: string): string[] | undefined {
  const seen = new Set([normTitle(shown)])
  const out: string[] = []
  for (const t of list) {
    if (!t?.trim()) continue
    const k = normTitle(t)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(t)
  }
  return out.length ? out : undefined
}

// Bevorzugte Sprache anwenden – ein selbst gewählter Titel bleibt, wie er ist
export function withPreferredTitle(w: Work, lang?: 'de' | 'en'): Work {
  if (w.titleChosen || !lang) return w
  const want = lang === 'en' ? w.titleEn : w.titleDe
  if (!want || want === w.title) return w
  return { ...w, title: want, altTitles: mergeAltTitles([w.title, ...(w.altTitles ?? [])], want) }
}

// Mögliche Titel für die Auswahl auf der Werkseite (mit Sprachkennung)
export function titleOptions(w: Work): { title: string; lang?: 'DE' | 'EN' }[] {
  // Schriften, die man hier kaum wählen würde (Japanisch, Koreanisch, Kyrillisch …)
  const foreignScript = /[Ѐ-ӿ֐-ۿ぀-ヿ㐀-鿿가-힯]/
  const out: { title: string; lang?: 'DE' | 'EN' }[] = []
  const add = (t?: string) => {
    if (!t?.trim() || foreignScript.test(t)) return
    if (out.some((o) => normTitle(o.title) === normTitle(t))) return
    const lang =
      w.titleDe && normTitle(t) === normTitle(w.titleDe) && !(w.titleEn && normTitle(w.titleEn) === normTitle(t))
        ? 'DE'
        : w.titleEn && normTitle(t) === normTitle(w.titleEn) && !(w.titleDe && normTitle(w.titleDe) === normTitle(t))
          ? 'EN'
          : undefined
    out.push({ title: t, lang })
  }
  // Feste Reihenfolge (Deutsch, Englisch, dann weitere), damit nichts springt
  add(w.titleDe)
  add(w.titleEn)
  add(w.title)
  for (const t of w.altTitles ?? []) add(t)
  return out.slice(0, 5)
}

export function initials(title: string): string {
  return title
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(the|der|die|das|a|an)$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}

// Deterministische Farbe aus einem String (für Platzhalter-Cover)
export function hueFromString(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360
  return h
}

// In die Zwischenablage kopieren – mit Ausweichweg für Browser, die den
// modernen Zugriff verweigern.
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      return ok
    } catch {
      return false
    }
  }
}

// window.prompt ist nicht überall verfügbar (z. B. eingebettete Ansichten)
export function safePrompt(message: string, value = ''): string | null {
  try {
    return window.prompt(message, value)
  } catch {
    return null
  }
}

// Bewertung 1–10 in halben Schritten, deutsch formatiert („8,5“)
export function formatRating(r?: number | null): string {
  if (r == null) return '–'
  return r.toLocaleString('de-DE', { maximumFractionDigits: 1 })
}

// ─── Eigener Wartegrund & Vorhaben ────────────────────────────────────────

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

// „2026-07“ → „Juli 2026“ (kurz: „Jul. 2026“)
export function formatMonth(ym?: string, short = false): string {
  const m = ym?.match(/^(\d{4})-(\d{2})/)
  if (!m) return ''
  const name = MONTHS[Number(m[2]) - 1] ?? ''
  return `${short && name.length > 4 ? `${name.slice(0, 3)}.` : name} ${m[1]}`
}

// Termin des Wartens schon vorbei? („sollte inzwischen da sein“)
export function waitOverdue(entry: Pick<LibraryEntry, 'waitUntil'>): boolean {
  return !!entry.waitUntil && entry.waitUntil < todayISO().slice(0, 7)
}

// „Staffel 2 angekündigt · erscheint voraussichtlich Juli 2026“
export function waitText(entry: Pick<LibraryEntry, 'waitReason' | 'waitUntil'>): string | undefined {
  if (!entry.waitReason) return undefined
  if (!entry.waitUntil) return entry.waitReason
  return waitOverdue(entry)
    ? `${entry.waitReason} · sollte seit ${formatMonth(entry.waitUntil)} da sein`
    : `${entry.waitReason} · erscheint voraussichtlich ${formatMonth(entry.waitUntil)}`
}

// Wartet man gerade auf etwas? Eigener Wartegrund (z. B. „Warten auf
// Abschlussfilm“) – oder alles Erschienene gesehen und eine neue Staffel ist
// angekündigt bzw. ein vorgemerktes Extra noch nicht verfügbar. Gemeinsam für
// Start („Warten auf neue Inhalte“), Filter „Warten“ und den Abschnitt in der Bibliothek.
export function waitingReason(work: Work | undefined, entry: LibraryEntry): string | undefined {
  if (entry.waitReason) return waitText(entry)
  if (!work || entry.status === 'abgebrochen' || entry.status === 'gelegentlich' || (entry.seasonScope?.length && entry.scopeRest === 'ausgelassen')) return undefined
  if (nextEpisode(work, entry)) return undefined
  const reasons = [
    announcementLabel(announcedSeasons(work)),
    ...pendingExtras(work, entry).map((x) => `„${x.name}“ – noch nicht verfügbar`),
  ].filter(Boolean)
  return reasons.length ? reasons.join(' · ') : undefined
}

// Kurzfassung für Kacheln
// Routen in einer Zeile: „Fate ✓ · Unlimited Blade Works als Nächstes · Heaven's Feel offen“
export function routesSummary(routes: RouteItem[] | undefined): string | undefined {
  if (!routes?.length) return undefined
  const next = routes.find((r) => !r.done)
  return routes
    .map((r) => (r.done ? `${r.name} ✓` : r === next ? `${r.name} als Nächstes` : `${r.name} offen`))
    .join(' · ')
}

// „Bände“ → „Band“, „Seiten“ → „Seite“ … (für „Band 3 von 10“, „+1 Band“)
export function unitSingular(label: string | undefined): string {
  const map: Record<string, string> = { Bände: 'Band', Seiten: 'Seite', Kapitel: 'Kapitel', Teile: 'Teil', Routen: 'Route', Folgen: 'Folge', Episoden: 'Episode' }
  return label ? map[label] ?? label : 'Teil'
}

export function shortText(t: string, max = 28): string {
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

// ─── Geplante Teile: Staffeln, Filme/Bücher einer Reihe, Vorhaben ─────────

// Staffel komplett gesehen? (reguläre, schon erschienene Folgen)
export function seasonDone(work: Work, entry: LibraryEntry, season: number): boolean {
  const today = todayISO()
  const eps = (work.episodes ?? []).filter(
    (e) => e.season === season && e.number != null && !e.extraWorkId && isReleased(e, work, today),
  )
  if (!eps.length) return false
  const seen = new Set(entry.episodesSeen)
  return eps.every((e) => seen.has(e.id))
}

// Geplante Staffeln, die noch offen sind – komplett gesehene fallen von selbst raus
export function openPlannedSeasons(work: Work, entry: LibraryEntry): number[] {
  return [...new Set(entry.plannedSeasons ?? [])]
    .filter((s) => inScope(work, entry, s) && !seasonDone(work, entry, s))
    .sort((a, b) => a - b)
}

// Geplante Extras, die noch dranhängen und noch nicht komplett gesehen sind
export function openPlannedExtras(work: Work, entry: LibraryEntry): string[] {
  if (!entry.plannedExtras?.length) return []
  const seen = new Set(entry.episodesSeen)
  return [...new Set(entry.plannedExtras)].filter((id) => {
    const rows = (work.episodes ?? []).filter((e) => e.extraWorkId === id)
    return rows.length > 0 && !rows.every((e) => seen.has(e.id))
  })
}

function planVerb(type?: Work['type']): string {
  if (type === 'spiel') return 'spielen'
  if (type === 'film' || type === 'serie' || type === 'anime') return 'schauen'
  return 'lesen'
}

const BOOKISH = ['buch', 'manga', 'lightnovel', 'webnovel', 'comic']

export interface PlannedPart {
  kind: 'vorhaben' | 'staffel' | 'umfang' | 'teil' | 'extra'
  badge: string // Kachel: „Staffel 4 geplant“, „„Dune: Part Three“ geplant“
  text: string // ausformuliert: „will noch Staffel 4 schauen“
}

// Was in einem Werk noch geplant ist, auch wenn das Werk selbst einen anderen
// Status hat: eigenes Vorhaben, einzelne Staffeln, der Rest außerhalb des
// Umfangs („will ich noch schauen“) und geplante Filme/Bücher/Spiele der Reihe
export function plannedParts(
  work: Work,
  entry: LibraryEntry,
  entries: Record<string, LibraryEntry>,
  works: Record<string, Work>,
): PlannedPart[] {
  const out: PlannedPart[] = []
  if (entry.planNote) out.push({ kind: 'vorhaben', badge: `Vorhaben: ${shortText(entry.planNote, 24)}`, text: entry.planNote })
  const seasons = openPlannedSeasons(work, entry)
  if (seasons.length) {
    const label = seasonRangeLabel(seasons)
    out.push({ kind: 'staffel', badge: `${label} geplant`, text: `will noch ${label} ${planVerb(work.type)}` })
  }
  // Angehängte Extras (Film, OVA, eingehängte Serie), die man noch schauen will
  const extras = openPlannedExtras(work, entry).map((id) => {
    const ep = work.episodes!.find((e) => e.extraWorkId === id)!
    return works[id]?.title ?? ep.extraTitle ?? ep.name
  })
  if (extras.length) {
    const titles = extras.map((t) => `„${t}“`)
    out.push({
      kind: 'extra',
      // „The Terminal List: Dark Wolf“ unter The Terminal List → „Dark Wolf“
      badge: extras.length === 1 ? `„${shortText(shortTitles([work.title, extras[0]!])[1]!, 22)}“ geplant` : `${extras.length} Extras geplant`,
      text: `will noch ${titles.length > 1 ? `${titles.slice(0, -1).join(', ')} und ${titles[titles.length - 1]}` : titles[0]} ${planVerb(work.type)}`,
    })
  }
  const scope = scopeInfo(work, entry)
  if (scope?.intent === 'geplant' && scope.restBadge) out.push({ kind: 'umfang', badge: scope.restBadge, text: scope.text })
  const subs = Object.values(entries)
    .filter((e) => e.parentWorkId === work.id && e.status === 'geplant' && works[e.workId])
    .sort((a, b) => (a.subOrder ?? 0) - (b.subOrder ?? 0))
    .map((e) => works[e.workId]!)
  if (subs.length) {
    const all = (pred: (w: Work) => boolean) => subs.every(pred)
    const many = all((w) => w.type === 'film')
      ? 'Filme'
      : all((w) => BOOKISH.includes(w.type))
        ? 'Bücher'
        : all((w) => w.type === 'spiel')
          ? 'Spiele'
          : 'Teile'
    const titles = subs.map((w) => `„${w.title}“`)
    out.push({
      kind: 'teil',
      badge: subs.length === 1 ? `„${shortText(subs[0]!.title, 22)}“ geplant` : `${subs.length} ${many} geplant`,
      text: `will noch ${titles.length > 1 ? `${titles.slice(0, -1).join(', ')} und ${titles[titles.length - 1]}` : titles[0]} ${planVerb(subs[0]!.type)}`,
    })
  }
  return out
}

// Vorschläge für den Wartegrund je nach Art des Werks
export function waitPresets(work: Work): string[] {
  const seasons = [...new Set((work.episodes ?? []).filter((e) => e.number != null).map((e) => e.season))]
  const next = (seasons.length ? Math.max(...seasons) : 1) + 1
  switch (work.type) {
    case 'anime':
    case 'serie':
      return [`Staffel ${next} angekündigt`, 'Neue Folgen angekündigt', 'Film angekündigt']
    case 'film':
      return ['Fortsetzung angekündigt']
    case 'spiel':
      return ['Fortsetzung angekündigt', 'DLC angekündigt', 'Erscheint noch']
    default:
      return ['Nächster Band angekündigt', 'Deutsche Ausgabe angekündigt']
  }
}

// ─── Einzelbewertungen: Staffeln, OVAs & Filme innerhalb einer Serie ─────

// Zugeordnete Extras einer Serie – je Werk einmal (aufgeteilte OVAs zählen als eine)
export function extraUnits(work: Work): { id: string; title: string; kind?: Episode['extraKind']; season: number }[] {
  const out = new Map<string, { id: string; title: string; kind?: Episode['extraKind']; season: number }>()
  for (const e of work.episodes ?? []) {
    if (!e.extraWorkId || out.has(e.extraWorkId)) continue
    out.set(e.extraWorkId, { id: e.extraWorkId, title: e.extraTitle ?? e.name, kind: e.extraKind, season: e.season })
  }
  return [...out.values()].sort((a, b) => a.season - b.season)
}

export interface DetailRating {
  key: string
  label: string
  rating: number
  kind: 'season' | 'extra'
}

const KIND_SHORT: Record<string, string> = { film: 'Film', ova: 'OVA', special: 'Special' }

export function detailRatings(work: Work, entry: LibraryEntry): DetailRating[] {
  const out: DetailRating[] = []
  const seasons = Object.entries(entry.seasonRatings ?? {})
    .map(([k, v]) => [Number(k), v] as const)
    .sort((a, b) => a[0] - b[0])
  for (const [n, v] of seasons) out.push({ key: `s${n}`, label: `Staffel ${n}`, rating: v, kind: 'season' })
  const units = new Map(extraUnits(work).map((u) => [u.id, u]))
  for (const [id, v] of Object.entries(entry.extraRatings ?? {})) {
    const u = units.get(id)
    if (!u) continue
    out.push({ key: `x${id}`, label: `${KIND_SHORT[u.kind ?? 'special'] ?? 'Extra'} „${u.title}“`, rating: v, kind: 'extra' })
  }
  return out
}

// „Staffel 1: 9/10, Staffel 2: 8,5/10 · OVA „No Regrets“: 8/10“
export function detailRatingsText(work: Work, entry: LibraryEntry): string | undefined {
  const list = detailRatings(work, entry)
  if (!list.length) return undefined
  const part = (k: DetailRating['kind']) =>
    list
      .filter((d) => d.kind === k)
      .map((d) => `${d.label}: ${formatRating(d.rating)}/10`)
      .join(', ')
  return [part('season'), part('extra')].filter(Boolean).join(' · ')
}

// Durchschnitt der Staffel-Bewertungen (für „Ø Staffeln 8,5“)
export function seasonAverage(entry: LibraryEntry): number | undefined {
  const v = Object.values(entry.seasonRatings ?? {})
  if (!v.length) return undefined
  return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 2) / 2
}

// Durchschnitt der Einzelbewertungen: Staffeln (Serie/Anime) bzw. Filme/Teile
// einer Reihe. Auf eine Nachkommastelle („8,9“).
export function autoRating(
  work: Work,
  entry: LibraryEntry,
  entries: Record<string, LibraryEntry>,
): { value?: number; count: number; what: string } {
  let values: number[] = []
  let what = 'Staffeln'
  if (work.isCollection) {
    values = Object.values(entries)
      .filter((e) => e.parentWorkId === work.id && (e.subGroup ?? '') === PARTS_GROUP && e.rating != null)
      .map((e) => e.rating!)
    what = work.type === 'spiel' || READ_SERIES_TYPES.includes(work.type) ? 'Teilen' : work.type === 'buch' ? 'Büchern' : 'Filmen'
  } else {
    values = Object.values(entry.seasonRatings ?? {})
  }
  if (!values.length) return { count: 0, what }
  const avg = values.reduce((a, b) => a + b, 0) / values.length
  return { value: Math.round(avg * 10) / 10, count: values.length, what }
}

// Kann für dieses Werk ein Durchschnitt gebildet werden?
export function canAutoRate(work: Work): boolean {
  if (work.isCollection) return true
  if (work.type !== 'serie' && work.type !== 'anime') return false
  return new Set((work.episodes ?? []).filter((e) => !e.extraWorkId).map((e) => e.season)).size >= 2
}

// Kategorie, unter der ein Werk in DEINER Bibliothek steht (eigene Wahl oder Art des Werks)
export function shelfType(work: Work, entry?: Pick<LibraryEntry, 'category'>): Work['type'] {
  return entry?.category ?? work.type
}
