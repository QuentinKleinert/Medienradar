// Lieblinge: selbst vergebene Abzeichen wie „Lieblingsanime“ oder „Geheimtipp“.
// Sie liegen im Profil (synchronisiert), stehen dort ganz oben, erscheinen als
// Sticker an den Werken und in den Texten für KI-Assistenten.

import type { BadgeItem, BadgeVisibility, CollectionRefType, MediaType, ProfileBadge, Work } from './types'
import { MEDIA_TYPE_LABEL } from './types'
import { seriesKindLabel, uid } from './utils'

export const BADGE_COLORS = ['#f5b950', '#e8655f', '#ef8fb6', '#a78bda', '#7fa4f0', '#34d2c8', '#6fce8f', '#c9a27a']

export const BADGE_EMOJI = [
  '👑', '⭐', '🏆', '🥇', '💎', '🔥', '❤️', '💔', '✨', '🌟', '🌸', '🌙',
  '📺', '🎬', '🎮', '📖', '📚', '🖋️', '🦸', '🎭', '🎥', '🎙️', '🎵', '🎶',
  '🎨', '🌌', '🗺️', '🗡️', '🛡️', '🐉', '🧙', '🤖', '👻', '😈', '🕵️', '🚀',
  '😭', '😂', '😱', '😲', '🥰', '🤯', '🙈', '💤', '☕', '🧸', '🧭', '🔁',
  '🎆', '🎞️', '💭', '💬', '💞', '🤝', '🐺', '🦊', '🐱', '🌈', '🍿', '⚔️',
]

export type BadgeRef = CollectionRefType | 'frei'

export interface BadgePreset {
  id: string
  title: string
  emoji: string
  color: string
  ref: BadgeRef
  types?: MediaType[] // nur diese Kategorien vorschlagen
  hint?: string // Platzhalter bei freiem Text
}

const [GOLD, RED, PINK, VIOLET, BLUE, TEAL, GREEN, SAND] = BADGE_COLORS as [string, string, string, string, string, string, string, string]

export const BADGE_GROUPS: { title: string; presets: BadgePreset[] }[] = [
  {
    title: 'Werke',
    presets: [
      { id: 'werk', title: 'Lieblingswerk überhaupt', emoji: '👑', color: GOLD, ref: 'werk' },
      { id: 'anime', title: 'Lieblingsanime', emoji: '🌸', color: PINK, ref: 'werk', types: ['anime'] },
      { id: 'serie', title: 'Lieblingsserie', emoji: '📺', color: BLUE, ref: 'werk', types: ['serie'] },
      { id: 'film', title: 'Lieblingsfilm', emoji: '🎬', color: RED, ref: 'werk', types: ['film'] },
      { id: 'spiel', title: 'Lieblingsspiel', emoji: '🎮', color: TEAL, ref: 'werk', types: ['spiel'] },
      { id: 'manga', title: 'Lieblingsmanga', emoji: '📖', color: VIOLET, ref: 'werk', types: ['manga'] },
      { id: 'lightnovel', title: 'Lieblings-Light-Novel', emoji: '✨', color: PINK, ref: 'werk', types: ['lightnovel'] },
      { id: 'webnovel', title: 'Lieblings-Web-Novel', emoji: '🌙', color: BLUE, ref: 'werk', types: ['webnovel'] },
      { id: 'visualnovel', title: 'Lieblings-Visual-Novel', emoji: '💬', color: VIOLET, ref: 'werk', types: ['visualnovel'] },
      { id: 'buch', title: 'Lieblingsbuch', emoji: '📚', color: SAND, ref: 'werk', types: ['buch'] },
      { id: 'roman', title: 'Lieblingsroman', emoji: '🖋️', color: SAND, ref: 'werk', types: ['buch', 'lightnovel', 'webnovel'] },
      { id: 'comic', title: 'Lieblingscomic', emoji: '🦸', color: RED, ref: 'werk', types: ['comic'] },
      { id: 'universum', title: 'Lieblingsuniversum', emoji: '🌌', color: VIOLET, ref: 'werk' },
    ],
  },
  {
    title: 'Figuren & Menschen',
    presets: [
      { id: 'figur', title: 'Lieblingscharakter', emoji: '⭐', color: GOLD, ref: 'figur' },
      { id: 'hauptfigur', title: 'Liebste Hauptfigur', emoji: '🗡️', color: TEAL, ref: 'figur' },
      { id: 'nebenfigur', title: 'Liebste Nebenfigur', emoji: '🤝', color: GREEN, ref: 'figur' },
      { id: 'boese', title: 'Liebster Bösewicht', emoji: '😈', color: RED, ref: 'figur' },
      { id: 'paar', title: 'Lieblingspaar', emoji: '💞', color: PINK, ref: 'figur' },
      { id: 'schauspiel', title: 'Lieblingsschauspieler:in', emoji: '🎭', color: VIOLET, ref: 'person' },
      { id: 'regie', title: 'Lieblingsregie', emoji: '🎥', color: BLUE, ref: 'person' },
      { id: 'autor', title: 'Lieblingsautor:in', emoji: '🖋️', color: SAND, ref: 'person' },
      { id: 'stimme', title: 'Lieblingsstimme', emoji: '🎙️', color: PINK, ref: 'person' },
    ],
  },
  {
    title: 'Geschmack',
    presets: [
      { id: 'genre', title: 'Lieblingsgenre', emoji: '🎨', color: TEAL, ref: 'genre' },
      { id: 'soundtrack', title: 'Lieblings-Soundtrack', emoji: '🎵', color: GREEN, ref: 'frei', hint: 'z. B. Light of Nibel' },
      { id: 'opening', title: 'Lieblingsopening', emoji: '🎶', color: PINK, ref: 'frei', hint: 'z. B. Unravel' },
      { id: 'folge', title: 'Lieblingsfolge', emoji: '🎞️', color: BLUE, ref: 'frei', hint: 'z. B. Ozymandias (Staffel 5, Folge 14)' },
      { id: 'szene', title: 'Lieblingsszene', emoji: '🔥', color: RED, ref: 'frei', hint: 'z. B. der Kampf auf der Brücke' },
      { id: 'zitat', title: 'Lieblingszitat', emoji: '💭', color: VIOLET, ref: 'frei', hint: 'Das Zitat' },
      { id: 'welt', title: 'Da würde ich gern leben', emoji: '🗺️', color: GREEN, ref: 'frei', hint: 'z. B. Hyrule' },
    ],
  },
  {
    title: 'Besonderes',
    presets: [
      { id: 'bewegt', title: 'Hat mich am meisten bewegt', emoji: '😭', color: BLUE, ref: 'werk' },
      { id: 'gelacht', title: 'Am meisten gelacht', emoji: '😂', color: GOLD, ref: 'werk' },
      { id: 'gepraegt', title: 'Hat mich geprägt', emoji: '🧭', color: TEAL, ref: 'werk' },
      { id: 'kindheit', title: 'Kindheitsliebling', emoji: '🧸', color: SAND, ref: 'werk' },
      { id: 'immerwieder', title: 'Geht immer wieder', emoji: '🔁', color: GREEN, ref: 'werk' },
      { id: 'geheimtipp', title: 'Geheimtipp', emoji: '💎', color: TEAL, ref: 'werk' },
      { id: 'ende', title: 'Bestes Ende', emoji: '🎆', color: VIOLET, ref: 'werk' },
      { id: 'ueberraschung', title: 'Größte Überraschung', emoji: '😲', color: RED, ref: 'werk' },
      { id: 'guilty', title: 'Guilty Pleasure', emoji: '🙈', color: PINK, ref: 'werk' },
    ],
  },
]

