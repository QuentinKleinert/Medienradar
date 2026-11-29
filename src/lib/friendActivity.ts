// „Neues von Freunden“: kleiner Verlauf aus den Profilen bestätigter Freunde
// („Max hat Frieren abgeschlossen ★ 9“). Grundlage sind nur die Angaben, die
// der Freund ohnehin teilt; das Datum ist ein Tagesdatum (keine Uhrzeit).

import type { Friendship } from './friends'
import { useAuth } from './auth'
import { friendName } from './friends'
import type { ProfileLibraryItem, ProfileSnapshot } from './sharing'
import { supabase } from './supabase'
import type { MediaType } from './types'
import { formatRating, dayISO } from './utils'

export interface FriendEvent {
  key: string
  userId: string
  name: string
  accent?: string
  date: string // JJJJ-MM-TT
  text: string // „hat „Frieren“ abgeschlossen“
  rating?: number
  image?: string
  title?: string
  more?: string[] // bei Sammelmeldungen: weitere Titel
  kind?: string // Art der Meldung (für Sammelmeldungen)
}

const WATCH: MediaType[] = ['anime', 'serie', 'film']
const verbNow = (t: MediaType) => (t === 'spiel' ? 'spielt gerade' : WATCH.includes(t) ? 'schaut gerade' : 'liest gerade')

function statusText(it: ProfileLibraryItem): string {
  const t = `„${it.title}“`
  switch (it.status) {
    case 'abgeschlossen':
      return `hat ${t} abgeschlossen`
    case 'aktiv':
      return `${verbNow(it.type)} ${t}`
    case 'geplant':
      return `hat ${t} vorgemerkt`
    case 'pausiert':
      return `hat ${t} pausiert`
    case 'gelegentlich':
      return `hat ${t} unter „Gelegentlich“ eingetragen`
    case 'abgebrochen':
      return `hat ${t} abgebrochen`
    default:
      return `hat ${t} aktualisiert`
  }
}

const BULK: Record<string, string> = {
  abgeschlossen: 'als abgeschlossen eingetragen',
  aktiv: 'angefangen',
  geplant: 'vorgemerkt',
  pausiert: 'pausiert',
  gelegentlich: 'unter „Gelegentlich“ eingetragen',
  abgebrochen: 'abgebrochen',
  bewertet: 'bewertet',
  weiter: 'weitergeschaut, -gelesen oder -gespielt',
}

export function eventsOf(f: Friendship, snap: ProfileSnapshot, since: string): FriendEvent[] {
  const name = friendName(f)
  const accent = f.accent ?? snap.accent
  const out: FriendEvent[] = []
  for (const it of snap.library) {
    const a = it.act
    if (!a) continue
    const base = { userId: f.userId, name, accent, image: it.image, title: it.title }
    if (a.status && a.status >= since) {
      out.push({
        ...base,
        key: `${f.userId}:${it.title}:s:${a.status}`,
        date: a.status,
        text: statusText(it),
        kind: it.status,
        rating: it.status === 'abgeschlossen' && it.rating != null ? it.rating : undefined,
      })
    }
    if (a.rated && a.rated >= since && a.rated !== a.status && it.rating != null) {
      out.push({ ...base, key: `${f.userId}:${it.title}:r:${a.rated}`, date: a.rated, text: `hat „${it.title}“ bewertet`, rating: it.rating, kind: 'bewertet' })
    }
    if (a.seen && a.seen >= since && a.seen !== a.status && it.progress) {
      out.push({ ...base, key: `${f.userId}:${it.title}:p:${a.seen}`, date: a.seen, text: `ist bei „${it.title}“ weiter – ${it.progress}`, kind: 'weiter' })
    }
  }
  // Viel Gleiches an einem Tag (z. B. eine ganze Liste nachgetragen) → eine
  // Sammelmeldung; einzelne Schritte bleiben einzeln
  const groups = new Map<string, FriendEvent[]>()
  for (const e of out) groups.set(`${e.date}|${e.kind}`, [...(groups.get(`${e.date}|${e.kind}`) ?? []), e])
  const result: FriendEvent[] = []
  for (const list of groups.values()) {
    if (list.length <= 5) {
      result.push(...list)
      continue
    }
    const first = list[0]!
    const titles = list.map((e) => e.title!).filter((t, i, all) => all.indexOf(t) === i)
    result.push({
      key: `${f.userId}:sammel:${first.date}:${first.kind}`,
      userId: f.userId,
      name,
      accent,
      date: first.date,
      kind: first.kind,
      text: `hat ${titles.length} Werke ${BULK[first.kind ?? ''] ?? 'eingetragen oder aktualisiert'}`,
      image: list.find((e) => e.image)?.image,
      more: titles,
    })
  }
  return result
}

let cache: { key: string; at: number; events: FriendEvent[] } | null = null

// Verlauf der letzten `days` Tage, neueste zuerst
export async function loadFriendActivity(friends: Friendship[], days = 30): Promise<FriendEvent[]> {
  const accepted = friends.filter((f) => f.status === 'accepted')
  if (!accepted.length) return []
  // Zwischenspeicher je angemeldetem Konto
  const key = `${useAuth.getState().session?.user.id ?? ''}|${accepted.map((f) => f.userId).sort().join(',')}`
  if (cache && cache.key === key && Date.now() - cache.at < 3 * 60_000) return cache.events
  const { data, error } = await supabase
    .from('friend_profiles')
    .select('owner, data')
    .in(
      'owner',
      accepted.map((f) => f.userId),
    )
  if (error) throw new Error(error.message)
  const since = dayISO(new Date(Date.now() - days * 86400_000))
  const events = (data ?? []).flatMap((row) => {
    const f = accepted.find((x) => x.userId === row.owner)
    return f ? eventsOf(f, row.data as ProfileSnapshot, since) : []
  })
  events.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name))
  cache = { key, at: Date.now(), events }
  return events
}

export const ratingText = (r?: number) => (r != null ? `★ ${formatRating(r)}` : '')
