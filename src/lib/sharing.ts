// Teilen von Sammlungen per Link (F06). Veröffentlicht wird ein
// Schnappschuss der Sammlung – ausschließlich Titel, Beschreibung, Stufen
// und Einträge. Bibliotheksstatus, Fortschritt und Notizen gehören nicht
// dazu: Eine geteilte Tierliste legt nie die private Bibliothek offen.

import { localStateBelongsTo, useAuth } from './auth'
import { badgeLines, badgesFor, badgesOfWork } from './badges'
import { collectionLines } from './collectionText'
import { useStore } from './store'
import { supabase, SUPABASE_URL } from './supabase'
import type {
  BadgeItem,
  Collection,
  CollectionKind,
  CollectionRefType,
  EntryStatus,
  LibraryEntry,
  LibraryPrefs,
  MediaType,
  Profile,
  Tier,
  Work,
} from './types'
import { SECTION_DEFS, sectionPrefOf, type SectionPrefs } from './statusSections'
import { MEDIA_TYPE_LABEL, STATUS_LABEL } from './types'
import {
  approxText,
  announcedSeasons,
  announcementLabel,
  episodeLabel,
  extraBadge,
  extrasSummary,
  extraText,
  formatDate,
  formatRating,
  nextEpisode,
  isSubEntry,
  nowISO,
  pendingBadge,
  pendingExtras,
  pendingText,
  scopeInfo,
  subBadges,
  excludedBadge,
  excludedText,
  waitText,
  shelfType,
  detailRatings,
  detailRatingsText,
  seasonAverage,
  uid,
  plannedParts,
  waitingReason,
  seriesKindLabel,
  routesSummary,
  todayISO,
} from './utils'

export interface SharedItem {
  id: string
  refType: CollectionRefType
  label: string
  sublabel?: string
  image?: string
  tierId?: string | null
  position: number
  reason?: string
  tiedWithPrev?: boolean
}

export interface SharedSnapshot {
  version: 1
  kind: CollectionKind
  title: string
  description?: string
  ownerName: string
  tiers: Tier[]
  items: SharedItem[]
}

// Nicht erratbares Token (192 Bit Zufall, URL-sicher)
export function newShareToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function isStrongToken(token: string | null | undefined): token is string {
  return !!token && token.length >= 32
}

export function shareUrl(token: string): string {
  return `${window.location.origin}${window.location.pathname}#/s/${token}`
}

export function buildSnapshot(
  c: Collection,
  works: Record<string, Work>,
  ownerName: string,
): SharedSnapshot {
  return {
    version: 1,
    kind: c.kind,
    title: c.title,
    description: c.description,
    ownerName,
    tiers: c.tiers,
    items: c.items.map((i) => ({
      id: i.id,
      refType: i.refType,
      label: i.label,
      sublabel: i.sublabel,
      // Cover des Werks einbetten, damit die Ansicht ohne den Katalog des
      // Besitzers auskommt
      image: i.image ?? (i.workId ? works[i.workId]?.image : undefined),
      tierId: i.tierId,
      position: i.position,
      reason: i.reason,
      tiedWithPrev: i.tiedWithPrev,
    })),
  }
}

