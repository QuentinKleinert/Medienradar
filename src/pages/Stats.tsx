// Statistik (Erweiterung aus F02): Zählwerte und als Schätzung
// gekennzeichnete Zeitwerte.

import { useMemo } from 'react'
import { useStore } from '../lib/store'
import { MEDIA_TYPE_LABEL, STATUS_LABEL, type EntryStatus, type MediaType } from '../lib/types'
import { estimatedMinutes, formatMinutes, formatRating, shelfType } from '../lib/utils'

export default function Stats() {
  const works = useStore((s) => s.works)
  const entries = useStore((s) => s.entries)

  const stats = useMemo(() => {
    const all = Object.values(entries)
    const byStatus = new Map<EntryStatus, number>()
    const byType = new Map<MediaType, number>()
    let episodesSeen = 0
    let estMinutes = 0
    let favorites = 0
    let diaryCount = 0
    const ratings: number[] = []

    for (const e of all) {
      const w = works[e.workId]
      if (!w) continue
      byStatus.set(e.status, (byStatus.get(e.status) ?? 0) + 1)
      byType.set(shelfType(w, e), (byType.get(shelfType(w, e)) ?? 0) + 1)
      episodesSeen += e.episodesSeen.length
      estMinutes += estimatedMinutes(w, e)
      if (e.favorite) favorites++
      diaryCount += e.diary.length
      if (e.rating != null) ratings.push(e.rating)
    }
    return {
      total: all.length,
      byStatus,
      byType,
      episodesSeen,
      estMinutes,
      favorites,
      diaryCount,
      avgRating: ratings.length
        ? formatRating(Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10)
        : null,
    }
  }, [works, entries])

  const maxType = Math.max(1, ...stats.byType.values())

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Statistik</h1>
          <p className="sub">
            Zahlen aus deiner Bibliothek. Zeitwerte sind aus Laufzeiten berechnet und
            ersetzen keine tatsächlich erfasste Nutzungszeit.
          </p>
        </div>
      </div>

      <div className="grid cols-3 stat-tiles" style={{ marginBottom: 18 }}>
        <div className="card stat-tile">
          <div className="num">{stats.total}</div>
          <div className="lbl">Werke in der Bibliothek</div>
        </div>
        <div className="card stat-tile">
          <div className="num">{stats.episodesSeen}</div>
          <div className="lbl">Abgehakte Folgen</div>
        </div>
        <div className="card stat-tile">
          <div className="num">≈ {formatMinutes(stats.estMinutes)}</div>
          <div className="lbl">Gesehene Zeit (Schätzung aus Laufzeiten)</div>
        </div>
        <div className="card stat-tile">
          <div className="num">{stats.favorites}</div>
          <div className="lbl">Favoriten</div>
        </div>
        <div className="card stat-tile">
          <div className="num">{stats.avgRating ?? '–'}</div>
          <div className="lbl">Durchschnittliche Bewertung (von 10)</div>
        </div>
        <div className="card stat-tile">
          <div className="num">{stats.diaryCount}</div>
          <div className="lbl">Tagebucheinträge</div>
        </div>
      </div>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 style={{ marginBottom: 14 }}>Nach Medientyp</h3>
          <div className="stack" style={{ gap: 10 }}>
            {[...stats.byType.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([type, count]) => (
                <div key={type}>
                  <div className="row between" style={{ marginBottom: 4 }}>
                    <span style={{ fontSize: 13.5 }}>{MEDIA_TYPE_LABEL[type]}</span>
                    <strong>{count}</strong>
                  </div>
                  <div className="progress">
                    <div style={{ width: `${(count / maxType) * 100}%` }} />
                  </div>
                </div>
              ))}
          </div>
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 14 }}>Nach Status</h3>
          <div className="stack" style={{ gap: 10 }}>
            {(Object.keys(STATUS_LABEL) as EntryStatus[]).map((status) => {
              const count = stats.byStatus.get(status) ?? 0
              return (
                <div key={status} className="row between">
                  <span style={{ fontSize: 13.5 }}>{STATUS_LABEL[status]}</span>
                  <span className="badge neutral">{count}</span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </>
  )
}
