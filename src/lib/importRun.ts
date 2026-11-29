// Import-Sitzung: lebt außerhalb der Seite, damit man währenddessen weiterklicken
// kann. Eintragen in einem Rutsch (ein Rückgängig-Schritt); Folgenlisten der
// Serien kommen danach langsam im Hintergrund und überleben einen Neustart.

import { create } from 'zustand'
import { askAssistant, type AssistantAction } from './assistant'
import { chat, parseJson } from './ai'
import { fetchAniListUser } from './api/anilist'
import { fetchShowWithEpisodes, searchShows } from './api/tvmaze'
import type { Doc } from './importFiles'
import { finish, fromAniEntry, parseDocs, type AniEntry, type ImportItem, type ParseResult } from './importParse'
import { resolveAll, seasonEpisodes, type Found, type Progress } from './importResolve'
import { judge, mapAiType } from './lookup'
import { runBulk, useStore } from './store'
import type { EntryStatus, LibraryEntry, MediaType, Work } from './types'
import { nowISO } from './utils'

export type Step = 'start' | 'liste' | 'sucht' | 'pruefen' | 'fertig'

interface ImportState {
  step: Step
  docs: Doc[]
  parsed: (ParseResult & { error?: string }) | null
  scale?: number
  defaults: { type?: MediaType; status: EntryStatus }
  extras: boolean
  fill: boolean // vorhandene Einträge ergänzen
  found: Found[]
  off: Set<string> // abgewählt
  progress: Progress | null
  busy: string | null
  error: string | null
  result: { added: string[]; changed: number; left: number; source: string; before: Record<string, LibraryEntry> } | null
  queue: { left: number; total: number } | null
}

const EMPTY: Omit<ImportState, 'queue'> = {
  step: 'start',
  docs: [],
  parsed: null,
  scale: undefined,
  defaults: { status: 'abgeschlossen' },
  extras: false,
  fill: true,
  found: [],
  off: new Set(),
  progress: null,
  busy: null,
  error: null,
  result: null,
}

export const useImport = create<ImportState>()(() => ({ ...EMPTY, queue: null }))
const set = useImport.setState
const get = useImport.getState

let stopped = false
export function resetImport() {
  stopped = true
  set({ ...EMPTY, off: new Set() })
}

function show(parsed: ParseResult & { error?: string }) {
  if (!parsed.items.length) {
    set({ parsed, step: 'start', error: parsed.error ?? (parsed.prose ? null : 'Darin habe ich keine Titel erkannt.') })
    return
  }
  set({ parsed, step: 'liste', error: parsed.error ?? null })
}

export function loadDocs(docs: Doc[]) {
  stopped = false
  set({ docs, scale: undefined, result: null })
  show(parseDocs(docs))
}

// Bewertungsskala geändert → neu lesen
export function setScale(scale: number) {
  set({ scale })
  const p = get().parsed
  if (p) show(parseDocs(get().docs, scale))
}

export async function loadAniListUser(name: string) {
  set({ busy: 'AniList-Listen werden geladen …', error: null })
  try {
    const u = (await fetchAniListUser(name)) as Record<'anime' | 'manga', { lists?: { isCustomList?: boolean; entries: AniEntry[] }[] } | null>
    const raws = (['anime', 'manga'] as const).flatMap((k) => (u[k]?.lists ?? []).filter((l) => !l.isCustomList).flatMap((l) => l.entries.map((e) => fromAniEntry(e, k === 'manga'))))
    set({ docs: [], busy: null })
    stopped = false
    show(raws.length ? finish('AniList', raws) : { source: 'AniList', items: [], ignored: [], error: `„${name}“ hat bei AniList keine (öffentlichen) Einträge.` })
  } catch (e) {
    set({ busy: null, error: e instanceof Error ? e.message : String(e) })
  }
}

// ─── KI (nur auf Wunsch) ──────────────────────────────────────────────────

export const textOf = (docs: Doc[]) => docs.map((d) => d.text).join('\n\n')
export const aiCost = (text: string) => Math.max(1, Math.ceil(Math.min(text.length, 20000) / 600))