export async function publishCollection(
  c: Collection,
  token: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = useAuth.getState().session
  if (!session) return { ok: false, error: 'Zum Teilen bitte zuerst anmelden.' }
  const s = useStore.getState()
  const { error } = await supabase.from('shared_collections').upsert({
    token,
    owner: session.user.id,
    title: c.title.slice(0, 200) || 'Sammlung',
    data: buildSnapshot(c, s.works, s.profile.displayName || 'Jemand'),
    updated_at: new Date().toISOString(),
  })
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

// Link widerrufen: Der Schnappschuss wird vom Server gelöscht. Bereits
// kopierte Sammlungen lassen sich dadurch nicht zurückholen.
export async function unpublishToken(token: string): Promise<{ ok: boolean; error?: string }> {
  const session = useAuth.getState().session
  if (!session) return { ok: true } // ohne Konto wurde nie etwas veröffentlicht
  const { error } = await supabase.from('shared_collections').delete().eq('token', token)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

export async function fetchShared(
  token: string,
): Promise<{ snapshot?: SharedSnapshot; updatedAt?: string; error?: string }> {
  const { data, error } = await supabase.rpc('get_shared_collection', { p_token: token })
  if (error) return { error: error.message }
  const row = Array.isArray(data) ? data[0] : data
  if (!row) return {}
  return { snapshot: row.data as SharedSnapshot, updatedAt: row.updated_at as string }
}

// Geteilte Sammlung als eigene, private Kopie anlegen
export function snapshotToCollection(snap: SharedSnapshot): Collection {
  const tierMap = new Map(snap.tiers.map((t) => [t.id, uid('t_')]))
  return {
    id: uid('col_'),
    kind: snap.kind,
    title: `${snap.title} (Kopie)`,
    description: snap.description,
    visibility: 'privat',
    shareToken: null,
    tiers: snap.tiers.map((t) => ({ ...t, id: tierMap.get(t.id)! })),
    items: snap.items.map((i) => ({
      id: uid('ci_'),
      refType: i.refType,
      label: i.label,
      sublabel: i.sublabel,
      image: i.image,
      tierId: i.tierId ? (tierMap.get(i.tierId) ?? null) : null,
      position: i.position,
      reason: i.reason,
      tiedWithPrev: i.tiedWithPrev,
    })),
    createdAt: nowISO(),
    updatedAt: nowISO(),
  }
}

// ─── Teilbares Profil ─────────────────────────────────────────────────────
// Ein Schnappschuss je Konto: Name, Kurzbeschreibung, freigegebene
// Bibliothek, „öffentliche“ Sammlungen und geteilte Tagebucheinträge.
// Private Notizen, Wiedereinstiegskarten und Besitzangaben sind nie dabei.

export interface ProfileLibraryItem {
  title: string
  type: MediaType
  year?: number
  image?: string
  genres?: string[]
  status: EntryStatus
  favorite?: boolean
  rating?: number
  scope?: string // z. B. „Staffel 1–2“ (Kachel: „Nur Staffel 1–2“)
  scopeRest?: string // z. B. „Staffel 2 geplant“
  scopeText?: string // ausformuliert, z. B. „nur Staffel 1–2 zählt für mich – Staffel 3–8 bewusst ausgelassen“
  extras?: { badge: string; text: string }[] // „+ Film ✓“ / „inkl. Film „El Camino“ (gesehen)“
  announced?: string // „Staffel 3 angekündigt“ – noch nicht erschienen
  pending?: { badge: string; text: string } // vorgemerkte Filme/OVAs, noch nicht verfügbar
  subs?: { badge: string; text: string } // Ableger, die unter dieser Serie stehen
  excluded?: { badge: string; text: string } // Filme der Reihe, die bewusst nicht dazugehören
  kindNote?: string // z. B. „Spielereihe“ (ganze Reihe als ein Eintrag)
  waiting?: string // eigener Wartegrund, z. B. „Staffel 2 angekündigt · erscheint voraussichtlich Juli 2026“
  plan?: string // eigenes Vorhaben, z. B. „will noch die alternative Route schauen“
  planned?: { badge: string; text: string; kind?: 'staffel' | 'teil' | 'extra' }[] // geplante Staffeln / Filme / Bücher der Reihe
  detail?: { badge: string; text: string } // Einzelbewertungen (Staffeln, OVAs, Filme)
  ratingAvg?: boolean // Bewertung = Durchschnitt der Einzelbewertungen
  progress?: string // nur wenn für den Eintrag freigegeben
  startDate?: string
  endDate?: string
  // Freigegebene Details – nur dann ist der Eintrag im Profil anklickbar
  details?: ProfileItemDetails
  stickers?: { emoji: string; title: string }[] // Abzeichen („Lieblingsanime“)
  // Für die Abschnitte nach Status: wartet (eigener Grund oder Neues angekündigt),
  // nur teilweise geplant (Staffel, Film der Reihe, Vorhaben …)
  isWaiting?: boolean
  partlyPlanned?: boolean
  // Nur im Profil für Freunde: wann sich Status, Bewertung bzw. Fortschritt zuletzt
  // geändert haben (Tagesdatum) – für „Neues von Freunden“
  act?: { status?: string; rated?: string; seen?: string }
}

export interface ProfileItemDetails {
  review?: string // Bewertungstext
  tags?: string[]
  ratings?: { label: string; rating: number }[] // Staffeln, OVAs, Filme einzeln
  // Ableger, Filme einer Reihe, Bände … mit eigenem Status und eigener Bewertung
  parts?: { title: string; group?: string; status: EntryStatus; rating?: number; review?: string }[]
  // Routen, Meilensteine und das eigene Abschlussziel mit Checkliste
  routes?: string
  milestones?: string
  goal?: { description?: string; items: { text: string; done: boolean; optional?: boolean }[] }
}

// Was andere sehen dürfen: Status (und „Warten“) einzeln abschaltbar
export type ShareGroup = EntryStatus | 'warten'
export const SHARE_GROUPS: { key: ShareGroup; label: string }[] = [
  { key: 'aktiv', label: 'Aktiv' },
  { key: 'warten', label: 'Warten' },
  { key: 'pausiert', label: 'Pausiert' },
  { key: 'geplant', label: 'Geplant' },
  { key: 'abgeschlossen', label: 'Abgeschlossen' },
  { key: 'gelegentlich', label: 'Gelegentlich' },
  { key: 'abgebrochen', label: 'Abgebrochen' },
]

export function statusShared(
  shareStatuses: Partial<Record<ShareGroup, boolean>> | undefined,
  status: EntryStatus,
  waiting: boolean,
): boolean {
  if (shareStatuses?.[status] === false) return false
  if (waiting && shareStatuses?.warten === false) return false
  return true
}

// Bewertungstext im Profil höchstens so lang (die Seite bleibt schnell)
export const REVIEW_MAX = 3000

export interface SharedBadge {
  id: string
  title: string
  emoji: string
  color: string
  items: { id: string; refType: BadgeItem['refType']; label: string; sublabel?: string; image?: string; reason?: string }[]
}

export interface ProfileSnapshot {
  version: 1
  audience?: ProfileAudience
  handle?: string // Nutzername (nur im Profil für Freunde)
  displayName: string
  bio: string
  accent: string
  wholeLibrary: boolean
  library: ProfileLibraryItem[]
  collections: SharedSnapshot[]
  badges?: SharedBadge[] // Lieblinge, ganz oben im Profil
  // Anordnung der Bibliothek im Profil (Abschnitte nach Status) – fehlt = keine
  layout?: { sections: SectionPrefs; onlyThere?: boolean }
  diary: { workTitle: string; date: string; text: string }[]
  text: string // Textfassung für KI-Assistenten (Markdown)
}

export const PROFILE_TYPE_ORDER: MediaType[] = [
  'anime', 'serie', 'film', 'spiel', 'visualnovel',
  'manga', 'lightnovel', 'webnovel', 'buch', 'comic',
]

const TYPE_PLURAL: Record<MediaType, string> = {
  anime: 'Anime',
  serie: 'Serien',
  film: 'Filme',
  spiel: 'Videospiele',
  visualnovel: 'Visual Novels',
  manga: 'Manga',
  lightnovel: 'Light Novels',
  webnovel: 'Web Novels',
  buch: 'Bücher',
  comic: 'Comics',
}

export function typePlural(t: MediaType): string {
  return TYPE_PLURAL[t]
}

// Für wen der Schnappschuss ist: bestätigte Freunde sehen zusätzlich
// Sammlungen mit „Nur Freunde“, Link-Besucher nur „Öffentlich“.
export type ProfileAudience = 'freunde' | 'link'

export function collectionVisibleTo(v: Collection['visibility'], audience: ProfileAudience): boolean {
  return v === 'oeffentlich' || (audience === 'freunde' && v === 'freunde')
}

// Anordnung im Profil: wie die Bibliothek (folgt ihr) oder eigene Einstellung
export function profileLayout(profile: Profile, libraryPrefs: LibraryPrefs): ProfileSnapshot['layout'] {
  const fromLibrary = profile.profileSectionsMode === 'bibliothek'
  const raw = fromLibrary ? libraryPrefs.statusSections : profile.profileSections
  const sections: SectionPrefs = {}
  for (const d of SECTION_DEFS) {
    const p = sectionPrefOf(raw, d.status, fromLibrary ? libraryPrefs.activeTop : undefined)
    if (p.mode !== 'aus') sections[d.status] = p
  }
  if (!Object.keys(sections).length) return undefined
  const onlyThere = fromLibrary ? libraryPrefs.statusOnlyThere : profile.profileSectionsOnlyThere
  return { sections, onlyThere: onlyThere || undefined }
}

export function buildProfileSnapshot(audience: ProfileAudience = 'link'): ProfileSnapshot {
  const s = useStore.getState()
  const wholeLibrary = !!s.profile.shareLibrary

  const shareStatuses = s.profile.shareStatuses
  // Status bzw. „Warten“, die du nicht zeigen willst, fallen ganz raus
  const visibleStatus = (e: LibraryEntry) =>
    statusShared(shareStatuses, e.status, !!waitingReason(s.works[e.workId], e))
  const shownBadges = badgesFor(s.profile.badges, s.profile.badgesVisibility, audience)
  const library: ProfileLibraryItem[] = Object.values(s.entries)
    // Ableger stehen unter ihrer Serie (siehe `subs`), nicht als eigener Eintrag
    .filter(
      (e) =>
        (wholeLibrary || e.visibility.listed) && s.works[e.workId] && !isSubEntry(e, s.entries) && visibleStatus(e),
    )
    .map((e) => {
      const w = s.works[e.workId]!
      const showDetails = !!(s.profile.shareDetails || e.visibility.details)
      const subList = Object.values(s.entries)
        .filter((x) => x.parentWorkId === w.id && s.works[x.workId] && visibleStatus(x))
        .sort((a, b) => (a.subOrder ?? 0) - (b.subOrder ?? 0))
      let progress: string | undefined
      if (e.visibility.progress) {
        const next = nextEpisode(w, e)
        if (e.status === 'gelegentlich') progress = approxText(w, e)
        else if (next) progress = `bis vor ${episodeLabel(next)}`
        else if (e.unitProgress != null)
          progress = `${e.unitProgress}${w.totalUnits ? ` / ${w.totalUnits}` : ''} ${w.unitLabel ?? ''}`.trim()
      }
      const scope = scopeInfo(w, e)
      const extras = extrasSummary(w, e).map((x) => ({ badge: extraBadge(x), text: extraText(x) }))
      return {
        title: w.title,
        type: shelfType(w, e),
        year: w.year,
        image: w.image,
        genres: w.genres.slice(0, 6),
        status: e.status,
        favorite: e.favorite || undefined,
        stickers: (() => {
          const list = badgesOfWork(shownBadges, w.id)
          return list.length ? list.map((b) => ({ emoji: b.emoji, title: b.title })) : undefined
        })(),
        rating: e.rating,
        scope: scope?.badge,
        scopeRest: scope?.restBadge,
        scopeText: scope?.text,
        extras: extras.length ? extras : undefined,
        subs: (() => {
          if (!subList.length) return undefined
          const groups = subBadges(subList, s.works)
          return { badge: groups.map((g) => g.badge).join(' · '), text: groups.map((g) => g.text).join('; ') }
        })(),
        kindNote: w.isCollection ? seriesKindLabel(w.type) : undefined,
        waiting: waitText(e),
        plan: e.planNote,
        planned: (() => {
          const list = plannedParts(w, e, s.entries, s.works).filter(
            (p) => p.kind === 'staffel' || p.kind === 'extra' || (p.kind === 'teil' && e.status !== 'geplant'),
          )
          return list.length ? list.map((p) => ({ badge: p.badge, text: p.text, kind: p.kind as 'staffel' | 'teil' | 'extra' })) : undefined
        })(),
        ratingAvg: e.ratingAuto || undefined,
        detail: (() => {
          const text = detailRatingsText(w, e)
          if (!text) return undefined
          const avg = seasonAverage(e)
          const n = detailRatings(w, e).length
          return { badge: avg != null ? `Ø Staffeln ${formatRating(avg)}` : `${n} einzeln bewertet`, text }
        })(),
        excluded: e.excludedParts?.length
          ? { badge: excludedBadge(e.excludedParts)!, text: excludedText(e.excludedParts)! }
          : undefined,
        pending: (() => {
          const list = pendingExtras(w, e)
          return list.length ? { badge: pendingBadge(list)!, text: pendingText(list)! } : undefined
        })(),
        announced:
          e.status !== 'abgebrochen' && e.status !== 'gelegentlich' && !(e.seasonScope?.length && e.scopeRest === 'ausgelassen')
            ? announcementLabel(announcedSeasons(w))
            : undefined,
        progress,
        act:
          audience === 'freunde'
            ? {
                status:
                  e.statusAt ??
                  (e.status === 'abgeschlossen' ? e.endDate : e.status === 'aktiv' ? e.startDate : undefined) ??
                  // aus einem Import: erst wieder melden, wenn sich etwas ändert
                  (e.quiet ? undefined : e.addedAt?.slice(0, 10)),
                rated: e.rating != null ? e.ratedAt : undefined,
                seen: progress && e.status === 'aktiv' ? e.lastActivity : undefined,
              }
            : undefined,
        // In den Details sind die Daten immer dabei
        startDate: e.visibility.dates || showDetails ? e.startDate : undefined,
        endDate: e.visibility.dates || showDetails ? e.endDate : undefined,
        isWaiting: waitingReason(w, e) ? true : undefined,
        partlyPlanned: e.status !== 'geplant' && plannedParts(w, e, s.entries, s.works).length > 0 ? true : undefined,
        details: showDetails
          ? {
              review: e.review?.trim() ? e.review.trim().slice(0, REVIEW_MAX) : undefined,
              tags: e.tags.length ? e.tags : undefined,
              ratings: (() => {
                const list = detailRatings(w, e).map((d) => ({ label: d.label, rating: d.rating }))
                return list.length ? list : undefined
              })(),
              parts: subList.length
                ? subList.map((x) => ({
                    title: s.works[x.workId]!.title,
                    group: x.subGroup?.trim() || undefined,
                    status: x.status,
                    rating: x.rating,
                    review: x.review?.trim() ? x.review.trim().slice(0, REVIEW_MAX) : undefined,
                  }))
                : undefined,
              routes: routesSummary(e.routes),
              milestones: e.milestones.length
                ? `${e.milestones.filter((m) => m.done).length}/${e.milestones.length}: ${e.milestones
                    .map((m) => `${m.done ? '✓' : 'offen:'} ${m.text}`)
                    .join('; ')}`
                : undefined,
              goal:
                e.completionGoal && (e.completionGoal.description?.trim() || e.completionGoal.items.length)
                  ? {
                      description: e.completionGoal.description?.trim() || undefined,
                      items: e.completionGoal.items.slice(0, 40).map((i) => ({
                        text: i.text.slice(0, 160),
                        done: i.done,
                        optional: i.required ? undefined : true,
                      })),
                    }
                  : undefined,
            }
          : undefined,
      }
    })
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title))

  const ownerName = s.profile.displayName || 'Jemand'
  // Sammlungen: wie je Sammlung eingestellt, alle (außer ausgenommenen) oder keine
  const mode = s.profile.collectionsMode ?? 'einzeln'
  const collections = s.collections
    .filter((c) =>
      mode === 'keine' ? false : mode === 'alle' ? !c.profileHidden : collectionVisibleTo(c.visibility, audience),
    )
    .map((c) => buildSnapshot(c, s.works, ownerName))

  const diary = Object.values(s.entries).flatMap((e) =>
    e.diary
      .filter((d) => d.shared)
      .map((d) => ({ workTitle: s.works[e.workId]?.title ?? '', date: d.date, text: d.text })),
  )

  const snap: ProfileSnapshot = {
    version: 1,
    audience,
    displayName: ownerName,
    bio: s.profile.bio,
    accent: s.profile.accent,
    wholeLibrary,
    library,
    collections,
    badges: shownBadges.length
      ? shownBadges.map((b) => ({
          id: b.id,
          title: b.title,
          emoji: b.emoji,
          color: b.color,
          items: b.items.map((i) => ({
            id: i.id,
            refType: i.refType,
            label: i.label,
            sublabel: i.sublabel,
            image: i.image ?? (i.workId ? s.works[i.workId]?.image : undefined),
            reason: i.reason,
          })),
        }))
      : undefined,
    layout: profileLayout(s.profile, s.libraryPrefs),
    diary,
    text: '',
  }
  snap.text = profileToText(snap)
  return snap
}

