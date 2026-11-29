// „Alles für meine KI“: die ganze Bibliothek als Text – nur für dich zum
// Einfügen in ChatGPT, Claude, Gemini & Co. Anders als der Profil-Text richtet
// sie sich nicht nach den Freigaben, wird nirgends hochgeladen und enthält
// auch Fortschritt je Staffel, Extras, Teile, Meilensteine, Routen, Ziele und
// Checklisten. Private Notizen und Tagebuch nur auf Wunsch.

import { useStore } from './store'
import type { Episode, LibraryEntry, MediaType, Work } from './types'
import { MEDIA_TYPE_LABEL, STATUS_LABEL } from './types'
import {
  approxText,
  detailRatingsText,
  extraUnits,
  formatDate,
  formatRating,
  groupSubEntries,
  isReleased,
  isSourceSpecial,
  plannedParts,
  routesSummary,
  scopeInfo,
  sortEpisodes,
  subEntriesOf,
  waitingReason,
  todayISO,
} from './utils'

const TYPE_ORDER: MediaType[] = ['anime', 'serie', 'film', 'spiel', 'visualnovel', 'manga', 'lightnovel', 'webnovel', 'buch', 'comic']
const PLURAL: Record<MediaType, string> = {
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

const oneLine = (t: string, max = 600) => {
  const s = t.replace(/\s*\n+\s*/g, ' ').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

// „1–4, 7, 9–12“
function ranges(nums: number[]): string {
  const n = [...new Set(nums)].sort((a, b) => a - b)
  const out: string[] = []
  for (let i = 0; i < n.length; i++) {
    let j = i
    while (j + 1 < n.length && n[j + 1] === n[j]! + 1) j++
    out.push(i === j ? String(n[i]) : `${n[i]}–${n[j]}`)
    i = j
  }
  return out.join(', ')
}

// Fortschritt je Staffel: „Staffel 1: alle 25 gesehen · Staffel 2: 8 von 12 (offen: Folge 9–12)“
function seasonLines(work: Work, entry: LibraryEntry): string[] {
  const eps = (work.episodes ?? []).filter((e) => !e.extraWorkId && !isSourceSpecial(e) && e.number != null)
  if (!eps.length) return []
  const seen = new Set(entry.episodesSeen)
  const seasons = [...new Set(eps.map((e) => e.season))].sort((a, b) => a - b)
  const scope = entry.seasonScope?.length ? new Set(entry.seasonScope) : null
  const out: string[] = []
  for (const s of seasons) {
    const list = sortEpisodes(eps.filter((e) => e.season === s))
    const released = list.filter((e) => isReleased(e, work))
    const upcoming = list.length - released.length
    const name = work.seasonNames?.[String(s)]
    const head = `Staffel ${s}${name ? ` („${name}“)` : ''}`
    if (scope && !scope.has(s)) {
      const why = entry.scopeRest === 'geplant' ? 'will ich noch schauen' : entry.scopeRest === 'ausgelassen' ? 'bewusst ausgelassen' : 'nicht in meinem Umfang'
      const seenHere = list.filter((e) => seen.has(e.id)).length
      out.push(`${head}: ${why}${seenHere ? ` (trotzdem ${seenHere} Folgen gesehen)` : ''}`)
      continue
    }
    const done = released.filter((e) => seen.has(e.id))
    const open = released.filter((e) => !seen.has(e.id))
    let text: string
    if (!released.length) text = 'noch nicht erschienen'
    else if (!open.length) text = `alle ${released.length} Folgen gesehen`
    else if (!done.length) text = `noch nicht angefangen (${released.length} Folgen)`
    else text = `${done.length} von ${released.length} Folgen gesehen (offen: Folge ${ranges(open.map((e) => e.number!))})`
    if (upcoming && released.length) text += ` · ${upcoming} weitere angekündigt`
    if (entry.plannedSeasons?.includes(s) && open.length) text += ' · geplant'
    const r = entry.seasonRatings?.[String(s)]
    if (r != null) text += ` · Bewertung ${formatRating(r)}/10`
    out.push(`${head}: ${text}`)
  }
  return out
}

// Angehängte Filme/OVAs/Specials: gesehen? bewertet? geplant?
function extraLines(work: Work, entry: LibraryEntry): string[] {
  const seen = new Set(entry.episodesSeen)
  const byId = new Map<string, Episode[]>()
  for (const e of work.episodes ?? []) if (e.extraWorkId) byId.set(e.extraWorkId, [...(byId.get(e.extraWorkId) ?? []), e])
  const KIND: Record<string, string> = { film: 'Film', ova: 'OVA', special: 'Special' }
  return extraUnits(work).map((u) => {
    const eps = byId.get(u.id) ?? []
    const pending = eps.some((e) => e.extraPending)
    const done = eps.length > 0 && eps.every((e) => seen.has(e.id))
    const part = eps.length > 1 && !done ? eps.filter((e) => seen.has(e.id)).length : 0
    const state = pending
      ? 'noch nicht verfügbar'
      : done
        ? 'gesehen'
        : part
          ? `${part} von ${eps.length} Teilen gesehen`
          : entry.plannedExtras?.includes(u.id)
            ? 'noch nicht gesehen, geplant'
            : 'noch nicht gesehen'
    const r = entry.extraRatings?.[u.id]
    return `${KIND[u.kind ?? 'special'] ?? 'Extra'} „${u.title}“ (zu Staffel ${u.season}): ${state}${r != null ? `, ${formatRating(r)}/10` : ''}`
  })
}

function entryText(
  work: Work,
  entry: LibraryEntry,
  all: { entries: Record<string, LibraryEntry>; works: Record<string, Work> },
  opts: { notes: boolean; diary: boolean },
  indent = '',
): string[] {
  const head: string[] = [STATUS_LABEL[entry.status].toLowerCase()]
  if (entry.priority === 'optional') head.push('optional')
  if (entry.rating != null) head.push(`${formatRating(entry.rating)}/10${entry.ratingAuto ? ' (Durchschnitt meiner Einzelbewertungen)' : ''}`)
  if (work.isCollection) head.push(work.type === 'spiel' ? 'ganze Spielereihe als ein Eintrag' : 'ganze Reihe als ein Eintrag')
  const lines = [
    `${indent}- ${entry.favorite ? '★ ' : ''}${work.title}${work.year ? ` (${work.year})` : ''}${indent ? ` [${MEDIA_TYPE_LABEL[work.type]}]` : ''} – ${head.join(', ')}`,
  ]
  const sub = (t: string) => lines.push(`${indent}  - ${t}`)

  if (entry.startDate || entry.endDate)
    sub(`Zeitraum: ${entry.startDate ? `ab ${formatDate(entry.startDate)}` : ''}${entry.startDate && entry.endDate ? ' ' : ''}${entry.endDate ? `bis ${formatDate(entry.endDate)}` : ''}`)
  if (entry.review?.trim()) sub(`Meine Meinung: „${oneLine(entry.review, 800)}“`)
  const wait = waitingReason(work, entry)
  if (wait) sub(`Wartet auf: ${wait}`)
  if (entry.planNote?.trim()) sub(`Vorhaben: ${oneLine(entry.planNote)}`)
  if (entry.status === 'gelegentlich' && entry.approxSeen) sub(`Ungefähr: ${approxText(work, entry)}`)
  const scope = scopeInfo(work, entry)
  if (scope) sub(`Umfang: ${scope.text}`)
  for (const l of seasonLines(work, entry)) sub(l)
  for (const l of extraLines(work, entry)) sub(l)
  // Einzelbewertungen stehen schon bei Staffeln/Extras – nur ohne Folgenliste extra
  if (!work.episodes?.length) {
    const d = detailRatingsText(work, entry)
    if (d) sub(`Einzelbewertungen: ${d}`)
  }
  if (work.unitLabel && (entry.unitProgress != null || work.totalUnits) && !work.episodes?.length && !work.isCollection && !entry.routes?.length)
    sub(`Fortschritt: ${entry.unitProgress ?? 0}${work.totalUnits ? ` von ${work.totalUnits}` : ''} ${work.unitLabel}`)
  if (entry.routes?.length) sub(`Routen: ${routesSummary(entry.routes)}`)
  else if (entry.routeProgress?.trim()) sub(`Gerade bei: ${entry.routeProgress.trim()}`)
  if (entry.milestones.length) {
    const done = entry.milestones.filter((m) => m.done)
    const open = entry.milestones.filter((m) => !m.done)
    sub(
      `Meilensteine ${done.length}/${entry.milestones.length}: ${[
        ...done.map((m) => `✓ ${m.text}`),
        ...open.map((m) => `offen: ${m.text}`),
      ].join('; ')}`,
    )
  }
  if (entry.completionGoal && (entry.completionGoal.description || entry.completionGoal.items.length)) {
    const g = entry.completionGoal
    const req = g.items.filter((i) => i.required)
    const items = g.items.map((i) => `${i.done ? '✓' : '☐'} ${i.text}${i.required ? '' : ' (optional)'}`)
    sub(
      `Abschlussziel${g.description ? `: ${oneLine(g.description, 300)}` : ''}${
        g.items.length ? ` · Checkliste ${req.filter((i) => i.done).length}/${req.length} Pflichtpunkte: ${items.join('; ')}` : ''
      }`,
    )
  }
  if (entry.reentry && (entry.reentry.lastState || entry.reentry.nextGoal))
    sub(
      `Wiedereinstieg: ${[
        entry.reentry.lastState ? `zuletzt ${oneLine(entry.reentry.lastState, 200).replace(/[.\s]+$/, '')}` : '',
        entry.reentry.nextGoal ? `als Nächstes ${oneLine(entry.reentry.nextGoal, 200).replace(/[.\s]+$/, '')}` : '',
      ]
        .filter(Boolean)
        .join(', ')}`,
    )
  if (entry.spoilerKnownNote?.trim()) sub(`Mein Wissensstand (bitte nichts darüber hinaus spoilern): ${oneLine(entry.spoilerKnownNote, 300)}`)
  const planned = plannedParts(work, entry, all.entries, all.works).filter((p) => p.kind !== 'staffel' && p.kind !== 'extra')
  for (const p of planned) if (p.kind !== 'teil') sub(p.text)
  if (entry.excludedParts?.length)
    sub(
      `Bewusst weggelassen: ${entry.excludedParts
        .map((p) => `„${p.title}“ (${p.seen ? 'gesehen, gehört für mich nicht dazu' : 'absichtlich ausgelassen'}${p.rating != null ? `, ${formatRating(p.rating)}/10` : ''})`)
        .join(', ')}`,
    )
  if (entry.tags.length) sub(`Tags: ${entry.tags.join(', ')}`)
  if (opts.notes && entry.notes?.trim()) sub(`Private Notiz: ${oneLine(entry.notes, 500)}`)
  if (opts.diary && entry.diary.length)
    for (const d of entry.diary.slice(-5)) sub(`Tagebuch ${formatDate(d.date)}: ${oneLine(d.text, 300)}${d.moment ? ` (Lieblingsmoment: ${oneLine(d.moment, 120)})` : ''}`)

  // Teile der Reihe, Ableger, Remakes … mit eigenem Stand
  const subs = subEntriesOf(work.id, all.entries).filter((e) => all.works[e.workId])
  if (subs.length && !indent) {
    for (const g of groupSubEntries(subs.sort((a, b) => (a.subOrder ?? 0) - (b.subOrder ?? 0)))) {
      sub(`${g.label}:`)
      for (const e of g.entries) lines.push(...entryText(all.works[e.workId]!, e, all, opts, `${indent}    `))
    }
  }
  return lines
}

export function fullLibraryText(opts: { notes?: boolean; diary?: boolean } = {}): string {
  const s = useStore.getState()
  const o = { notes: !!opts.notes, diary: !!opts.diary }
  const all = { entries: s.entries, works: s.works }
  const top = Object.values(s.entries).filter((e) => s.works[e.workId] && !(e.parentWorkId && s.entries[e.parentWorkId]))
  const lines: string[] = []
  lines.push(`# Meine Medienbibliothek${s.profile.displayName ? ` (${s.profile.displayName})` : ''}`)
  lines.push(`Stand: ${formatDate(todayISO())} · aus Medienradar – vollständige Fassung für meinen KI-Assistenten`)
  lines.push(
    '',
    'Lesehilfe: Status = aktiv / pausiert / geplant / abgeschlossen / gelegentlich (immer mal etwas davon, weiß nicht mehr genau was) / abgebrochen · Bewertung 1–10 (halbe Punkte möglich) · ★ = Favorit · ' +
      '„Umfang“ = nur diese Staffeln zählen für mich · eingerückte Zeilen = Details, Teile einer Reihe und Ableger mit eigenem Stand · ' +
      '„offen“ = noch nicht gesehen/geschafft. Bitte beachte meinen Wissensstand und spoilere nichts, was ich noch nicht gesehen habe.',
  )
  for (const type of TYPE_ORDER) {
    const items = top
      .filter((e) => (e.category ?? s.works[e.workId]!.type) === type)
      .sort((a, b) => s.works[a.workId]!.title.localeCompare(s.works[b.workId]!.title, 'de'))
    if (!items.length) continue
    lines.push('', `## ${PLURAL[type]} (${items.length})`)
    for (const e of items) lines.push(...entryText(s.works[e.workId]!, e, all, o))
  }
  if (!top.length) lines.push('', '(Die Bibliothek ist noch leer.)')

  if (s.collections.length) {
    lines.push('', '## Meine Sammlungen')
    for (const c of s.collections) {
      lines.push('', `### ${c.title}${c.description ? ` – ${oneLine(c.description, 200)}` : ''}`)
      const sorted = [...c.items].sort((a, b) => a.position - b.position)
      if (c.kind === 'tierlist') {
        for (const t of c.tiers) {
          const names = sorted.filter((i) => i.tierId === t.id).map((i) => i.label)
          if (names.length) lines.push(`- Stufe ${t.name}: ${names.join(', ')}`)
        }
      } else if (c.kind === 'ranking') {
        sorted.forEach((i, idx) => lines.push(`${idx + 1}. ${i.label}${i.reason ? ` – ${i.reason}` : ''}`))
      } else {
        for (const i of sorted) lines.push(`- ${i.label}${i.sublabel ? ` (${i.sublabel})` : ''}`)
      }
    }
  }
  return lines.join('\n')
}
