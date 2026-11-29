// „Was passt heute?“ (Konzept F13.4): regelbasierte Entscheidungshilfe.
// Bewusst ohne KI umgesetzt – nachvollziehbare Regeln mit Begründung,
// wie es das Konzept für die erste Version vorschlägt.

import type { LibraryEntry, MediaType, Work } from './types'
import { MEDIA_TYPE_LABEL } from './types'
import { estimatedMinutes, nextEpisode } from './utils'

export interface SuggestInput {
  minutes: number
  mood: 'leicht' | 'spannend' | 'komplex' | 'egal'
  activity: 'schauen' | 'lesen' | 'spielen' | 'egal'
  continueOnly: boolean
  onlyComplete: boolean // nur Werke, die vollständig erschienen sind
}

export interface Suggestion {
  workId: string
  title: string
  reasons: string[]
  score: number
}

const WATCH_TYPES: MediaType[] = ['film', 'serie', 'anime']
const READ_TYPES: MediaType[] = ['buch', 'comic', 'manga', 'lightnovel', 'webnovel']
const PLAY_TYPES: MediaType[] = ['spiel', 'visualnovel']

const LIGHT_GENRES = ['comedy', 'slice of life', 'romance', 'family', 'humor']
const COMPLEX_GENRES = ['mystery', 'thriller', 'drama', 'science-fiction', 'rpg', 'tragödie', 'dark fantasy']

export function suggest(
  input: SuggestInput,
  works: Record<string, Work>,
  entries: Record<string, LibraryEntry>,
): Suggestion[] {
  const out: Suggestion[] = []

  for (const entry of Object.values(entries)) {
    const work = works[entry.workId]
    if (!work) continue
    if (entry.status === 'abgeschlossen' || entry.status === 'abgebrochen') continue

    const reasons: string[] = []
    let score = 0

    const started = entry.status === 'aktiv' || entry.status === 'pausiert' || entry.status === 'gelegentlich'
    if (input.continueOnly && !started) continue
    if (started) {
      score += 3
      reasons.push(
        entry.status === 'aktiv'
          ? 'Du bist hier gerade aktiv dran.'
          : entry.status === 'gelegentlich'
            ? 'Immer gut für zwischendurch – du musst nirgends anknüpfen.'
            : 'Pausiert – guter Moment zum Wiedereinstieg.',
      )
    } else {
      reasons.push('Steht auf deiner Als-Nächstes-Liste.')
      score += 1
    }

    // Aktivität
    if (input.activity !== 'egal') {
      const pool =
        input.activity === 'schauen'
          ? WATCH_TYPES
          : input.activity === 'lesen'
            ? READ_TYPES
            : PLAY_TYPES
      if (!pool.includes(work.type)) continue
      score += 2
    }

    // Zeitbudget
    const ep = nextEpisode(work, entry)
    const epRuntime = ep?.runtime ?? work.avgRuntime
    if (WATCH_TYPES.includes(work.type) && epRuntime) {
      if (epRuntime <= input.minutes) {
        score += 2
        reasons.push(
          `Die nächste Folge dauert ca. ${epRuntime} Minuten (Laufzeit laut Quelle) und passt in dein Zeitfenster.`,
        )
      } else {
        score -= 2
        reasons.push(`Eine Folge dauert ca. ${epRuntime} Minuten – knapp für dein Zeitfenster.`)
      }
    }
    if (PLAY_TYPES.includes(work.type)) {
      if (input.minutes >= 60) {
        score += 1
        reasons.push('Für Spiele hast du heute einen längeren Block – Sitzungslänge ist deine eigene Schätzung.')
      } else {
        score -= 1
        reasons.push('Unter einer Stunde lohnt sich der Einstieg in eine Spielsession oft kaum.')
      }
    }
    if (READ_TYPES.includes(work.type) && input.minutes < 45) {
      score += 1
      reasons.push('Lesen passt gut in kürzere Zeitfenster.')
    }

    // Stimmung über Genres (grobe, nachvollziehbare Regel)
    const genres = work.genres.map((g) => g.toLowerCase())
    if (input.mood === 'leicht') {
      if (genres.some((g) => LIGHT_GENRES.some((l) => g.includes(l)))) {
        score += 2
        reasons.push('Genre passt zu „etwas Leichtes“.')
      } else if (genres.some((g) => COMPLEX_GENRES.some((c) => g.includes(c)))) {
        score -= 1
      }
    }
    if (input.mood === 'komplex' && genres.some((g) => COMPLEX_GENRES.some((c) => g.includes(c)))) {
      score += 2
      reasons.push('Komplexe, dichte Geschichte – wie gewünscht.')
    }
    if (input.mood === 'spannend' && genres.some((g) => /action|thriller|mystery|adventure/.test(g))) {
      score += 2
      reasons.push('Verspricht Spannung.')
    }

    // Vollständig erschienen?
    if (input.onlyComplete) {
      const complete =
        work.releaseStatus === 'erschienen' ||
        (!work.episodes?.length && work.releaseStatus !== 'laufend')
      if (!complete) {
        reasons.push('Hinweis: läuft noch – nicht alles ist erschienen.')
        score -= 2
      } else {
        reasons.push('Vollständig erschienen – durchgehend konsumierbar.')
        score += 1
      }
    }

    // Wiedereinstiegskarte vorhanden?
    if (entry.reentry && entry.status === 'pausiert') {
      score += 1
      reasons.push('Deine Wiedereinstiegskarte sagt dir sofort, wo du warst.')
    }

    out.push({
      workId: work.id,
      title: `${work.title} (${MEDIA_TYPE_LABEL[work.type]})`,
      reasons,
      score,
    })
  }

  return out.sort((a, b) => b.score - a.score).slice(0, 3)
}

// Geschätzte Gesamtminuten – als Schätzung gekennzeichnet verwenden!
export { estimatedMinutes }