// Textfassung des Profils – so aufgebaut, dass ein KI-Assistent daraus
// Geschmack und Vorlieben ablesen kann.
export function profileToText(p: ProfileSnapshot): string {
  const lines: string[] = []
  lines.push(`# Medienprofil von ${p.displayName}`)
  lines.push(`Stand: ${formatDate(todayISO())} · erstellt mit Medienradar`)
  if (p.bio) lines.push('', p.bio)
  lines.push(
    '',
    'Legende: Status = aktiv / pausiert / geplant / abgeschlossen / gelegentlich (immer mal etwas davon, nicht der Reihe nach) / abgebrochen · Bewertung von 1 bis 10 · ★ = Favorit · ' +
      'Umfang = nur diese Staffeln zählen für mich („bewusst ausgelassen“ = nicht weitergeschaut, weil es mir nicht mehr gefallen hat; „will ich noch schauen“ = kommt noch) · ' +
      '„inkl. Film/OVA“ = gehört für mich zur Serie und ist mitgerechnet · ' +
      '„bewusst weggelassen“ (bei Filmreihen) = dieser Film gehört für mich nicht dazu – entweder gesehen und nicht gemocht oder absichtlich ausgelassen · ' +
      '„inkl. Original/Remake/Remaster“ (bei Spielen) = andere Fassung desselben Spiels, mit eigenem Status und ggf. eigener Bewertung.',
  )

  if (p.badges?.length) lines.push('', '## Lieblinge (selbst vergebene Abzeichen)', ...badgeLines(p.badges))

  for (const type of PROFILE_TYPE_ORDER) {
    const items = p.library.filter((i) => i.type === type)
    if (!items.length) continue
    lines.push('', `## ${TYPE_PLURAL[type]} (${items.length})`)
    for (const i of items) {
      const parts = [STATUS_LABEL[i.status].toLowerCase()]
      if (i.kindNote === 'Spielereihe') parts.unshift('ganze Spielereihe als ein Eintrag')
      if (i.rating != null) parts.push(`${formatRating(i.rating)}/10${i.ratingAvg ? ' (Durchschnitt meiner Einzelbewertungen)' : ''}`)
      if (i.scopeText) parts.push(i.scopeText)
      else if (i.scope) parts.push(`Umfang: ${i.scope}`)
      for (const x of i.extras ?? []) parts.push(x.text)
      if (i.announced) parts.push(`${i.announced} (noch nicht erschienen)`)
      if (i.subs) parts.push(i.subs.text)
      if (i.excluded) parts.push(i.excluded.text)
      if (i.waiting) parts.push(`wartet auf: ${i.waiting}`)
      if (i.plan) parts.push(`Vorhaben: ${i.plan}`)
      // Geplante Teile einer Reihe stehen schon bei den Teilen („will ich noch schauen“)
      for (const p of i.planned ?? []) if (!(p.kind === 'teil' && i.subs)) parts.push(p.text)
      if (i.detail) parts.push(`Einzelbewertungen: ${i.detail.text}`)
      if (i.details?.review) {
        // Eine Zeile je Werk – Absätze im Text zusammenziehen
        const r = i.details.review.replace(/\s*\n+\s*/g, ' ')
        parts.push(`meine Meinung: „${r}“`)
      }
      if (i.details?.tags?.length) parts.push(`Tags: ${i.details.tags.join(', ')}`)
      if (i.startDate || i.endDate)
        parts.push(
          `Zeitraum: ${[i.startDate ? `ab ${formatDate(i.startDate)}` : '', i.endDate ? `bis ${formatDate(i.endDate)}` : ''].filter(Boolean).join(' ')}`,
        )
      if (i.details?.parts?.length)
        parts.push(
          `einzeln: ${i.details.parts
            .map((x) => `„${x.title}“ ${STATUS_LABEL[x.status].toLowerCase()}${x.rating != null ? ` ${formatRating(x.rating)}/10` : ''}`)
            .join('; ')}`,
        )
      if (i.details?.routes) parts.push(`Routen: ${i.details.routes}`)
      if (i.details?.milestones) parts.push(`Meilensteine ${i.details.milestones}`)
      if (i.details?.goal) {
        const g = i.details.goal
        parts.push(
          `Abschlussziel${g.description ? `: ${g.description}` : ''}${
            g.items.length ? ` (Checkliste: ${g.items.map((x) => `${x.done ? '✓' : '☐'} ${x.text}${x.optional ? ' (optional)' : ''}`).join('; ')})` : ''
          }`,
        )
      }
      if (i.pending) parts.push(i.pending.text)
      if (i.progress) parts.push(`Fortschritt: ${i.progress}`)
      lines.push(`- ${i.favorite ? '★ ' : ''}${i.title}${i.year ? ` (${i.year})` : ''} – ${parts.join(', ')}`)
    }
  }
  if (!p.library.length) lines.push('', '(Keine Bibliothekseinträge freigegeben.)')

  if (p.collections.length) {
    lines.push('', '## Sammlungen')
    for (const c of p.collections) lines.push('', ...collectionLines(c))
  }

  if (p.diary.length) {
    lines.push('', '## Geteilte Tagebucheinträge')
    for (const d of p.diary) lines.push(`- ${d.workTitle} (${formatDate(d.date)}): ${d.text}`)
  }
  return lines.join('\n')
}