const fromAction = (a: AssistantAction) => ({
  title: a.title, raw: a.title, type: a.type, year: a.year, status: a.status, rating: a.rating, review: a.review,
  startDate: a.startDate, endDate: a.endDate, favorite: a.favorite, tags: a.tags, seenSeasons: a.seenSeasons, seasonRatings: a.seasonRatings, units: a.progress,
})

// Unordentlichen Text von der KI lesen lassen
export async function readWithAi() {
  const text = textOf(get().docs)
  if (!text.trim()) return
  set({ busy: 'Die KI liest den Text …', error: null })
  const r = await askAssistant([], `Liste zum Eintragen. Überschriften wie „Filme“ oder „Gesehen“ gelten für alles darunter:\n\n${text.slice(0, 19500)}`, (i, n) =>
    set({ busy: `Die KI liest Teil ${i + 1} von ${n} …` }),
  )
  set({ busy: null })
  if (!r.turn?.actions.length) return set({ error: r.error ?? 'Die KI hat darin keine Titel erkannt.' })
  show({ ...finish('Liste (KI)', r.turn.actions.map(fromAction)), error: r.rest ? `Ein Teil wurde nicht gelesen: ${r.error ?? 'Tageslimit oder Auslastung'}` : text.length > 19500 ? 'Der Text war zu lang – gelesen wurde der Anfang. Den Rest bitte als zweiten Import.' : undefined })
}

// Nur die unklaren Titel zuordnen lassen (bis 50 je Anfrage)
export async function sortWithAi() {
  const open = get().found.filter((f) => !f.skip && !f.workId && (f.missing || !f.sure) && !f.offline)
  if (!open.length) return
  const parts: Found[][] = []
  for (let i = 0; i < open.length; i += 50) parts.push(open.slice(i, i + 50))
  const fixed: ImportItem[] = []
  for (const [n, part] of parts.entries()) {
    set({ busy: `Die KI ordnet ${open.length} unklare Titel zu … (${n + 1} von ${parts.length})` })
    const r = await chat(
      [
        {
          role: 'system',
          content:
            'Du ordnest Medientitel zu. Antworte NUR mit JSON: {"items":[{"n":1,"title":"offizieller Titel","type":"film|serie|anime|spiel|visualnovel|buch|manga|lightnovel|comic","year":2010}]}. Korrigiere Tippfehler und Abkürzungen zum offiziellen (gern englischen oder deutschen) Titel. "year" = Erscheinungsjahr, wenn du sicher bist, sonst weglassen. Lass Zeilen weg, die kein Medientitel sind. Erfinde nichts.',
        },
        { role: 'user', content: part.map((f, i) => `${i + 1}. ${f.item.title}${f.item.year ? ` (${f.item.year})` : ''}${f.item.type ? ` [${f.item.type}]` : ''}`).join('\n') },
      ],
      { wantJson: true, maxTokens: 3500, temperature: 0 },
    )
    const d = r.error ? null : parseJson<{ items?: { n?: unknown; title?: unknown; type?: unknown; year?: unknown }[] }>(r.data ?? '')
    if (!d?.items) {
      set({ busy: null, error: r.error ?? 'Die KI hat unverständlich geantwortet.' })
      if (!fixed.length) return
      break
    }
    for (const x of d.items) {
      const f = part[Number(x.n) - 1]
      if (!f || typeof x.title !== 'string') continue
      const year = Number(x.year)
      fixed.push({ ...f.item, alt: f.item.title, title: x.title, type: f.item.type ?? (typeof x.type === 'string' ? mapAiType(x.type) : undefined), year: f.item.year ?? (year > 1870 && year < 2100 ? year : undefined) })
    }
  }
  set({ busy: 'Sucht noch einmal …' })
  const again = await resolveAll(fixed, { extras: get().extras }, (p) => set({ progress: p }), () => stopped)
  const by = new Map(again.map((f) => [f.key, f]))
  set({ busy: null, progress: null, found: get().found.map((f) => {
    const n = by.get(f.key)
    return n && (n.sure || (f.missing && n.work)) ? { ...n, ai: true, item: { ...n.item, title: n.item.alt ?? n.item.title, alt: n.item.title } } : f
  }) })
}

