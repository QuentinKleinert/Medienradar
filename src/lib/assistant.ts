// KI-Assistent zum Eintragen per Satz: „Oppenheimer gesehen, 8,5“, „Attack on
// Titan Staffel 4 gibt eine 9“, „Elden Ring auf geplant“. Die KI (Groq über den
// Server) versteht den Satz und liefert Aktionen als JSON; die App sucht das
// Werk in den echten Quellen bzw. in deiner Bibliothek und zeigt dir alles zum
// Bestätigen – eingetragen wird erst nach deinem Klick.

import { chat, parseJson, type ChatMessage } from './ai'
import { fetchTmdbCollection, searchTmdbCollections, type TmdbCollection } from './api/tmdb'
import { importFilmCollection } from './collections'
import { lookupBest, mapAiType, titleKey } from './lookup'
import { importWork } from './search'
import { expandWorkToSeries } from './series'
import { useStore } from './store'
import type { EntryStatus, LibraryEntry, MediaType, Work } from './types'
import { MEDIA_TYPE_LABEL, STATUS_LABEL } from './types'
import { formatDate, formatRating, isReleased, normTitle, progressEpisodes, todayISO } from './utils'

export interface AssistantAction {
  op: 'add' | 'update'
  title: string
  type?: MediaType
  year?: number
  status?: EntryStatus
  rating?: number
  review?: string
  startDate?: string
  endDate?: string
  favorite?: boolean
  seenSeasons?: number[]
  seasonRatings?: Record<string, number>
  waitReason?: string
  planNote?: string
  tags?: string[]
  progress?: number // Seite / Kapitel / Band
  series?: boolean // ganze Filmreihe („alle John-Wick-Filme“)
}

export interface AssistantTurn {
  reply: string
  actions: AssistantAction[]
}

const STATUSES: EntryStatus[] = ['geplant', 'aktiv', 'pausiert', 'abgeschlossen', 'gelegentlich', 'abgebrochen']
const TYPES: MediaType[] = ['film', 'serie', 'anime', 'spiel', 'visualnovel', 'buch', 'manga', 'lightnovel', 'webnovel', 'comic']

// Bewertung 1–10 in halben Schritten („8,5“ → 8.5)
function cleanRating(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : typeof v === 'number' ? v : NaN
  if (!Number.isFinite(n)) return undefined
  return Math.min(10, Math.max(1, Math.round(n * 2) / 2))
}

const cleanDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined)
const cleanText = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

function cleanAction(raw: Record<string, unknown>): AssistantAction | null {
  const title = cleanText(raw.title, 160)
  if (!title) return null
  const op = raw.op === 'update' ? 'update' : 'add'
  const status = STATUSES.includes(raw.status as EntryStatus) ? (raw.status as EntryStatus) : undefined
  const type = TYPES.includes(raw.type as MediaType) ? (raw.type as MediaType) : typeof raw.type === 'string' ? mapAiType(raw.type) : undefined
  const seasonRatings: Record<string, number> = {}
  if (raw.seasonRatings && typeof raw.seasonRatings === 'object') {
    for (const [k, v] of Object.entries(raw.seasonRatings as Record<string, unknown>)) {
      const r = cleanRating(v)
      if (r != null && /^\d{1,2}$/.test(k)) seasonRatings[k] = r
    }
  }
  const seasons = Array.isArray(raw.seenSeasons)
    ? (raw.seenSeasons as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 100)
    : []
  const year = Number(raw.year)
  const progress = Number(raw.progress)
  return {
    op,
    title,
    type,
    year: Number.isInteger(year) && year > 1800 && year < 2100 ? year : undefined,
    status,
    rating: raw.rating == null ? undefined : cleanRating(raw.rating),
    review: cleanText(raw.review, 3000),
    startDate: cleanDate(raw.startDate),
    endDate: cleanDate(raw.endDate),
    favorite: typeof raw.favorite === 'boolean' ? raw.favorite : undefined,
    seenSeasons: seasons.length ? seasons : undefined,
    seasonRatings: Object.keys(seasonRatings).length ? seasonRatings : undefined,
    waitReason: cleanText(raw.waitReason, 200),
    planNote: cleanText(raw.planNote, 300),
    tags: Array.isArray(raw.tags) ? (raw.tags as unknown[]).filter((t): t is string => typeof t === 'string').slice(0, 8) : undefined,
    progress: raw.progress != null && Number.isFinite(progress) && progress >= 0 ? Math.round(progress) : undefined,
    series: raw.series === true || undefined,
  }
}

