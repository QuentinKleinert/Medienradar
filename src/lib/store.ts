import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { holdSaving, packedStorage, releaseSaving } from './storage'
import type {
  ApiConfig,
  Collection,
  Episode,
  EntryStatus,
  ExtraKind,
  FeedConfig,
  FeedSource,
  Friend,
  ImportReport,
  LibraryEntry,
  LibraryPrefs,
  NewsItem,
  NewsSub,
  Profile,
  ProfileBadge,
  SpoilerProfile,
  TrashItem,
  Universe,
  Work,
} from './types'
import {
  defaultApiConfig,
  defaultFeedConfig,
  defaultFeedSources,
  defaultProfile,
  defaultSpoilerProfile,
  seedCollections,
  seedEntries,
  seedNews,
  seedUniverse,
  seedWorks,
} from './seed'
import { autoRating, mergeAltTitles, normTitle, progressEpisodes, nowISO, releasedSeasons, todayISO, uid, withExtras, withPreferredTitle } from './utils'

// Alle erschienenen Folgen (im eigenen Umfang) als gesehen markieren; ohne
// Folgenliste merken, dass es nachgeholt wird. Bücher/Manga: bis zum Ende.
function withAllSeen(work: Work | undefined, entry: LibraryEntry): LibraryEntry {
  if (!work) return entry
  const eps = progressEpisodes(work, entry)
  if (eps.length) {
    return { ...entry, episodesSeen: [...new Set([...entry.episodesSeen, ...eps.map((x) => x.id)])], seenAllPending: undefined }
  }
  if (work.type === 'serie' || work.type === 'anime') {
    return { ...entry, seenAllPending: true, unitProgress: work.totalUnits ?? entry.unitProgress }
  }
  if (work.totalUnits && !work.isCollection) return { ...entry, unitProgress: work.totalUnits }
  return entry
}

const defaultLibraryPrefs: LibraryPrefs = { sort: 'aktiv', grouped: true, view: 'karten' }

function newEntry(workId: string, status: EntryStatus): LibraryEntry {
  return {
    workId,
    status,
    priority: 'normal',
    favorite: false,
    tags: [],
    episodesSeen: [],
    milestones: [],
    visibility: { listed: false, progress: false, dates: false },
    diary: [],
    addedAt: todayISO(),
    lastActivity: todayISO(),
    statusAt: todayISO(),
  }
}

// ─── Toasts (nur Laufzeit) ────────────────────────────────────────────────

export interface Toast {
  id: string
  text: string
  undoable: boolean
}

interface ToastState {
  toasts: Toast[]
  push: (text: string, undoable?: boolean) => void
  dismiss: (id: string) => void
}

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  push: (text, undoable = false) => {
    const id = uid('t_')
    set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, undoable }] }))
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
    }, 5000)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

// ─── Undo (nur Laufzeit, Konzept F13.8) ──────────────────────────────────

interface Snapshot {
  label: string
  data: Pick<
    DataState,
    'works' | 'entries' | 'collections' | 'news' | 'newsSubs' | 'trash' | 'universes'
  >
}

// Lieblinge: nur dieser eine Teil, damit ein Rückgängig nichts anderes zurückdreht
interface BadgeSnapshot {
  label: string
  badges: ProfileBadge[] | undefined
}

const undoStack: (Snapshot | BadgeSnapshot)[] = []

// ─── Hauptzustand ─────────────────────────────────────────────────────────

export interface DataState {
  works: Record<string, Work>
  entries: Record<string, LibraryEntry>
  collections: Collection[]
  news: NewsItem[]
  universes: Universe[]
  feedConfig: FeedConfig
  feedSources: FeedSource[]
  newsSubs: NewsSub[]
  apiConfig: ApiConfig
  spoilerProfile: SpoilerProfile
  profile: Profile
  trash: TrashItem[]
  importReports: ImportReport[]
  savedFilters: { id: string; name: string; params: string }[]
  libraryPrefs: LibraryPrefs
  friends: Friend[]
  seeded: boolean
  lastRadarRun?: string
  lastFeedFetch?: string
  undoCount: number