// ─── Suchen ───────────────────────────────────────────────────────────────

export async function startSearch() {
  const { parsed, defaults, extras } = get()
  if (!parsed) return
  stopped = false
  set({ step: 'sucht', error: null, off: new Set(), progress: { done: 0, total: parsed.items.length } })
  const items = parsed.items.map((i) => ({ ...i, type: i.type ?? defaults.type }))
  try {
    const found = await resolveAll(items, { extras }, (p) => set({ progress: p }), () => stopped)
    if (stopped) return
    set({ found, step: 'pruefen', progress: null })
  } catch (e) {
    set({ step: 'liste', progress: null, error: e instanceof Error ? e.message : 'Das hat nicht geklappt.' })
  }
}
export const stopSearch = () => {
  stopped = true
  set({ step: 'liste', progress: null })
}

export async function retryMissing() {
  const open = get().found.filter((f) => f.missing && f.offline)
  set({ busy: 'Sucht noch einmal …' })
  const again = await resolveAll(open.map((f) => f.item), { extras: get().extras }, () => undefined, () => stopped)
  const by = new Map(again.map((f) => [f.key, f]))
  set({ busy: null, found: get().found.map((f) => by.get(f.key) ?? f) })
}

export function pick(key: string, w: Work) {
  set({ found: get().found.map((f) => (f.key === key ? { ...f, work: w, sure: true, missing: undefined, options: undefined, why: undefined } : f)) })
}
export function toggleOff(key: string) {
  const off = new Set(get().off)
  if (off.has(key)) off.delete(key)
  else off.add(key)
  set({ off })
}
// Bei allen unklaren den ersten Vorschlag nehmen
export function acceptAll() {
  set({ found: get().found.map((f) => (f.work && !f.sure ? { ...f, sure: true, options: undefined, why: undefined } : f)) })
}

// ─── Eintragen ────────────────────────────────────────────────────────────

interface Pending {
  id: string // Werk
  eps?: string[] // „2x5“, „1x*“
  seasons?: number[]
  done?: boolean // als abgeschlossen gemeldet
  tries?: number
}

const shorten = (t?: string) => (t && t.length > 420 ? `${t.slice(0, 419).trimEnd()}…` : t)

function unitPatch(w: Work, i: ImportItem): Partial<LibraryEntry> {
  const n = w.unitLabel === 'Bände' ? i.volumes : w.unitLabel === 'Folgen' ? i.episodes : i.units ?? i.volumes
  return n && w.unitLabel ? { unitProgress: w.totalUnits ? Math.min(w.totalUnits, n) : n } : {}
}

const avg = (l: number[]) => Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 2) / 2