// Kurzfassung der Bibliothek für die KI (nur Titel, Art, Status, Bewertung)
function libraryContext(max: number): string {
  const { entries, works } = useStore.getState()
  const list = Object.values(entries)
    .filter((e) => works[e.workId] && !e.parentWorkId)
    .sort((a, b) => (b.lastActivity ?? b.addedAt).localeCompare(a.lastActivity ?? a.addedAt))
    .slice(0, max)
  if (!list.length) return '(Bibliothek ist leer)'
  return list
    .map((e) => {
      const w = works[e.workId]!
      return `${w.title}${w.year ? ` (${w.year})` : ''} | ${MEDIA_TYPE_LABEL[w.type]} | ${STATUS_LABEL[e.status]}${e.rating != null ? ` | ${formatRating(e.rating)}/10` : ''}`
    })
    .join('\n')
}

// `long` = Abschnitt einer langen Liste: ohne Bibliothek (spart Platz für die
// Antwort; ob etwas schon da ist, prüft die App ohnehin selbst)
function systemPrompt(long: boolean): string {
  return [
    'Du bist der Assistent der Medien-Tracking-App „Medienradar“. Der Nutzer erzählt dir auf Deutsch, was er gesehen, gelesen oder gespielt hat oder vorhat, und du trägst es für ihn ein. Du kannst auch kurze Fragen zu seiner Bibliothek beantworten.',
    `Heute ist ${todayISO()}.`,
    'Antworte AUSSCHLIESSLICH mit einem JSON-Objekt: {"reply": "kurze, freundliche Antwort auf Deutsch (1 Satz)", "actions": [ ... ]}.',
    'Eine Aktion: {"op": "add" oder "update", "title": "offizieller Titel", "type": "film|serie|anime|spiel|visualnovel|buch|manga|lightnovel|webnovel|comic"} – dazu NUR die Felder, die der Nutzer genannt hat (alle anderen weglassen, kein null): "year": Erscheinungsjahr, "status": "geplant|aktiv|pausiert|abgeschlossen|gelegentlich|abgebrochen", "rating": Zahl 1–10 in halben Schritten, "review": eigene Meinung, "startDate"/"endDate": "JJJJ-MM-TT", "favorite": true, "seenSeasons": [Staffelnummern], "seasonRatings": {"Staffelnummer": Bewertung}, "waitReason": Text, "planNote": Text, "tags": [..], "progress": Seite/Kapitel/Band, "series": true.',
    'Regeln:',
    '- "add" für Neues, "update" für Werke aus der Bibliothek unten (Titel genau wie dort).',
    '- Gesehen/gelesen/gespielt/durch/fertig = "abgeschlossen"; schaue/lese/spiele gerade = "aktiv"; will ich noch/merken = "geplant"; abgebrochen/aufgehört = "abgebrochen"; nur einzelne Folgen/teilweise/ab und zu/weiß nicht mehr welche Folgen = "gelegentlich"; Pause = "pausiert".',
    '- Sagt der Nutzer am Anfang oder Ende etwas für alle („ich habe gesehen: …“, „die alle geplant“), gilt der Status für jedes Werk der Aufzählung.',
    '- „8,5“ oder „8.5 von 10“ → rating 8.5. „4 von 5 Sternen“ → 8. Eine Zahl direkt nach einem Titel ist nur dann eine Bewertung, wenn sie nicht zum Titel gehört („Rocky 3“ ist ein Titel).',
    '- Ganze Filmreihe („alle John-Wick-Filme“, „die Harry-Potter-Reihe“): EINE Aktion mit "series": true, "type": "film", "title": Name der Reihe. Nur einzelne Teile genannt („Rocky 1 und 2“): je Teil eine Aktion mit dem offiziellen Titel („Harry Potter 1“ → „Harry Potter und der Stein der Weisen“).',
    '- Die Nachricht kann diktiert sein: Titel können falsch geschrieben oder eingedeutscht sein („Interstella“, „Attack on Teiten“). Schreib den richtigen offiziellen Titel. Satzzeichen können fehlen – trenne die Titel sinnvoll. Füllwörter („ähm“, „dann noch“) ignorieren.',
    '- JEDES genannte Werk bekommt eine Aktion, auch bei langen Listen. Nichts auslassen, nichts erfinden, nichts doppelt.',
    '- „heute“, „gestern“ usw. in Datumsangaben umrechnen.',
    '- Nennt der Nutzer ein Jahr, ein Remake oder eine Fassung, "year" setzen. Ist wirklich unklar, welches Werk gemeint ist, frag in "reply" nach.',
    '- Bei reinen Fragen: Antwort in "reply", "actions": [].',
    '- Schreib in "reply" nicht „eingetragen“ – das macht die App. Besser z. B. „Ich habe drei Filme erkannt.“',
    '- Keine Spoiler.',
    ...(long
      ? []
      : ['', 'Bibliothek des Nutzers (zuletzt genutzt zuerst; Titel | Art | Status | Bewertung):', libraryContext(90)]),
  ].join('\n')
}