export const BADGE_PRESETS: BadgePreset[] = BADGE_GROUPS.flatMap((g) => g.presets)
export const presetOf = (b: Pick<ProfileBadge, 'preset'>) => BADGE_PRESETS.find((p) => p.id === b.preset)

export const MAX_BADGE_ITEMS = 5
export const NO_BADGES: ProfileBadge[] = [] // feste leere Liste (für Selektoren)

export function badgeFromPreset(p: BadgePreset, items: BadgeItem[] = []): ProfileBadge {
  return { id: uid('bd_'), preset: p.id, title: p.title, emoji: p.emoji, color: p.color, items }
}

export const BADGE_VISIBILITY_LABEL: Record<BadgeVisibility, string> = {
  oeffentlich: 'Freunde und Link',
  freunde: 'Nur Freunde',
  privat: 'Nur ich',
}

// Alles, was andere sehen dürfen (leere und ausgeblendete fallen weg)
export function badgesFor(
  badges: ProfileBadge[] | undefined,
  visibility: BadgeVisibility | undefined,
  audience: 'freunde' | 'link',
): ProfileBadge[] {
  const v = visibility ?? 'freunde'
  if (v === 'privat' || (v === 'freunde' && audience === 'link')) return []
  return (badges ?? []).filter((b) => !b.hidden && b.items.length)
}

export function badgesOfWork(badges: ProfileBadge[] | undefined, workId: string): ProfileBadge[] {
  return (badges ?? []).filter((b) => b.items.some((i) => i.workId === workId && i.refType === 'werk'))
}

// „Anime · 2011“
export function workSub(w: Work, type: MediaType = w.type): string {
  return [w.isCollection ? seriesKindLabel(type) : MEDIA_TYPE_LABEL[type], w.year].filter(Boolean).join(' · ')
}

export function badgeItemOfWork(w: Work, type?: MediaType): BadgeItem {
  return { id: uid('bi_'), refType: 'werk', workId: w.id, label: w.title, sublabel: workSub(w, type), image: w.image }
}

// Vorlagen, die zu einem Werk passen: erst die eigene Kategorie, dann alle
export function presetsForType(type: MediaType): BadgePreset[] {
  const fit = BADGE_PRESETS.filter((p) => p.ref === 'werk' && (!p.types || p.types.includes(type)))
  return [...fit.filter((p) => p.types), ...fit.filter((p) => !p.types)]
}

const line = (t: string) => t.replace(/\s*\n+\s*/g, ' ').trim()

// „- 👑 Lieblingswerk überhaupt: Steins;Gate (Anime · 2011) – Begründung“
export function badgeLines(badges: { title: string; emoji: string; items: Pick<BadgeItem, 'label' | 'sublabel' | 'reason'>[] }[]): string[] {
  return badges
    .filter((b) => b.items.length)
    .map((b) => {
      const items = b.items.map((i) => `${i.label}${i.sublabel ? ` (${i.sublabel})` : ''}${i.reason?.trim() ? ` – ${line(i.reason)}` : ''}`)
      return `- ${b.emoji} ${b.title}: ${items.join('; ')}`
    })
}