// Anime-Reihe: Status, gesehene Folgen und Bewertungen aus den Staffeln
function animePatch(f: Found, fallback: EntryStatus): { status: EntryStatus; patch: Partial<LibraryEntry> } {
  const all = f.seasons!
  const mine = all.filter((s) => s.item)
  const one = mine[0]!.item!
  if (mine.length === 1 && one.whole) {
    // Ganze Reihe gemeint (oder ausdrücklich bestimmte Staffeln)
    const status: EntryStatus = one.status ?? (one.rating != null ? 'abgeschlossen' : fallback)
    const patch: Partial<LibraryEntry> = {}
    const eps = seasonEpisodes(all)
    const only = one.seenSeasons?.filter((n) => n <= all.length)
    if (eps.length && (status === 'abgeschlossen' || only?.length)) patch.episodesSeen = eps.filter((x) => !only?.length || only.includes(x.season)).map((x) => x.id)
    if (status === 'abgeschlossen' && only?.length && only.length < all.length) patch.seasonScope = only
    return { status, patch: { ...patch, ...basePatch(one) } }
  }
  const st = mine.map((s) => s.item!.status ?? fallback)
  const last = st[st.length - 1]!
  const status: EntryStatus = st.includes('aktiv')
    ? 'aktiv'
    : last === 'abgebrochen' ? 'abgebrochen'
    : st.includes('pausiert') ? 'pausiert'
    : st.includes('abgeschlossen') ? 'abgeschlossen'
    : last
  const patch: Partial<LibraryEntry> = {}
  const seen: string[] = []
  const complete: number[] = []
  const ratings: Record<string, number> = {}
  all.forEach((s, n) => {
    const i = s.item
    if (!i) return
    const total = s.node.episodes ?? 0
    const done = (i.status ?? fallback) === 'abgeschlossen'
    const upto = done ? total : Math.min(i.episodes ?? 0, total || 9999)
    for (let k = 1; k <= upto; k++) seen.push(`al_${s.node.id}_${k}`)
    if (done) complete.push(n + 1)
    if (i.rating != null) ratings[String(n + 1)] = i.rating
  })
  const eps = seasonEpisodes(all)
  if (eps.length) patch.episodesSeen = seen
  else if (mine[0]!.item!.episodes) patch.unitProgress = mine.reduce((n, s) => n + (s.item!.episodes ?? 0), 0)
  if (status === 'abgeschlossen' && all.length > 1 && complete.length < all.length) {
    // Nicht alle Staffeln gesehen → nur diese gehören zum Umfang
    patch.seasonScope = complete
    if (st.includes('geplant')) patch.scopeRest = 'geplant'
  }
  const rated = Object.values(ratings)
  if (all.length > 1 && rated.length) patch.seasonRatings = ratings
  if (rated.length) patch.rating = avg(rated)
  if (rated.length > 1) patch.ratingAuto = true
  const starts = mine.map((s) => s.item!.startDate).filter((x): x is string => !!x).sort()
  const ends = mine.map((s) => s.item!.endDate).filter((x): x is string => !!x).sort()
  if (starts[0]) patch.startDate = starts[0]
  if (status === 'abgeschlossen' && ends.length) patch.endDate = ends[ends.length - 1]
  const notes = mine.map((s) => s.item!.notes).filter(Boolean).join('\n\n')
  if (notes) patch.notes = notes
  return { status, patch }
}

function basePatch(i: ImportItem): Partial<LibraryEntry> {
  const p: Partial<LibraryEntry> = {}
  if (i.rating != null) p.rating = i.rating
  if (i.review) p.review = i.review.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').slice(0, 6000)
  if (i.notes) p.notes = i.notes.slice(0, 4000)
  if (i.startDate) p.startDate = i.startDate
  if (i.endDate) p.endDate = i.endDate
  if (i.favorite) p.favorite = true
  if (i.tags?.length) p.tags = i.tags
  if (i.seasonRatings) p.seasonRatings = i.seasonRatings
  return p
}

export const chosen = () => {
  const { found, off } = get()
  return found.filter((f) => f.sure && f.work && !f.skip && !off.has(f.key))
}