// Lange Nachrichten (diktierte Listen) an Satz-, Komma- oder Wortgrenzen teilen
const PART = 650
export function splitText(text: string): string[] {
  const t = text.trim()
  if (t.length <= PART * 1.4) return [t]
  const parts: string[] = []
  let rest = t
  while (rest.length > PART * 1.25) {
    const win = rest.slice(0, PART)
    const cut = Math.max(win.lastIndexOf('\n'), win.lastIndexOf('. '), win.lastIndexOf(', '), win.lastIndexOf('; '))
    const at = cut > PART * 0.45 ? cut + 1 : win.lastIndexOf(' ') > 0 ? win.lastIndexOf(' ') : PART
    parts.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) parts.push(rest)
  return parts
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface AskResult {
  turn?: AssistantTurn
  error?: string
  needsLogin?: boolean
  rest?: string // was wegen eines Fehlers nicht mehr ausgewertet wurde
}

export async function askAssistant(
  history: { role: 'user' | 'assistant'; content: string }[],
  text: string,
  onPart?: (done: number, total: number) => void,
): Promise<AskResult> {
  const parts = splitText(text.slice(0, 20000))
  const long = parts.length > 1
  const actions: AssistantAction[] = []
  let reply = ''
  for (let i = 0; i < parts.length; i++) {
    if (long) onPart?.(i, parts.length)
    const content =
      i === 0
        ? parts[i]!
        : `(Fortsetzung derselben Nachricht. So fing sie an – nur für den Zusammenhang, NICHT noch einmal eintragen: „${parts[0]!.slice(0, 160)} …“)\n\n${parts[i]!}`
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt(long) },
      ...(long ? [] : history.slice(-6)),
      { role: 'user', content },
    ]
    const ask = () => chat(messages, { wantJson: true, maxTokens: long ? 2400 : 1800, temperature: 0.1 })
    let r = await ask()
    // Groq erlaubt im Gratis-Tarif nur eine begrenzte Menge pro Minute → warten
    for (let n = 0; n < 3 && r.error && /ausgelastet|kontingent|rate limit|too large/i.test(r.error); n++) {
      await wait(20000)
      r = await ask()
    }
    const parsed = r.error ? null : parseJson<{ reply?: unknown; actions?: unknown }>(r.data ?? '')
    if (!parsed) {
      const error = r.error ?? 'Die KI hat unverständlich geantwortet – bitte noch einmal anders formulieren.'
      if (!actions.length) return { error, needsLogin: r.needsLogin }
      return { turn: { reply: `${actions.length} Werke erkannt, dann gab es ein Problem: ${error}`, actions }, rest: parts.slice(i).join(' ') }
    }
    if (typeof parsed.reply === 'string' && !reply) reply = parsed.reply
    for (const raw of Array.isArray(parsed.actions) ? parsed.actions : []) {
      if (!raw || typeof raw !== 'object') continue
      const a = cleanAction(raw as Record<string, unknown>)
      if (!a) continue
      // Am Übergang zweier Abschnitte doppelt genannt?
      const same = actions.find((x) => normTitle(x.title) === normTitle(a.title) && x.type === a.type && x.year === a.year)
      if (same) Object.assign(same, Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)))
      else if (actions.length < 300) actions.push(a)
    }
  }
  if (long) reply = `Ich habe ${actions.length} ${actions.length === 1 ? 'Werk' : 'Werke'} erkannt.`
  return { turn: { reply, actions } }
}

