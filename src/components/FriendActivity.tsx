// „Neues von Freunden“ – auf der Freunde-Seite (ausführlich) und auf der
// Startseite (die letzten paar Meldungen).

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { loadFriendActivity, ratingText, type FriendEvent } from '../lib/friendActivity'
import { useFriendNet } from '../lib/friends'
import { relativeDays } from '../lib/utils'
import { Cover } from './ui'

export default function FriendActivity({ limit = 30, compact = false }: { limit?: number; compact?: boolean }) {
  const session = useAuth((s) => s.session)
  const friendships = useFriendNet((s) => s.friendships)
  const accepted = friendships.filter((f) => f.status === 'accepted')
  const key = accepted.map((f) => f.userId).sort().join(',')
  const [events, setEvents] = useState<FriendEvent[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  useEffect(() => {
    if (!session || !accepted.length) return
    let cancelled = false
    loadFriendActivity(accepted)
      .then((ev) => !cancelled && setEvents(ev))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id, key])

  if (!session || !accepted.length) return null
  if (compact && events && !events.length) return null

  const shown = events ? (all ? events : events.slice(0, limit)) : []
  const list = (
    <div className={`friend-activity${compact ? ' compact' : ''}`}>
      {events === null && !error && <p className="faint">Lädt …</p>}
      {error && <p className="faint">Konnte die Neuigkeiten gerade nicht laden.</p>}
      {events && events.length === 0 && (
        <p className="faint">
          In den letzten 30 Tagen nichts Neues. Hinweis: Neuigkeiten erscheinen, sobald deine Freunde die
          App in der aktuellen Version geöffnet haben.
        </p>
      )}
      {shown.map((e) => (
        <div key={e.key} className="activity-row">
          {!compact && <Cover title={e.title ?? e.name} image={e.image} size="sm" />}
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="activity-text">
              <Link to={`/freunde/konto/${e.userId}`} className="activity-name" style={{ color: e.accent ?? undefined }}>
                {e.name}
              </Link>{' '}
              {e.text}
              {e.rating != null && <span className="badge amber" style={{ marginLeft: 6 }}>{ratingText(e.rating)}</span>}
            </div>
            {e.more && (
              <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>
                {open === e.key ? e.more.join(' · ') : `${e.more.slice(0, 3).join(' · ')}${e.more.length > 3 ? ' …' : ''}`}
                {e.more.length > 3 && open !== e.key && (
                  <>
                    {' '}
                    <button className="link-btn" onClick={() => setOpen(e.key)}>
                      alle zeigen
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          <span className="faint activity-date">{relativeDays(e.date)}</span>
        </div>
      ))}
      {events && events.length > limit && !all && (
        compact ? (
          <Link to="/freunde" className="faint" style={{ fontSize: 12.5 }}>
            Alle {events.length} Neuigkeiten →
          </Link>
        ) : (
          <button className="btn ghost sm" onClick={() => setAll(true)}>
            Ältere zeigen ({events.length - limit})
          </button>
        )
      )}
    </div>
  )

  if (compact) {
    return (
      <section className="card" style={{ marginBottom: 14 }}>
        <div className="card-title">
          <h3>Neues von Freunden</h3>
          <Link to="/freunde" className="faint">Freunde →</Link>
        </div>
        {list}
      </section>
    )
  }
  return (
    <section style={{ marginBottom: 24 }}>
      <h2 style={{ marginBottom: 12 }}>Neues von Freunden</h2>
      <div className="card">{list}</div>
    </section>
  )
}