export async function apply() {
  const { parsed, defaults, fill } = get()
  const list = chosen()
  if (!list.length || !parsed) return
  set({ step: 'sucht', progress: { done: 0, total: list.length, note: 'Trägt ein …' } })
  const added: string[] = []
  const before: Record<string, LibraryEntry> = {}
  let changed = 0
  const pending: Pending[] = []
  runBulk(`Import: ${parsed.source}`, () => undefined)
  // Bericht gleich anlegen und mitführen – so lässt sich auch ein unterbrochener Import zurücknehmen
  const date = nowISO()
  const left = get().found.filter((f) => !f.skip && !f.workId && (!f.sure || !f.work)).length
  useStore.getState().addImportReport({ date, taken: 0, skipped: get().off.size, open: left, source: parsed.source, added: [] })
  const report = () =>
    useStore.setState({
      importReports: useStore.getState().importReports.map((r) => (r.date === date ? { ...r, taken: added.length + changed, added: [...added] } : r)),
    })
  for (let at = 0; at < list.length; at += 25) {
    runBulk(null, () => {
      for (const f of list.slice(at, at + 25)) {
        const i = f.item
        const a = f.seasons ? animePatch(f, defaults.status) : null
        const status = a?.status ?? i.status ?? (i.rating != null ? 'abgeschlossen' : defaults.status)
        const patch: Partial<LibraryEntry> = a ? { ...basePatch({ ...i, rating: undefined, notes: undefined, startDate: undefined, endDate: undefined }), ...a.patch } : basePatch(i)
        if (!a) Object.assign(patch, unitPatch(f.work!, i))
        if (patch.endDate && status !== 'abgeschlossen' && status !== 'abgebrochen') delete patch.endDate
        if (f.workId) {
          const e = useStore.getState().entries[f.workId]
          if (!fill || !e) continue
          // Nur Lücken füllen: nichts Vorhandenes überschreiben
          const gap: Partial<LibraryEntry> = {}
          for (const k of ['rating', 'review', 'notes', 'startDate', 'endDate'] as const) if (patch[k] != null && e[k] == null) Object.assign(gap, { [k]: patch[k] })
          if (patch.favorite && !e.favorite) gap.favorite = true
          if (e.status === 'geplant' && status !== 'geplant') gap.status = status
          if (Object.keys(gap).length) {
            before[f.workId] = e
            useStore.getState().updateEntry(f.workId, gap)
            changed++
          }
          continue
        }
        const w: Work = { ...f.work!, description: shorten(f.work!.description) }
        const r = useStore.getState().importEntry(w, status, patch, w.episodes)
        if (!r.added) continue
        added.push(r.id)
        if ((w.type === 'serie' || w.type === 'anime') && !w.episodes?.length) {
          pending.push({ id: r.id, eps: i.seenEps, seasons: i.seenSeasons, done: status === 'abgeschlossen' })
        }
      }
      report()
    })
    addPending(pending.splice(0))
    set({ progress: { done: Math.min(list.length, at + 25), total: list.length, note: 'Trägt ein …' } })
    await new Promise((r) => setTimeout(r, 20))
  }
  set({ step: 'fertig', progress: null, result: { added, changed, left, source: parsed.source, before } })
}

// Einen Import zurücknehmen: Neues entfernen, Ergänztes zurücksetzen
export function undoImport(ids: string[], before: Record<string, LibraryEntry> = {}) {
  runBulk('Import zurückgenommen', () => {
    const s = useStore.getState()
    // Ohne Umweg über den Papierkorb (dort wären sonst hunderte Einträge)
    const gone = new Set(ids)
    useStore.setState({ entries: Object.fromEntries(Object.entries(s.entries).filter(([id]) => !gone.has(id))) })
    // Werke, die sonst nirgends vorkommen (Sammlungen, Universen …), auch entfernen
    const n = useStore.getState()
    const used = JSON.stringify([n.entries, n.collections, n.universes, n.news, n.newsSubs, n.trash, Object.values(n.works).filter((w) => !gone.has(w.id)).map((w) => w.episodes?.map((x) => x.extraWorkId))])
    const orphan = new Set(ids.filter((id) => !used.includes(`"${id}"`)))
    if (orphan.size) useStore.setState({ works: Object.fromEntries(Object.entries(n.works).filter(([id]) => !orphan.has(id))) })
    for (const [id, old] of Object.entries(before)) {
      const cur = useStore.getState().entries[id]
      if (!cur) continue
      const patch: Record<string, unknown> = { ...old }
      for (const k of Object.keys(cur)) if (!(k in old)) patch[k] = undefined
      s.updateEntry(id, patch as Partial<LibraryEntry>)
    }
  })
  useStore.setState({ importReports: useStore.getState().importReports.map((r) => (r.added?.some((x) => ids.includes(x)) ? { ...r, added: r.added.filter((x) => !ids.includes(x)) } : r)) })
  writePending(readPending().filter((p) => !ids.includes(p.id)))
}

// ─── Folgenlisten im Hintergrund ──────────────────────────────────────────