// ─── Werk finden ──────────────────────────────────────────────────────────

const keysOf = (w: Work) =>
  [w.title, w.titleDe, w.titleEn, ...(w.altTitles ?? [])].filter((t): t is string => !!t).map(normTitle)

// Werk in der eigenen Bibliothek (auch Teile einer Reihe) nach Titel finden
export function findInLibrary(title: string, type?: MediaType, year?: number): { id: string; exact: boolean } | undefined {
  const { entries, works } = useStore.getState()
  const want = normTitle(title)
  const sameType = (w: Work) => !type || w.type === type || (type === 'anime' && w.type === 'serie') || (type === 'serie' && w.type === 'anime')
  const sameYear = (w: Work) => !year || !w.year || Math.abs(w.year - year) <= 1
  const list = Object.values(entries)
    .map((e) => works[e.workId])
    .filter((w): w is Work => !!w && sameType(w) && sameYear(w))
  const exact = list.filter((w) => keysOf(w).includes(want))
  if (exact.length) return { id: exact[0]!.id, exact: exact.length === 1 }
  // „Frieren“ ↔ „Frieren: Beyond Journey's End“: nur eindeutige Teiltreffer, und
  // bei Filmen gar nicht („Matrix“ ist nicht „Matrix Reloaded“)
  if (type === 'film' || type === 'spiel' || type === 'buch') return undefined
  const loose = list.filter((w) => keysOf(w).some((k) => k.length >= 4 && (k.startsWith(`${want} `) || want.startsWith(`${k} `))))
  return loose.length === 1 ? { id: loose[0]!.id, exact: false } : undefined
}

export interface ResolvedAction {
  action: AssistantAction
  // add: gefundenes Werk aus den Quellen; update: Werk aus der Bibliothek
  work?: Work
  workId?: string // vorhanden, wenn schon in der Bibliothek
  collection?: TmdbCollection // ganze Filmreihe
  missing?: boolean // nicht gefunden
  offline?: boolean // … weil die Quelle nicht geantwortet hat
  sure?: boolean // eindeutig – darf ohne Nachfrage eingetragen werden
  why?: string // sonst: warum nachgefragt wird
  options?: Work[] // mehrere gleichnamige Werke zur Auswahl
}

async function resolveSeries(a: AssistantAction): Promise<ResolvedAction | null> {
  // „Herr der Ringe“ = „Der Herr der Ringe Filmreihe“
  const bare = (n: string) => n.replace(/\b(film|filme|filmreihe|collection|reihe|saga|series|trilogie)\b/gi, '').trim()
  const keyOf = (n: string) => titleKey(bare(n)).replace(/^(the|der|die|das) /, '')
  const want = keyOf(a.title)
  const hits = await searchTmdbCollections(bare(a.title) || a.title).catch(() => [])
  const hit = hits.find((h) => keyOf(h.name) === want) ?? hits.find((h) => keyOf(h.name).startsWith(want))
  if (!hit) return null
  const { works, entries } = useStore.getState()
  const own = Object.values(works).find((w) => w.external.source === 'tmdb' && w.external.id === `collection_${hit.id}` && entries[w.id])
  if (own) return { action: { ...a, op: 'update' }, workId: own.id, work: own, sure: true }
  const collection = await fetchTmdbCollection(hit.id).catch(() => null)
  if (!collection || collection.parts.length < 2) return null
  return { action: a, collection, sure: keyOf(hit.name) === want, why: 'Name der Reihe passt nicht genau' }
}

