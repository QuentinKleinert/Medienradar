// Ein Abzeichen als Karte („Lieblingsanime – Steins;Gate“) und die kleinen
// Sticker an Werken der eigenen Bibliothek.

import type { CSSProperties, HTMLAttributes } from 'react'
import { badgesOfWork } from '../lib/badges'
import { useStore } from '../lib/store'
import type { BadgeItem, ProfileBadge } from '../lib/types'
import { Icon } from './ui'

export type ShownBadge = Pick<ProfileBadge, 'title' | 'emoji' | 'color' | 'hidden'> & {
  items: Pick<BadgeItem, 'id' | 'refType' | 'label' | 'sublabel' | 'image' | 'reason'>[]
}

export const badgeStyle = (color: string) => ({ '--bc': color }) as CSSProperties

// Bis zu vier Bilder nebeneinander; ohne Bild das Symbol groß
export function BadgeArt({ badge }: { badge: ShownBadge }) {
  const images = badge.items.map((i) => i.image).filter((x): x is string => !!x).slice(0, 4)
  return (
    <span className="badge-art">
      <span className={`badge-pics n${images.length}`}>
        {images.length ? (
          images.map((src, i) => <img key={i} src={src} alt="" loading="lazy" draggable={false} />)
        ) : (
          <span className="badge-art-emoji" aria-hidden>{badge.emoji}</span>
        )}
      </span>
      {images.length > 0 && <span className="badge-medal" aria-hidden>{badge.emoji}</span>}
      {badge.hidden && (
        <span className="badge-hidden" title="Nur du siehst dieses Abzeichen">
          <Icon name="eyeOff" size={12} />
        </span>
      )}
    </span>
  )
}

export default function BadgeTile({ badge, onClick, ...rest }: { badge: ShownBadge; onClick?: () => void } & Omit<HTMLAttributes<HTMLElement>, 'onClick'>) {
  const first = badge.items[0]
  const body = (
    <>
      <BadgeArt badge={badge} />
      <span className="badge-kind">{badge.title}</span>
      <span className="badge-names">
        {badge.items.length ? (
          badge.items.map((i) => (
            <span key={i.id} className="badge-name">
              <strong>{i.label}</strong>
              {i.sublabel && <small>{i.sublabel}</small>}
            </span>
          ))
        ) : (
          <span className="faint">Noch leer – antippen</span>
        )}
      </span>
      {badge.items.length === 1 && first?.reason && <span className="badge-reason clamp-3">{first.reason}</span>}
    </>
  )
  return onClick ? (
    <button type="button" className="badge-tile" style={badgeStyle(badge.color)} onClick={onClick} {...rest}>
      {body}
    </button>
  ) : (
    <div className="badge-tile" style={badgeStyle(badge.color)} {...rest}>
      {body}
    </div>
  )
}

// Sticker am Werk: nur die Symbole, Titel beim Zeigen
export function Stickers({ workId }: { workId: string }) {
  const badges = useStore((s) => s.profile.badges)
  const own = badges?.length ? badgesOfWork(badges, workId) : []
  if (!own.length) return null
  return (
    <span className="stickers" title={own.map((b) => b.title).join(' · ')} aria-label={own.map((b) => b.title).join(', ')}>
      {own.slice(0, 3).map((b) => (
        <span key={b.id} aria-hidden>{b.emoji}</span>
      ))}
      {own.length > 3 && <small>+{own.length - 3}</small>}
    </span>
  )
}
