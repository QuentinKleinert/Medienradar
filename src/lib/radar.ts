// Radar-Aktualisierung (Konzept S. 4 & 10): verfolgte Werke zentral
// aktualisieren, Änderungen erkennen, Meldungen erzeugen – ohne Dubletten.
// Der Dedupe-Schlüssel sorgt dafür, dass wiederholtes Abrufen derselben
// Information keine wiederholte Benachrichtigung erzeugt.

import { fetchShowWithEpisodes } from './api/tvmaze'
import { useStore } from './store'
import type { NewsItem, Work } from './types'
import { episodeLabel, formatDate, nowISO, scopedEpisodes, uid, dayISO, todayISO } from './utils'

export interface RadarResult {
  checked: number
  failed: { title: string; error: string }[]
  newsCreated: number
}

export async function runRadarUpdate(): Promise<RadarResult> {
  const s = useStore.getState()
  // TVmaze-ID: direkt aus der Quelle des Werks oder aus der Episoden-Quelle
  const tvmazeId = (w: Work): string | undefined =>
    w.episodeRef?.source === 'tvmaze'
      ? w.episodeRef.id
      : w.external.source === 'tvmaze'
        ? w.external.id
        : undefined
  const tracked = Object.values(s.works).filter((w) => tvmazeId(w) && s.entries[w.id])
  const result: RadarResult = { checked: 0, failed: [], newsCreated: 0 }
  const newsBatch: NewsItem[] = []
  const now = nowISO()

  for (const work of tracked) {
    try {
      const { work: fresh, episodes } = await fetchShowWithEpisodes(tvmazeId(work)!)
      const ownSource = work.external.source === 'tvmaze'
      result.checked++
      const oldEpisodes = work.episodes ?? []
      const oldById = new Map(oldEpisodes.map((e) => [e.id, e]))

      // 1) Neue Folgen erkennen – nur, was aktuell ist. Länger zurückliegende
      //    Folgen/Specials, die die Quelle erst jetzt mitliefert, sind keine Neuigkeit.
      const cutoff = dayISO(new Date(Date.now() - 30 * 86400000))
      for (const ep of episodes) {
        if (!oldById.has(ep.id) && (!ep.airdate || ep.airdate >= cutoff)) {
          newsBatch.push({
            id: uid('n_'),
            dedupeKey: `newEp_${work.id}_${ep.id}`,
            kind: 'folge',
            headline: `${work.title}: Neue Folge ${episodeLabel(ep)} angekündigt`,
            summary: ep.airdate
              ? `„${ep.name}“ ist für den ${formatDate(ep.airdate)} gelistet.`
              : `„${ep.name}“ wurde gelistet, ein Termin ist noch nicht bekannt.`,
            workIds: [work.id],
            sourceName: 'TVmaze',
            sourceUrl: work.external.url,
            reliability: 'bericht',
            publishedAt: now,
            checkedAt: now,
            whyInFeed: 'Du verfolgst diese Serie in deiner Bibliothek.',
            read: false,
            saved: false,
            hidden: false,
          })
        }
      }

      // 2) Terminverschiebungen erkennen (alter Termin bleibt sichtbar)
      for (const ep of episodes) {
        const old = oldById.get(ep.id)
        if (old && old.airdate && ep.airdate && old.airdate !== ep.airdate) {
          newsBatch.push({
            id: uid('n_'),
            dedupeKey: `move_${work.id}_${ep.id}_${old.airdate}_${ep.airdate}`,
            kind: 'verschiebung',
            headline: `${work.title}: Termin für ${episodeLabel(ep)} verschoben`,
            summary: `Neuer Termin laut Quelle: ${formatDate(ep.airdate)}.`,
            workIds: [work.id],
            sourceName: 'TVmaze',
            sourceUrl: work.external.url,
            reliability: 'bericht',
            publishedAt: now,
            checkedAt: now,
            whyInFeed: 'Du verfolgst diese Serie in deiner Bibliothek.',
            oldValue: formatDate(old.airdate),
            newValue: formatDate(ep.airdate),
            read: false,
            saved: false,
            hidden: false,
          })
        }
      }

      // 3) Statuswechsel (z. B. eingestellt)
      if (
        work.releaseStatus &&
        fresh.releaseStatus &&
        work.releaseStatus !== fresh.releaseStatus
      ) {
        newsBatch.push({
          id: uid('n_'),
          dedupeKey: `status_${work.id}_${work.releaseStatus}_${fresh.releaseStatus}`,
          kind: fresh.releaseStatus === 'eingestellt' ? 'absage' : 'produktion',
          headline: `${work.title}: Produktionsstatus geändert`,
          summary: `Status laut Quelle jetzt „${fresh.releaseStatus}“ (vorher „${work.releaseStatus}“).`,
          workIds: [work.id],
          sourceName: 'TVmaze',
          sourceUrl: work.external.url,
          reliability: 'bericht',
          publishedAt: now,
          checkedAt: now,
          whyInFeed: 'Du verfolgst diese Serie in deiner Bibliothek.',
          oldValue: work.releaseStatus,
          newValue: fresh.releaseStatus,
          read: false,
          saved: false,
          hidden: false,
        })
      }

      // Werk aktualisieren, Herkunft & Prüfzeitpunkt festhalten
      // (Beschreibung/Bild nur überschreiben, wenn TVmaze die Hauptquelle ist)
      useStore.getState().updateWork(work.id, {
        episodes,
        releaseStatus: fresh.releaseStatus,
        description: ownSource ? fresh.description || work.description : work.description,
        image: ownSource ? fresh.image || work.image : work.image,
        genres: ownSource && fresh.genres.length ? fresh.genres : work.genres,
        avgRuntime: fresh.avgRuntime ?? work.avgRuntime,
        external: { ...work.external, lastChecked: now },
      })
    } catch (e) {
      result.failed.push({
        title: work.title,
        error: e instanceof Error ? e.message : String(e),
      })
    }
  }

  result.newsCreated = useStore.getState().addNews(newsBatch)
  useStore.getState().setLastRadarRun(now)
  return result
}

// Kommende Veröffentlichungen aus gespeicherten Episodendaten
export interface UpcomingRelease {
  workId: string
  workTitle: string
  label: string
  date: string
  kind: 'folge' | 'release'
}

export function upcomingReleases(limitDays = 90): UpcomingRelease[] {
  const s = useStore.getState()
  const today = todayISO()
  const horizon = new Date(Date.now() + limitDays * 86400000)
    .toISOString()
    .slice(0, 10)
  const out: UpcomingRelease[] = []
  for (const work of Object.values(s.works)) {
    const entry = s.entries[work.id]
    if (!entry) continue
    for (const ep of scopedEpisodes(work, entry)) {
      if (ep.airdate && ep.airdate >= today && ep.airdate <= horizon) {
        out.push({
          workId: work.id,
          workTitle: work.title,
          label: `${episodeLabel(ep)} · ${ep.name}`,
          date: ep.airdate,
          kind: 'folge',
        })
      }
    }
    if (
      work.nextReleaseDate &&
      work.nextReleaseDate >= today &&
      work.nextReleaseDate <= horizon
    ) {
      out.push({
        workId: work.id,
        workTitle: work.title,
        label: work.nextReleaseLabel ?? 'Veröffentlichung',
        date: work.nextReleaseDate,
        kind: 'release',
      })
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}