export async function resolveAction(a: AssistantAction): Promise<ResolvedAction> {
  if (a.series && (a.type ?? 'film') === 'film') {
    // Keine solche Filmreihe → lieber nachfragen als irgendeinen Film nehmen
    return (await resolveSeries(a)) ?? { action: a, missing: true }
  }
  const inLib = findInLibrary(a.title, a.type, a.year)
  if (inLib) return { action: { ...a, op: 'update' }, workId: inLib.id, work: useStore.getState().works[inLib.id], sure: inLib.exact, why: 'ist wahrscheinlich dieses Werk aus deiner Bibliothek' }
  const r = await lookupBest(a.title, a.type ?? 'film', a.year).catch(() => 'offline' as const)
  if (!r || r === 'offline') return { action: { ...a, op: 'add' }, missing: true, offline: r === 'offline' }
  // Unter anderem Titel schon da? („Selbst ist die Braut“ ↔ „The Proposal“)
  const { works, entries } = useStore.getState()
  const own = Object.values(works).find((w) => w.external.source === r.work.external.source && w.external.id === r.work.external.id && entries[w.id])
  if (own) return { action: { ...a, op: 'update' }, workId: own.id, work: own, sure: r.sure, why: r.why }
  return { action: { ...a, op: 'add' }, work: r.work, sure: r.sure, why: r.why, options: r.options.length > 1 ? r.options : undefined }
}

// Ändert die Aktion überhaupt etwas? (Schon mit diesem Stand in der Bibliothek)
export function nothingToDo(r: ResolvedAction): boolean {
  return !!r.workId && changeLines(r).length === 0
}

// Was sich ändern würde – für die Bestätigung („Status: Aktiv → Abgeschlossen“)
export function changeLines(r: ResolvedAction): string[] {
  const a = r.action
  const e = r.workId ? useStore.getState().entries[r.workId] : undefined
  const out: string[] = []
  // Bei vorhandenen Werken nur zeigen, was sich wirklich ändert
  const arrow = (label: string, from: string | undefined, to: string) => {
    if (e && from === to) return
    out.push(from ? `${label}: ${from} → ${to}` : `${label}: ${to}`)
  }
  if (a.status) arrow('Status', e ? STATUS_LABEL[e.status] : undefined, STATUS_LABEL[a.status])
  else if (!e) out.push('Status: Geplant')
  if (a.rating != null) arrow('Bewertung', e?.rating != null ? `${formatRating(e.rating)}/10` : undefined, `${formatRating(a.rating)}/10`)
  if (a.seasonRatings)
    out.push(`Staffeln: ${Object.entries(a.seasonRatings).map(([s, v]) => `S${s} ${formatRating(v)}`).join(', ')}`)
  if (a.seenSeasons) out.push(`Gesehen: Staffel ${a.seenSeasons.join(', ')}`)
  if (a.startDate) out.push(`Gestartet: ${formatDate(a.startDate)}`)
  if (a.endDate) out.push(`Abgeschlossen am: ${formatDate(a.endDate)}`)
  if (a.progress != null) out.push(`Fortschritt: ${a.progress}`)
  if (a.favorite != null && a.favorite !== !!e?.favorite) out.push(a.favorite ? 'Favorit' : 'Kein Favorit mehr')
  if (a.waitReason) out.push(`Wartet auf: ${a.waitReason}`)
  if (a.planNote) out.push(`Vorhaben: ${a.planNote}`)
  if (a.tags?.length) out.push(`Tags: ${a.tags.join(', ')}`)
  if (a.review) out.push(`Bewertungstext: „${a.review.length > 120 ? `${a.review.slice(0, 119)}…` : a.review}“`)
  return out
}

// ─── Eintragen ────────────────────────────────────────────────────────────