export function profileUrl(token: string): string {
  return `${window.location.origin}${window.location.pathname}#/p/${token}`
}

// Reine Textadresse – lesbar für Assistenten, die keine JavaScript-Seiten öffnen
export function profileTextUrl(token: string): string {
  return `${SUPABASE_URL}/functions/v1/profile?t=${token}`
}

export async function publishProfile(): Promise<{ ok: boolean; error?: string }> {
  const session = useAuth.getState().session
  if (!session) return { ok: false, error: 'Zum Teilen bitte zuerst anmelden.' }
  const s = useStore.getState()
  const token = s.profile.profileToken
  if (!isStrongToken(token)) return { ok: false, error: 'Kein Profil-Link vorhanden.' }
  const { error } = await supabase.from('public_profiles').upsert(
    {
      token,
      owner: session.user.id,
      data: buildProfileSnapshot(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'owner' },
  )
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

export async function unpublishProfile(): Promise<{ ok: boolean; error?: string }> {
  const session = useAuth.getState().session
  if (!session) return { ok: true }
  const { error } = await supabase.from('public_profiles').delete().eq('owner', session.user.id)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

export async function fetchProfile(
  token: string,
): Promise<{ snapshot?: ProfileSnapshot; updatedAt?: string; error?: string }> {
  const { data, error } = await supabase.rpc('get_public_profile', { p_token: token })
  if (error) return { error: error.message }
  const row = Array.isArray(data) ? data[0] : data
  if (!row) return {}
  return { snapshot: row.data as ProfileSnapshot, updatedAt: row.updated_at as string }
}

// Hält das geteilte Profil aktuell: Nach Änderungen an Bibliothek, Sammlungen
// oder Profil wird der Schnappschuss mit etwas Verzögerung neu veröffentlicht.
let profileSyncStarted = false
let profileTimer: ReturnType<typeof setTimeout> | null = null

export function initProfileSync() {
  if (profileSyncStarted) return
  profileSyncStarted = true
  useStore.subscribe((state, prev) => {
    const session = useAuth.getState().session
    // Nur veröffentlichen, wenn dieser Browser wirklich den Stand dieses Kontos hält
    if (!state.profile.publicProfile || !session || !localStateBelongsTo(session.user.id)) return
    if (
      state.entries === prev.entries &&
      state.works === prev.works &&
      state.collections === prev.collections &&
      state.profile === prev.profile &&
      !(state.profile.profileSectionsMode === 'bibliothek' && state.libraryPrefs !== prev.libraryPrefs)
    )
      return
    if (profileTimer) clearTimeout(profileTimer)
    profileTimer = setTimeout(() => void publishProfile(), 5000)
  })
}

// Liest den Profil-Code aus einem eingefügten Text: Profil-Link (…/#/p/CODE),
// Text-Link (…/profile?t=CODE) oder der Code selbst.
export function parseProfileToken(input: string): string | null {
  const text = input.trim()
  const fromLink =
    text.match(/\/p\/([A-Za-z0-9_-]{32,80})/) ?? text.match(/[?&]t=([A-Za-z0-9_-]{32,80})/)
  if (fromLink) return fromLink[1]!
  return /^[A-Za-z0-9_-]{32,80}$/.test(text) ? text : null
}