const QUEUE = 'medienradar-import-folgen'
function readPending(): Pending[] {
  try {
    const l = JSON.parse(localStorage.getItem(QUEUE) ?? '[]')
    return Array.isArray(l) ? l : []
  } catch {
    return []
  }
}
function writePending(l: Pending[]) {
  try {
    if (l.length) localStorage.setItem(QUEUE, JSON.stringify(l))
    else localStorage.removeItem(QUEUE)
  } catch {
    /* dann lädt man die Folgen auf der Werkseite */
  }
}
function addPending(l: Pending[]) {
  if (l.length) writePending([...readPending(), ...l])
  resumeQueue()
}

// Gesehene Folgen und Staffeln abhaken, sobald die Folgenliste da ist
function mark(p: Pending) {
  const s = useStore.getState()
  const w = s.works[p.id]
  const e = s.entries[p.id]
  if (!w?.episodes?.length || !e) return
  const regular = w.episodes.filter((x) => x.season > 0 && x.number != null)
  const patch: Partial<LibraryEntry> = {}
  if (p.eps?.length) {
    const want = new Set(p.eps)
    const ids = regular.filter((x) => want.has(`${x.season}x${x.number}`) || want.has(`${x.season}x*`)).map((x) => x.id)
    patch.episodesSeen = [...new Set([...e.episodesSeen, ...ids])]
  }
  if (p.seasons?.length) {
    const ids = regular.filter((x) => p.seasons!.includes(x.season)).map((x) => x.id)
    const all = [...new Set(regular.map((x) => x.season))]
    const partly = p.seasons.length < all.length
    patch.episodesSeen = p.done && partly ? ids : [...new Set([...(patch.episodesSeen ?? e.episodesSeen), ...ids])]
    if (p.done && partly) patch.seasonScope = p.seasons
  }
  if (Object.keys(patch).length) {
    const entries = { ...useStore.getState().entries, [p.id]: { ...e, ...patch } }
    useStore.setState({ entries })
  }
}

let running = false
export function resumeQueue() {
  if (running) return
  const list = readPending()
  if (!list.length) return
  running = true
  const total = list.length
  const next = async () => {
    const cur = readPending()
    const p = cur[0]
    if (!p) {
      running = false
      set({ queue: null })
      return
    }
    set({ queue: { left: cur.length, total: Math.max(total, cur.length) } })
    let wait = 1200
    const w = useStore.getState().works[p.id]
    if (w && useStore.getState().entries[p.id]) {
      try {
        let id = w.external.source === 'tvmaze' ? w.external.id : undefined
        let other = false
        if (!id && !w.episodes?.length) {
          const list2 = await searchShows(w.titleEn ?? w.title)
          const j = judge(list2, w.titleEn ?? w.title, w.year)
          if (j?.r.sure) {
            id = j.r.work.external.id
            other = true
          }
        }
        if (id && !w.episodes?.length) {
          const { episodes } = await fetchShowWithEpisodes(id)
          // Nur Teile gesehen → nicht automatisch alles abhaken
          if ((p.seasons?.length || p.eps?.length) && useStore.getState().entries[p.id]?.seenAllPending) {
            const e = useStore.getState().entries[p.id]!
            useStore.setState({ entries: { ...useStore.getState().entries, [p.id]: { ...e, seenAllPending: undefined } } })
          }
          if (episodes.length) useStore.getState().updateWork(p.id, other ? { episodes, episodeRef: { source: 'tvmaze', id } } : { episodes })
        }
        mark(p)
      } catch {
        // TVmaze bremst → später noch einmal, aber nicht endlos am selben hängen
        const tries = (p.tries ?? 0) + 1
        writePending([...readPending().filter((x) => x.id !== p.id), ...(tries < 5 ? [{ ...p, tries }] : [])])
        setTimeout(next, navigator.onLine === false ? 60000 : 8000)
        return
      }
    } else wait = 10
    writePending(readPending().filter((x) => x.id !== p.id))
    setTimeout(next, wait)
  }
  setTimeout(next, 1500)
}