function patchFor(workId: string, a: AssistantAction): Partial<LibraryEntry> {
  const { entries, works } = useStore.getState()
  const e = entries[workId]!
  const w = works[workId]!
  const patch: Partial<LibraryEntry> = {}
  if (a.status) patch.status = a.status
  if (a.rating != null) {
    patch.rating = a.rating
    patch.ratingAuto = undefined // eigene Bewertung statt Durchschnitt
  }
  if (a.review) patch.review = a.review
  if (a.startDate) patch.startDate = a.startDate
  else if (a.status === 'aktiv' && !e.startDate) patch.startDate = todayISO()
  if (a.endDate) patch.endDate = a.endDate
  // Heute als Abschluss nur, wenn es gerade aktiv war – nicht bei „habe ich mal gesehen“
  else if (a.status === 'abgeschlossen' && !e.endDate && e.status === 'aktiv') patch.endDate = todayISO()
  if (a.favorite != null) patch.favorite = a.favorite
  if (a.seasonRatings) patch.seasonRatings = { ...(e.seasonRatings ?? {}), ...a.seasonRatings }
  if (a.waitReason) patch.waitReason = a.waitReason
  if (a.planNote) patch.planNote = a.planNote
  if (a.tags?.length) patch.tags = [...new Set([...e.tags, ...a.tags])]
  if (a.progress != null && w.unitLabel) patch.unitProgress = w.totalUnits ? Math.min(w.totalUnits, a.progress) : a.progress
  // Abgeschlossen: alle erschienenen Folgen im Umfang als gesehen
  if (a.status === 'abgeschlossen') {
    const eps = progressEpisodes(w, e).filter((x) => isReleased(x, w))
    if (eps.length) patch.episodesSeen = [...new Set([...e.episodesSeen, ...eps.map((x) => x.id)])]
    else if (w.totalUnits && !w.episodes?.length && !w.isCollection) patch.unitProgress = w.totalUnits
  }
  return patch
}

// Was durch eine Aktion dazukam bzw. vorher dastand – zum Zurücknehmen
export interface Applied {
  workId: string
  added: string[]
  before: Record<string, LibraryEntry>
}

export async function applyAction(r: ResolvedAction): Promise<Applied | null> {
  const a = r.action
  const start = useStore.getState().entries
  let id = r.workId
  if (!id && r.collection) {
    const c = await importFilmCollection(r.collection.id, a.status === 'abgeschlossen' ? 'abgeschlossen' : a.status === 'geplant' || !a.status ? 'geplant' : undefined)
    id = c.workId
    const patch: Partial<LibraryEntry> = {}
    if (a.rating != null) patch.rating = a.rating
    if (a.review) patch.review = a.review
    if (a.favorite != null) patch.favorite = a.favorite
    if (Object.keys(patch).length) useStore.getState().updateEntry(id, patch, 'Über den KI-Assistenten geändert')
  } else {
    if (!id) {
      if (!r.work) return null
      id = importWork(r.work)
      // Anime von AniList ist oft nur Staffel 1 → auf die ganze Serie erweitern
      if (r.work.type === 'anime' && r.work.external.source === 'anilist') {
        try {
          await expandWorkToSeries(id)
        } catch {
          /* dann eben nur dieser Teil */
        }
      }
      const s = useStore.getState()
      s.addToLibrary(s.works[id] ?? r.work, a.status ?? 'geplant')
    }
    const patch = patchFor(id, a)
    if (Object.keys(patch).length) useStore.getState().updateEntry(id, patch, 'Über den KI-Assistenten geändert')
    for (const season of a.seenSeasons ?? []) useStore.getState().setSeasonSeen(id, season, true)
  }
  const now = useStore.getState().entries
  const added = Object.keys(now).filter((k) => !start[k])
  const before: Record<string, LibraryEntry> = {}
  for (const k of Object.keys(start)) if (now[k] && now[k] !== start[k] && (k === id || added.includes(now[k]!.parentWorkId ?? ''))) before[k] = start[k]!
  return { workId: id, added, before }
}

// Eine Eintragung zurücknehmen: Neues entfernen, Geändertes auf den alten Stand
export function revertAction(x: Applied): void {
  const s = useStore.getState()
  for (const id of x.added) useStore.getState().removeEntry(id)
  for (const [id, old] of Object.entries(x.before)) {
    const cur = useStore.getState().entries[id]
    if (!cur) continue
    const patch: Record<string, unknown> = { ...old }
    for (const k of Object.keys(cur)) if (!(k in old)) patch[k] = undefined
    s.updateEntry(id, patch as Partial<LibraryEntry>, 'KI-Änderung zurückgenommen')
  }
}