  // Werke & Bibliothek
  upsertWork: (work: Work, episodes?: Episode[]) => string
  addToLibrary: (work: Work, status: EntryStatus, episodes?: Episode[]) => string
  // Aus einem Import: ohne „heute geändert“, damit Freunde nicht überflutet werden
  importEntry: (work: Work, status: EntryStatus, patch: Partial<LibraryEntry>, episodes?: Episode[]) => { id: string; added: boolean }
  updateEntry: (workId: string, patch: Partial<LibraryEntry>, label?: string) => void
  updateWork: (workId: string, patch: Partial<Work>) => void
  // Viele Werke auf einmal ändern (z. B. alle Titel auf Englisch umstellen)
  updateWorks: (patches: Record<string, Partial<Work>>) => void
  // Film/OVA/Special einer Serie zuordnen („nach Staffel N“)
  attachExtra: (
    seriesId: string,
    childId: string,
    afterSeason: number,
    kind: ExtraKind,
    pending?: boolean,
    meta?: { group?: string; order?: number },
  ) => { movedEntry: boolean }
  moveExtra: (
    seriesId: string,
    childId: string,
    patch: { afterSeason?: number; kind?: ExtraKind; pending?: boolean },
  ) => void
  detachExtra: (seriesId: string, childId: string) => void
  // OVA in einzelne Folgen aufteilen (z. B. Lost Girls → 3 Folgen) bzw. wieder zusammenlegen
  splitExtra: (seriesId: string, childId: string, parts: { name: string; airdate?: string }[]) => void
  joinExtra: (seriesId: string, childId: string) => void
  markExtraTried: (seriesId: string, childId: string) => void
  // Einzelne Extra-Zeile in eine andere Staffel schieben (z. B. Lost Girls nach Staffel 3)
  moveExtraEpisode: (seriesId: string, episodeId: string, afterSeason: number) => void
  // Umfang, der alles bisher Erschienene enthält, ist keine Einschränkung –
  // aufheben, damit angekündigte Staffeln beim Start automatisch dazugehören
  normalizeScopes: () => number
  // Eintrag unter eine Serie einsortieren (undefined = wieder eigenständig)
  setEntryParent: (childId: string, parentId: string | undefined, group?: string) => void
  toggleEpisode: (workId: string, episodeId: string, seen: boolean) => void
  setSeasonSeen: (workId: string, season: number, seen: boolean) => void
  removeEntry: (workId: string) => void

  // Sammlungen
  addCollection: (c: Collection) => void
  updateCollection: (id: string, patch: Partial<Collection> | ((c: Collection) => Collection)) => void
  removeCollection: (id: string) => void

  // Meldungen
  addNews: (items: NewsItem[]) => number
  patchNews: (id: string, patch: Partial<NewsItem>) => void
  markAllNewsRead: () => void

  // News-Abos & RSS-Quellen
  addNewsSub: (sub: NewsSub) => void
  updateNewsSub: (id: string, patch: Partial<NewsSub>) => void
  removeNewsSub: (id: string) => void
  setFeedSources: (sources: FeedSource[]) => void
  setLastFeedFetch: (iso: string) => void
  setApiConfig: (patch: Partial<ApiConfig>) => void

  // Papierkorb
  restoreFromTrash: (id: string) => void
  purgeTrashItem: (id: string) => void
  emptyTrash: () => void

  // Einstellungen
  setFeedConfig: (patch: Partial<FeedConfig>) => void
  setSpoilerProfile: (patch: Partial<SpoilerProfile>) => void
  setProfile: (patch: Partial<Profile>) => void
  setBadges: (badges: ProfileBadge[], undoLabel?: string) => void
  saveFilter: (name: string, params: string) => void
  removeSavedFilter: (id: string) => void
  addImportReport: (r: ImportReport) => void
  setLastRadarRun: (iso: string) => void

  // Universen
  addUniverse: (universe: Universe, works: Work[]) => void
  updateUniverse: (id: string, fn: (u: Universe) => Universe) => void
  removeUniverse: (id: string) => void

  // Freunde & Ansicht
  addFriend: (friend: Friend) => void
  updateFriend: (id: string, patch: Partial<Friend>) => void
  removeFriend: (id: string) => void
  setLibraryPrefs: (patch: Partial<LibraryPrefs>) => void

  // Verwaltung
  undo: () => string | null
  loadDemoData: () => void
  removeDemoData: () => void
  resetAll: () => void
  importAll: (json: string) => { ok: boolean; message: string }
}

// Viele Änderungen hintereinander (Import): ein Rückgängig-Schritt, einmal speichern
let undoHeld = 0
export function runBulk<T>(label: string | null, fn: () => T): T {
  if (label) snapshot(label, useStore.getState())
  undoHeld++
  holdSaving()
  try {
    return fn()
  } finally {
    undoHeld--
    releaseSaving()
  }
}

function snapshot(label: string, s: DataState) {
  if (undoHeld) return
  undoStack.push({
    label,
    data: JSON.parse(
      JSON.stringify({
        works: s.works,
        entries: s.entries,
        collections: s.collections,
        news: s.news,
        newsSubs: s.newsSubs,
        trash: s.trash,
        universes: s.universes,
      }),
    ),
  })
  if (undoStack.length > 25) undoStack.shift()
}

const seededWorksRecord: Record<string, Work> = Object.fromEntries(
  seedWorks.map((w) => [w.id, w]),
)
const seededEntriesRecord: Record<string, LibraryEntry> = Object.fromEntries(
  seedEntries.map((e) => [e.workId, e]),
)

