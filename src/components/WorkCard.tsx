import { Link } from 'react-router-dom'
import { allHints, tileBadges, viaText, type LinkedHit } from '../lib/libraryView'
import { Stickers } from './BadgeTile'
import HintsPopover from './HintsPopover'
import { useStore } from '../lib/store'
import { quickProgress } from '../lib/quickProgress'
import type { LibraryEntry, Work } from '../lib/types'
import { episodeLabel, formatRating, nextEpisode, PARTS_GROUP, progressEpisodes } from '../lib/utils'
import { Cover, DemoBadge, Icon, StatusBadge, TypeBadge } from './ui'

// Höchstens so viele Hinweise je Karte – der Rest steckt in „+n“, damit
// Karten einer Reihe gleich hoch bleiben
const MAX_HINTS = 2

export default function WorkCard({
  work,
  entry,
  action,
  via,
  quick,
}: {
  work: Work
  entry?: LibraryEntry
  action?: React.ReactNode
  via?: LinkedHit // über ein verknüpftes Werk gefunden (Suche „Neagley“ → Reacher)
  // Startseite „Gerade aktiv“: Fortschritt ausgeschrieben + Knopf („+1 Folge“)
  quick?: boolean
}) {
  const next = entry ? nextEpisode(work, entry) : undefined
  const allEntries = useStore((s) => s.entries)
  const works = useStore((s) => s.works)
  const hints = entry ? tileBadges(work, entry, allEntries, works) : []
  const shown = hints.slice(0, MAX_HINTS)
  const hidden = hints.slice(MAX_HINTS)
  // Gekürzte Texte (langer Wartegrund, langes Vorhaben) → auch dann alles zeigen können
  const truncated =
    (entry?.waitReason?.length ?? 0) > 26 || shown.some((b) => b.text.endsWith('…'))
  const progressPct = (() => {
    if (!entry || entry.status === 'gelegentlich') return null
    // Filmreihe: gesehene Filme / alle Filme
    // Spielereihe: Teile sind optional – kein Fortschrittsbalken
    if (work.isCollection && work.type === 'spiel') return null
    if (work.isCollection) {
      const parts = Object.values(allEntries).filter((e) => e.parentWorkId === work.id && e.subGroup === PARTS_GROUP)
      return parts.length ? Math.round((parts.filter((e) => e.status === 'abgeschlossen').length / parts.length) * 100) : null
    }
    if (entry.routes?.length) {
      return Math.round((entry.routes.filter((r) => r.done).length / entry.routes.length) * 100)
    }
    if (work.episodes?.length) {
      const scoped = progressEpisodes(work, entry)
      if (!scoped.length) return null
      const seen = new Set(entry.episodesSeen)
      return Math.round((scoped.filter((e) => seen.has(e.id)).length / scoped.length) * 100)
    }
    if (work.totalUnits && entry.unitProgress) {
      return Math.round((entry.unitProgress / work.totalUnits) * 100)
    }
    if (entry.milestones.length) {
      return Math.round(
        (entry.milestones.filter((m) => m.done).length / entry.milestones.length) * 100,
      )
    }
    return null
  })()

  const q = quick && entry ? quickProgress(work, entry, allEntries, works) : undefined

  return (
    <Link to={`/werk/${work.id}`} className="work-card" data-work-id={work.id}>
      <Cover title={work.title} image={work.image} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="row between" style={{ gap: 8 }}>
          <strong style={{ fontSize: 14.5, lineHeight: 1.3 }}>
            {work.title}
            {entry?.favorite && (
              <span style={{ color: 'var(--amber)', marginLeft: 6, verticalAlign: '-2px', display: 'inline-flex' }}>
                <Icon name="star" size={13} />
              </span>
            )}
            <Stickers workId={work.id} />
          </strong>
          {action}
        </div>
        {via && (
          <div className="via-note">
            <Icon name="layers" size={12} /> {viaText(via)}
          </div>
        )}
        <div className="row" style={{ gap: 6, marginTop: 5 }}>
          <TypeBadge type={work.type} />
          {work.year && <span className="faint">{work.year}</span>}
          <DemoBadge show={work.isDemo} />
        </div>
        {entry && (
          <div className="row" style={{ marginTop: 7, gap: 6 }}>
            <StatusBadge status={entry.status} waitReason={entry.waitReason} waitUntil={entry.waitUntil} priority={entry.priority} />
            {entry.rating != null && (
              <span className="badge amber" title={entry.ratingAuto ? 'Durchschnitt deiner Einzelbewertungen' : undefined}>
                ★ {formatRating(entry.rating)}{entry.ratingAuto ? ' Ø' : ''}
              </span>
            )}
            {shown.map((b, i) => (
              <span key={`${b.text}-${i}`} className={`badge ${b.cls}`} title={b.title}>{b.text}</span>
            ))}
            {/* „+n“ (oder „…“, wenn ein Text gekürzt ist) öffnet alle Hinweise */}
            {(hidden.length > 0 || truncated) && (
              <HintsPopover
                hints={allHints(work, entry, allEntries, works)}
                label={hidden.length ? `+${hidden.length}` : '…'}
                title={work.title}
              />
            )}
          </div>
        )}
        {q && (
          <div className="card-progress quick-progress">
            {progressPct != null && progressPct > 0 && (
              <div className="progress">
                <div style={{ width: `${Math.min(progressPct, 100)}%` }} />
              </div>
            )}
            <div className="row between" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'center' }}>
              <span className="quick-text">{q.text}</span>
              {q.action && (
                <button
                  className="btn xs primary quick-btn"
                  title={q.action.title}
                  onClick={(e) => {
                    // Die Karte ist ein Link – nur den Schritt ausführen, nicht öffnen
                    e.preventDefault()
                    e.stopPropagation()
                    q.action!.run()
                  }}
                >
                  {q.action.label}
                </button>
              )}
            </div>
          </div>
        )}
        {!q && entry && (progressPct != null && progressPct > 0 ? true : !!next || (entry.unitProgress != null && !!work.unitLabel)) && (
          <div className="card-progress">
            {progressPct != null && progressPct > 0 && (
              <div className="progress">
                <div style={{ width: `${Math.min(progressPct, 100)}%` }} />
              </div>
            )}
            {next ? (
              <span className="faint">Weiter: {episodeLabel(next)}</span>
            ) : entry.unitProgress != null && work.unitLabel ? (
              <span className="faint">
                {work.unitLabel === 'Seiten' ? 'Seite' : work.unitLabel.replace(/n$/, '')} {entry.unitProgress}
                {work.totalUnits ? ` / ${work.totalUnits}` : ''}
              </span>
            ) : null}
          </div>
        )}
      </div>
    </Link>
  )
}