export const useStore = create<DataState>()(
  persist(
    (set, get) => ({
      // Neue Besucher starten mit einer leeren, eigenen Bibliothek.
      // Beispieldaten gibt es nur auf Wunsch (loadDemoData).
      works: {},
      entries: {},
      collections: [],
      news: [],
      universes: [],
      feedConfig: defaultFeedConfig,
      feedSources: defaultFeedSources,
      newsSubs: [],
      apiConfig: defaultApiConfig,
      spoilerProfile: defaultSpoilerProfile,
      profile: defaultProfile,
      trash: [],
      importReports: [],
      savedFilters: [],
      libraryPrefs: defaultLibraryPrefs,
      friends: [],
      seeded: true,
      lastRadarRun: undefined,
      lastFeedFetch: undefined,
      undoCount: 0,

      upsertWork: (work, episodes) => {
        const s = get()
        // Dubletten über externe IDs und normalisierte Titel vermeiden
        // (Konzept S. 12: Titel allein sind keine verlässlichen IDs –
        // deshalb zuerst externe ID, Titel nur als Fallback gleicher Quelle)
        const all = Object.values(s.works)
        const sameSource = all.find(
          (w) =>
            work.external.source !== 'manuell' &&
            w.external.source === work.external.source &&
            w.external.id === work.external.id,
        )
        // Gleicher Titel + Typ aus einer ANDEREN Quelle: vorhandenes Werk
        // behalten (Quelle und Episoden nicht überschreiben), nur Lücken füllen
        const sameTitle = sameSource
          ? undefined
          : all.find(
              (w) =>
                w.type === work.type &&
                [w.title, w.titleDe, w.titleEn, ...(w.altTitles ?? [])]
                  .filter((t): t is string => !!t)
                  .some((t) => normTitle(t) === normTitle(work.title)) &&
                // Gleichnamige, aber verschiedene Werke (z. B. „Forever“ 2014 und 2025)
                (!w.year || !work.year || Math.abs(w.year - work.year) <= 1) &&
                // Gleiche Quelle mit anderer ID = anderes Werk – außer eine „ganze
                // Serie“ (SERIES_…) trifft auf ihre erste Staffel
                !(
                  w.external.source === work.external.source &&
                  w.external.id &&
                  work.external.id &&
                  !w.external.id.startsWith('SERIES_') &&
                  !work.external.id.startsWith('SERIES_')
                ),
            )
        if (sameTitle) {
          set({
            works: {
              ...s.works,
              [sameTitle.id]: {
                ...sameTitle,
                image: sameTitle.image ?? work.image,
                description: sameTitle.description ?? work.description,
                year: sameTitle.year ?? work.year,
                genres: sameTitle.genres.length ? sameTitle.genres : work.genres,
                people: sameTitle.people?.length ? sameTitle.people : work.people,
                altTitles: sameTitle.altTitles ?? work.altTitles,
                titleDe: sameTitle.titleDe ?? work.titleDe,
                titleEn: sameTitle.titleEn ?? work.titleEn,
              },
            },
          })
          return sameTitle.id
        }
        const lang = s.profile.titleLang
        const existing = sameSource
        if (existing) {
          let merged: Work = {
            ...existing,
            ...work,
            id: existing.id,
            episodes: episodes ? withExtras(episodes, existing.episodes) : existing.episodes,
            titleDe: work.titleDe ?? existing.titleDe,
            titleEn: work.titleEn ?? existing.titleEn,
            titlesChecked: existing.titlesChecked ?? work.titlesChecked,
          }
          // Selbst gewählter Titel („The Proposal“) bleibt bei jeder Aktualisierung
          if (existing.titleChosen) merged = { ...merged, title: existing.title, titleChosen: true }
          else if (lang === 'en') merged = withPreferredTitle(merged, 'en')
          merged.altTitles = mergeAltTitles(
            [...(existing.altTitles ?? []), ...(work.altTitles ?? []), existing.title, work.title],
            merged.title,
          )
          set({ works: { ...s.works, [existing.id]: merged } })
          return existing.id
        }
        const fresh = lang === 'en' ? withPreferredTitle(work, 'en') : work
        set({
          works: { ...s.works, [work.id]: { ...fresh, episodes: episodes ?? work.episodes } },
        })
        return work.id
      },

      addToLibrary: (work, status, episodes) => {
        snapshot('Zur Bibliothek hinzugefügt', get())
        const workId = get().upsertWork(work, episodes)
        const s = get()
        if (s.entries[workId]) return workId
        let entry = newEntry(workId, status)
        // Als abgeschlossen hinzugefügt → alles Erschienene gilt als gesehen
        if (status === 'abgeschlossen') entry = withAllSeen(s.works[workId], entry)
        set({ entries: { ...s.entries, [workId]: entry }, undoCount: undoStack.length })
        return workId
      },

      importEntry: (work, status, patch, episodes) => {
        snapshot('Import', get())
        const id = get().upsertWork(work, episodes)
        const s = get()
        if (s.entries[id]) return { id, added: false }
        let entry: LibraryEntry = { ...newEntry(id, status), lastActivity: patch.endDate ?? patch.startDate, statusAt: undefined, quiet: true, ...patch }
        if (status === 'abgeschlossen' && !patch.episodesSeen) entry = withAllSeen(s.works[id], entry)
        set({ entries: { ...s.entries, [id]: entry }, undoCount: undoStack.length })
        return { id, added: true }
      },

      updateEntry: (workId, patch, label) => {
        const s = get()
        const entry = s.entries[workId]
        if (!entry) return
        if (label) snapshot(label, s)
        const changed: LibraryEntry = { ...entry, ...patch, lastActivity: todayISO() }
        // Für „Neues von Freunden“: Statuswechsel und neue Bewertung mit Datum
        if (patch.status && patch.status !== entry.status) changed.statusAt = todayISO()
        // Nicht mehr „abgeschlossen“ → später geladene Folgen nicht von selbst abhaken
        if (patch.status && patch.status !== 'abgeschlossen') changed.seenAllPending = undefined
        if ('rating' in patch && patch.rating != null && patch.rating !== entry.rating) changed.ratedAt = todayISO()
        const entries = { ...s.entries, [workId]: changed }
        // Gesamtbewertung als Durchschnitt: nachziehen, wenn sich Einzelbewertungen ändern
        const recompute = (id: string) => {
          const e = entries[id]
          const w = s.works[id]
          if (!e?.ratingAuto || !w) return
          entries[id] = { ...e, rating: autoRating(w, e, entries).value }
        }
        if ('seasonRatings' in patch || 'ratingAuto' in patch) recompute(workId)
        const parent = entries[workId]!.parentWorkId
        if (parent && ('rating' in patch || 'subGroup' in patch)) recompute(parent)
        set({ entries, undoCount: undoStack.length })
      },

      updateWork: (workId, patch) => {
        const s = get()
        const w = s.works[workId]
        if (!w) return
        const next = { ...w, ...patch }
        // Neue Episodenliste aus der Quelle: selbst zugeordnete Extras behalten
        if (patch.episodes) next.episodes = withExtras(patch.episodes, w.episodes)
        // Folgen kamen nach „als abgeschlossen hinzugefügt“ → jetzt abhaken
        const e = s.entries[workId]
        if (patch.episodes?.length && e?.seenAllPending) {
          set({ works: { ...s.works, [workId]: next }, entries: { ...s.entries, [workId]: withAllSeen(next, e) } })
          return
        }
        set({ works: { ...s.works, [workId]: next } })
      },

      updateWorks: (patches) => {
        const s = get()
        const works = { ...s.works }
        let changed = false
        for (const [id, patch] of Object.entries(patches)) {
          if (!works[id]) continue
          works[id] = { ...works[id]!, ...patch }
          changed = true
        }
        if (changed) set({ works })
      },

      attachExtra: (seriesId, childId, afterSeason, kind, pending, meta) => {
        const s = get()
        const series = s.works[seriesId]
        const child = s.works[childId]
        if (!series || !child || seriesId === childId) return { movedEntry: false }
        snapshot(`„${child.title}“ zur Serie hinzugefügt`, s)
        const extraId = `x_${childId}`
        const works = { ...s.works }
        // Ein Werk gehört höchstens zu einer Serie
        for (const w of Object.values(works)) {
          if (w.id !== seriesId && w.episodes?.some((e) => e.extraWorkId === childId)) {
            works[w.id] = { ...w, episodes: w.episodes.filter((e) => e.extraWorkId !== childId) }
          }
        }
        const ep: Episode = {
          id: extraId,
          season: afterSeason,
          number: null,
          name: child.title,
          runtime: child.avgRuntime,
          extraWorkId: childId,
          extraKind: kind,
          extraAltTitles: child.altTitles?.length ? child.altTitles : undefined,
          extraPending: pending || undefined,
          extraGroup: meta?.group,
          extraOrder: meta?.order,
        }
        works[seriesId] = {
          ...series,
          episodes: [...(series.episodes ?? []).filter((e) => e.id !== extraId && e.extraWorkId !== childId), ep],
        }
        // Eigener Bibliothekseintrag des Films/der OVA: in die Serie übernehmen
        // (gesehen bleibt gesehen), der Eintrag selbst wandert in den Papierkorb
        const entries = { ...s.entries }
        let trash = s.trash
        const childEntry = entries[childId]
        if (childEntry) {
          const seriesEntry = entries[seriesId]
          if (seriesEntry && childEntry.status === 'abgeschlossen' && !seriesEntry.episodesSeen.includes(extraId)) {
            entries[seriesId] = { ...seriesEntry, episodesSeen: [...seriesEntry.episodesSeen, extraId] }
          }
          // Geplant bleibt geplant – jetzt als Status des Extras in der Serie
          if (seriesEntry && childEntry.status === 'geplant' && !seriesEntry.plannedExtras?.includes(childId)) {
            entries[seriesId] = { ...seriesEntry, plannedExtras: [...(seriesEntry.plannedExtras ?? []), childId] }
          }
          delete entries[childId]
          trash = [
            { id: uid('tr_'), kind: 'entry', label: child.title, deletedAt: nowISO(), payload: childEntry },
            ...trash,
          ]
        }
        set({ works, entries, trash, undoCount: undoStack.length })
        return { movedEntry: !!childEntry }
      },

      moveExtra: (seriesId, childId, patch) => {
        const s = get()
        const series = s.works[seriesId]
        if (!series?.episodes) return
        set({
          works: {
            ...s.works,
            [seriesId]: {
              ...series,
              episodes: series.episodes.map((e) =>
                e.extraWorkId === childId
                  ? {
                      ...e,
                      season: patch.afterSeason ?? e.season,
                      extraKind: patch.kind ?? e.extraKind,
                      extraPending: patch.pending === undefined ? e.extraPending : patch.pending || undefined,
                    }
                  : e,
              ),
            },
          },
        })
      },

      setEntryParent: (childId, parentId, group) => {
        const s = get()
        const entry = s.entries[childId]
        if (!entry || childId === parentId) return
        snapshot(parentId ? 'Unter Serie einsortiert' : 'Wieder eigenständig', s)
        // Keine Ketten: Was selbst Unterwerke hat, wird nicht untergeordnet
        const entries = {
          ...s.entries,
          [childId]: { ...entry, parentWorkId: parentId, subGroup: parentId ? (group ?? entry.subGroup) : undefined },
        }
        if (parentId) {
          for (const e of Object.values(entries)) {
            if (e.parentWorkId === childId) entries[e.workId] = { ...e, parentWorkId: parentId }
          }
        }
        // Reihe mit Durchschnitts-Bewertung: alte und neue Reihe nachziehen
        for (const id of [entry.parentWorkId, parentId]) {
          const e = id ? entries[id] : undefined
          const w = id ? s.works[id] : undefined
          if (id && e?.ratingAuto && w) entries[id] = { ...e, rating: autoRating(w, e, entries).value }
        }
        set({ entries, undoCount: undoStack.length })
      },

      normalizeScopes: () => {
        const s = get()
        let changed = 0
        const entries = { ...s.entries }
        for (const e of Object.values(s.entries)) {
          if (!e.seasonScope?.length) continue
          const w = s.works[e.workId]
          if (!w?.episodes?.length) continue
          const released = releasedSeasons(w)
          if (released.length && released.every((x) => e.seasonScope!.includes(x))) {
            entries[e.workId] = { ...e, seasonScope: undefined }
            changed++
          }
        }
        if (changed) set({ entries })
        return changed
      },

      detachExtra: (seriesId, childId) => {
        const s = get()
        const series = s.works[seriesId]
        const child = s.works[childId]
        if (!series?.episodes) return
        snapshot(`„${child?.title ?? 'Extra'}“ von der Serie gelöst`, s)
        const extraId = `x_${childId}`
        // Auch aufgeteilte OVAs (mehrere Zeilen desselben Werks)
        const ids = new Set([extraId, ...series.episodes.filter((e) => e.extraWorkId === childId).map((e) => e.id)])
        const seriesEntry = s.entries[seriesId]
        const wasSeen = !!seriesEntry?.episodesSeen.some((id) => ids.has(id))
        const wasPlanned = !!seriesEntry?.plannedExtras?.includes(childId)
        const entries = { ...s.entries }
        if (seriesEntry) {
          const planned = seriesEntry.plannedExtras?.filter((id) => id !== childId)
          entries[seriesId] = {
            ...seriesEntry,
            episodesSeen: seriesEntry.episodesSeen.filter((id) => !ids.has(id)),
            plannedExtras: planned?.length ? planned : undefined,
          }
        }
        // Gesehenes bzw. Geplantes wieder als eigenen Eintrag führen, damit nichts verloren geht
        if (child && (wasSeen || wasPlanned) && !entries[childId]) {
          entries[childId] = { ...newEntry(childId, wasSeen ? 'abgeschlossen' : 'geplant') }
        }
        set({
          works: { ...s.works, [seriesId]: { ...series, episodes: series.episodes.filter((e) => !ids.has(e.id)) } },
          entries,
          undoCount: undoStack.length,
        })
      },

      splitExtra: (seriesId, childId, parts) => {
        const s = get()
        const series = s.works[seriesId]
        const rows = series?.episodes?.filter((e) => e.extraWorkId === childId) ?? []
        if (!series?.episodes || !rows.length || parts.length < 2) return
        snapshot('OVA in Folgen aufgeteilt', s)
        const base = rows[0]!
        const title = s.works[childId]?.title ?? base.extraTitle ?? base.name
        const newRows: Episode[] = parts.map((p, i) => ({
          id: `x_${childId}_p${i + 1}`,
          season: base.season,
          number: null,
          name: p.name,
          airdate: p.airdate,
          runtime: base.runtime,
          extraWorkId: childId,
          extraKind: base.extraKind,
          extraAltTitles: [title, ...(base.extraAltTitles ?? [])],
          extraPending: base.extraPending,
          extraGroup: base.extraGroup,
          extraOrder: base.extraOrder,
          extraPart: i + 1,
          extraParts: parts.length,
          extraTitle: title,
          extraSplitChecked: 2,
        }))
        const oldIds = new Set(rows.map((e) => e.id))
        // Gesehen bleibt gesehen: ganze OVA gesehen → alle Teile gesehen
        const entries = { ...s.entries }
        const own = entries[seriesId]
        if (own && own.episodesSeen.some((id) => oldIds.has(id))) {
          entries[seriesId] = {
            ...own,
            episodesSeen: [...own.episodesSeen.filter((id) => !oldIds.has(id)), ...newRows.map((e) => e.id)],
          }
        }
        set({
          works: {
            ...s.works,
            [seriesId]: { ...series, episodes: [...series.episodes.filter((e) => e.extraWorkId !== childId), ...newRows] },
          },
          entries,
          undoCount: undoStack.length,
        })
      },

      joinExtra: (seriesId, childId) => {
        const s = get()
        const series = s.works[seriesId]
        const rows = series?.episodes?.filter((e) => e.extraWorkId === childId) ?? []
        if (!series?.episodes || rows.length < 2) return
        snapshot('OVA wieder als eine Zeile', s)
        const base = rows[0]!
        const one: Episode = {
          ...base,
          id: `x_${childId}`,
          name: base.extraTitle ?? s.works[childId]?.title ?? base.name,
          airdate: undefined,
          extraOrder: Math.floor(base.extraOrder ?? 0) || undefined,
          extraPart: undefined,
          extraParts: undefined,
          extraNoSplit: true,
        }
        const oldIds = new Set(rows.map((e) => e.id))
        const entries = { ...s.entries }
        const own = entries[seriesId]
        if (own && own.episodesSeen.some((id) => oldIds.has(id))) {
          const all = rows.every((e) => own.episodesSeen.includes(e.id))
          entries[seriesId] = {
            ...own,
            episodesSeen: [...own.episodesSeen.filter((id) => !oldIds.has(id)), ...(all ? [one.id] : [])],
          }
        }
        set({
          works: { ...s.works, [seriesId]: { ...series, episodes: [...series.episodes.filter((e) => !oldIds.has(e.id)), one] } },
          entries,
          undoCount: undoStack.length,
        })
      },

      markExtraTried: (seriesId, childId) => {
        const s = get()
        const series = s.works[seriesId]
        if (!series?.episodes) return
        set({
          works: {
            ...s.works,
            [seriesId]: {
              ...series,
              episodes: series.episodes.map((e) => (e.extraWorkId === childId ? { ...e, extraSplitChecked: 2 } : e)),
            },
          },
        })
      },

      moveExtraEpisode: (seriesId, episodeId, afterSeason) => {
        const s = get()
        const series = s.works[seriesId]
        if (!series?.episodes) return
        snapshot('In andere Staffel verschoben', s)
        set({
          works: {
            ...s.works,
            [seriesId]: {
              ...series,
              episodes: series.episodes.map((e) => (e.id === episodeId ? { ...e, season: afterSeason } : e)),
            },
          },
          undoCount: undoStack.length,
        })
      },

      toggleEpisode: (workId, episodeId, seen) => {
        const s = get()
        const entry = s.entries[workId]
        if (!entry) return
        snapshot(seen ? 'Folge abgehakt' : 'Folge zurückgesetzt', s)
        const set_ = new Set(entry.episodesSeen)
        if (seen) set_.add(episodeId)
        else set_.delete(episodeId)
        set({
          entries: {
            ...s.entries,
            [workId]: { ...entry, episodesSeen: [...set_], lastActivity: todayISO() },
          },
          undoCount: undoStack.length,
        })
      },

      setSeasonSeen: (workId, season, seen) => {
        const s = get()
        const entry = s.entries[workId]
        const work = s.works[workId]
        if (!entry || !work?.episodes) return
        snapshot(seen ? 'Staffel als gesehen markiert' : 'Staffel zurückgesetzt', s)
        const ids = work.episodes.filter((e) => e.season === season).map((e) => e.id)
        const set_ = new Set(entry.episodesSeen)
        for (const id of ids) {
          if (seen) set_.add(id)
          else set_.delete(id)
        }
        set({
          entries: {
            ...s.entries,
            [workId]: { ...entry, episodesSeen: [...set_], lastActivity: todayISO() },
          },
          undoCount: undoStack.length,
        })
      },

      removeEntry: (workId) => {
        const s = get()
        const entry = s.entries[workId]
        if (!entry) return
        snapshot('Eintrag entfernt', s)
        const work = s.works[workId]
        const { [workId]: _, ...rest } = s.entries
        set({
          entries: rest,
          trash: [
            {
              id: uid('tr_'),
              kind: 'entry',
              label: work?.title ?? workId,
              deletedAt: nowISO(),
              payload: entry,
            },
            ...s.trash,
          ],
          undoCount: undoStack.length,
        })
      },

      addCollection: (c) => {
        snapshot('Sammlung angelegt', get())
        set((s) => ({ collections: [c, ...s.collections], undoCount: undoStack.length }))
      },

      updateCollection: (id, patch) => {
        set((s) => ({
          collections: s.collections.map((c) =>
            c.id === id
              ? typeof patch === 'function'
                ? { ...patch(c), updatedAt: nowISO() }
                : { ...c, ...patch, updatedAt: nowISO() }
              : c,
          ),
        }))
      },

      removeCollection: (id) => {
        const s = get()
        const col = s.collections.find((c) => c.id === id)
        if (!col) return
        snapshot('Sammlung entfernt', s)
        set({
          collections: s.collections.filter((c) => c.id !== id),
          trash: [
            { id: uid('tr_'), kind: 'collection', label: col.title, deletedAt: nowISO(), payload: col },
            ...s.trash,
          ],
          undoCount: undoStack.length,
        })
      },

      addNews: (items) => {
        const s = get()
        const existing = new Set(s.news.map((n) => n.dedupeKey))
        const fresh = items.filter((n) => !existing.has(n.dedupeKey))
        if (fresh.length) set({ news: [...fresh, ...s.news] })
        return fresh.length
      },

      patchNews: (id, patch) => {
        set((s) => ({ news: s.news.map((n) => (n.id === id ? { ...n, ...patch } : n)) }))
      },

      markAllNewsRead: () => {
        set((s) => ({ news: s.news.map((n) => ({ ...n, read: true })) }))
      },

      addNewsSub: (sub) =>
        set((s) =>
          s.newsSubs.some(
            (x) => (sub.workId && x.workId === sub.workId) || x.label === sub.label,
          )
            ? s
            : { newsSubs: [...s.newsSubs, sub] },
        ),
      updateNewsSub: (id, patch) =>
        set((s) => ({
          newsSubs: s.newsSubs.map((x) => (x.id === id ? { ...x, ...patch } : x)),
        })),
      removeNewsSub: (id) =>
        set((s) => ({ newsSubs: s.newsSubs.filter((x) => x.id !== id) })),
      setFeedSources: (sources) => set({ feedSources: sources }),
      setLastFeedFetch: (iso) => set({ lastFeedFetch: iso }),
      setApiConfig: (patch) =>
        set((s) => ({ apiConfig: { ...s.apiConfig, ...patch } })),

      restoreFromTrash: (id) => {
        const s = get()
        const item = s.trash.find((t) => t.id === id)
        if (!item) return
        if (item.kind === 'entry') {
          const entry = item.payload as LibraryEntry
          set({
            entries: { ...s.entries, [entry.workId]: entry },
            trash: s.trash.filter((t) => t.id !== id),
          })
        } else if (item.kind === 'collection') {
          set({
            collections: [item.payload as Collection, ...s.collections],
            trash: s.trash.filter((t) => t.id !== id),
          })
        }
      },

      purgeTrashItem: (id) =>
        set((s) => ({ trash: s.trash.filter((t) => t.id !== id) })),
      emptyTrash: () => set({ trash: [] }),

      setFeedConfig: (patch) =>
        set((s) => ({ feedConfig: { ...s.feedConfig, ...patch } })),
      setSpoilerProfile: (patch) =>
        set((s) => ({ spoilerProfile: { ...s.spoilerProfile, ...patch } })),
      setProfile: (patch) => set((s) => ({ profile: { ...s.profile, ...patch } })),
      setBadges: (badges, undoLabel) => {
        if (undoLabel) {
          undoStack.push({ label: undoLabel, badges: get().profile.badges })
          if (undoStack.length > 25) undoStack.shift()
        }
        set((s) => ({ profile: { ...s.profile, badges: badges.length ? badges : undefined }, undoCount: undoStack.length }))
      },
      saveFilter: (name, params) =>
        set((s) => ({
          savedFilters: [...s.savedFilters, { id: uid('f_'), name, params }],
        })),
      removeSavedFilter: (id) =>
        set((s) => ({ savedFilters: s.savedFilters.filter((f) => f.id !== id) })),
      addImportReport: (r) =>
        set((s) => ({ importReports: [r, ...s.importReports].slice(0, 10) })),
      setLastRadarRun: (iso) => set({ lastRadarRun: iso }),

      undo: () => {
        const snap = undoStack.pop()
        if (!snap) return null
        if ('badges' in snap) set((s) => ({ profile: { ...s.profile, badges: snap.badges }, undoCount: undoStack.length }))
        else set({ ...snap.data, undoCount: undoStack.length })
        return snap.label
      },

      addUniverse: (universe, works) => {
        snapshot('Universum hinzugefügt', get())
        const merged = { ...get().works }
        for (const w of works) if (!merged[w.id]) merged[w.id] = w
        set((s) => ({
          works: merged,
          universes: [universe, ...s.universes.filter((u) => u.id !== universe.id)],
          undoCount: undoStack.length,
        }))
      },

      updateUniverse: (id, fn) =>
        set((s) => ({ universes: s.universes.map((u) => (u.id === id ? fn(u) : u)) })),

      addFriend: (friend) =>
        set((s) =>
          s.friends.some((f) => f.token === friend.token)
            ? s
            : { friends: [...s.friends, friend] },
        ),
      updateFriend: (id, patch) =>
        set((s) => ({ friends: s.friends.map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
      removeFriend: (id) => set((s) => ({ friends: s.friends.filter((f) => f.id !== id) })),
      setLibraryPrefs: (patch) =>
        set((s) => ({ libraryPrefs: { ...s.libraryPrefs, ...patch } })),

      removeUniverse: (id) => {
        const s = get()
        const u = s.universes.find((x) => x.id === id)
        if (!u) return
        snapshot('Universum entfernt', s)
        // Werke des Universums nur entfernen, wenn sie nicht in der Bibliothek sind
        const works = { ...s.works }
        for (const wid of u.workIds) {
          if (!s.entries[wid] && works[wid]?.universeId === id) delete works[wid]
        }
        set({
          works,
          universes: s.universes.filter((x) => x.id !== id),
          undoCount: undoStack.length,
        })
      },

      // Beispieldaten ergänzen (vorhandene eigene Einträge bleiben unberührt)
      loadDemoData: () => {
        const s = get()
        snapshot('Beispieldaten geladen', s)
        set({
          works: { ...seededWorksRecord, ...s.works },
          entries: { ...seededEntriesRecord, ...s.entries },
          collections: [
            ...s.collections,
            ...seedCollections.filter((c) => !s.collections.some((x) => x.id === c.id)),
          ],
          news: [...s.news, ...seedNews.filter((n) => !s.news.some((x) => x.id === n.id))],
          universes: [
            ...s.universes,
            ...(s.universes.some((u) => u.id === seedUniverse.id) ? [] : [seedUniverse]),
          ],
          undoCount: undoStack.length,
        })
      },

      removeDemoData: () => {
        const s = get()
        snapshot('Demodaten entfernt', s)
        const demoWorkIds = new Set(
          Object.values(s.works).filter((w) => w.isDemo).map((w) => w.id),
        )
        const works = Object.fromEntries(
          Object.entries(s.works).filter(([id]) => !demoWorkIds.has(id)),
        )
        const entries = Object.fromEntries(
          Object.entries(s.entries).filter(([id]) => !demoWorkIds.has(id)),
        )
        set({
          works,
          entries,
          news: s.news.filter((n) => !n.isDemo),
          universes: s.universes.filter((u) => !u.isDemo),
          collections: s.collections.filter(
            (c) => !['col_tier', 'col_rank', 'col_stack'].includes(c.id),
          ),
          newsSubs: s.newsSubs.filter((x) => !x.workId || !demoWorkIds.has(x.workId)),
          undoCount: undoStack.length,
        })
      },

      resetAll: () => {
        undoStack.length = 0
        set({
          works: {},
          entries: {},
          collections: [],
          news: [],
          universes: [],
          feedConfig: defaultFeedConfig,
          feedSources: defaultFeedSources,
          newsSubs: [],
          spoilerProfile: defaultSpoilerProfile,
          profile: defaultProfile,
          trash: [],
          importReports: [],
          savedFilters: [],
          libraryPrefs: defaultLibraryPrefs,
          friends: [],
          lastRadarRun: undefined,
          lastFeedFetch: undefined,
          undoCount: 0,
        })
      },

      importAll: (json) => {
        try {
          const data = JSON.parse(json)
          if (!data || typeof data !== 'object' || !data.works || !data.entries) {
            return { ok: false, message: 'Datei enthält kein Medienradar-Export-Format.' }
          }
          snapshot('Datenimport', get())
          set({
            works: data.works,
            entries: data.entries,
            collections: data.collections ?? [],
            news: data.news ?? [],
            universes: data.universes ?? [],
            newsSubs: data.newsSubs ?? [],
            friends: data.friends ?? [],
            feedSources: data.feedSources ?? defaultFeedSources,
            feedConfig: data.feedConfig ?? defaultFeedConfig,
            spoilerProfile: data.spoilerProfile ?? defaultSpoilerProfile,
            profile: data.profile ?? defaultProfile,
            // ältere Exporte kennen die Ansicht der Bibliothek noch nicht
            ...(data.libraryPrefs ? { libraryPrefs: data.libraryPrefs } : {}),
            ...(data.savedFilters ? { savedFilters: data.savedFilters } : {}),
            undoCount: undoStack.length,
          })
          return { ok: true, message: 'Export erfolgreich wiederhergestellt.' }
        } catch {
          return { ok: false, message: 'JSON konnte nicht gelesen werden.' }
        }
      },
    }),
    {
      name: 'medienradar-v1',
      version: 3,
      storage: createJSONStorage(() => packedStorage),
      // v1 → v2: Kalender entfernt; News-Abos, RSS-Quellen, API-Konfiguration neu
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Record<string, unknown>
        delete p.planSlots
        if (!p.newsSubs) p.newsSubs = []
        if (!p.feedSources) p.feedSources = defaultFeedSources
        if (!p.apiConfig) p.apiConfig = defaultApiConfig
        // v3: Freunde und Ansichts-Vorlieben der Bibliothek
        if (!p.friends) p.friends = []
        if (!p.libraryPrefs) p.libraryPrefs = { sort: 'aktiv', grouped: true, view: 'karten' }
        return p
      },
      partialize: (s) => {
        const { undoCount, ...rest } = s as unknown as Record<string, unknown>
        return rest
      },
    },
  ),
)

export function exportAllJSON(): string {
  const s = useStore.getState()
  return JSON.stringify(
    {
      exportedAt: nowISO(),
      app: 'Medienradar',
      works: s.works,
      entries: s.entries,
      collections: s.collections,
      news: s.news,
      universes: s.universes,
      newsSubs: s.newsSubs,
      friends: s.friends,
      feedSources: s.feedSources,
      feedConfig: s.feedConfig,
      spoilerProfile: s.spoilerProfile,
      profile: s.profile,
      importReports: s.importReports,
      libraryPrefs: s.libraryPrefs,
      savedFilters: s.savedFilters,
    },
    null,
    2,
  )
}
