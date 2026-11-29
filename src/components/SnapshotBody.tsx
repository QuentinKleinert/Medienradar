// Schreibgeschützte Darstellung einer geteilten Sammlung (Tierliste,
// Ranking oder Stack) aus ihrem Schnappschuss.

import type { SharedItem, SharedSnapshot } from '../lib/sharing'
import { Cover, Empty } from './ui'

function ItemThumb({ item }: { item: SharedItem }) {
  const round = item.refType === 'figur' || item.refType === 'person'
  if (item.image) {
    return <img src={item.image} alt="" loading="lazy" className={`item-thumb${round ? ' round' : ''}`} />
  }
  return <Cover title={item.label} size="sm" />
}

export default function SnapshotBody({ snap }: { snap: SharedSnapshot }) {
  const sorted = [...snap.items].sort((a, b) => a.position - b.position)

  // Platznummern für Rankings (gleiche Plätze berücksichtigen)
  const ranks: number[] = []
  let rank = 0
  sorted.forEach((item, i) => {
    if (i === 0 || !item.tiedWithPrev) rank = i + 1
    ranks.push(rank)
  })

  if (sorted.length === 0) return <Empty title="Diese Sammlung ist noch leer" />

  return (
    <>
      {snap.kind === 'tierlist' && (
        <>
          {snap.tiers.map((tier) => (
            <div key={tier.id} className="tier-row">
              <div className="tier-label" style={{ background: tier.color }}>{tier.name}</div>
              <div className="tier-items">
                {sorted
                  .filter((i) => i.tierId === tier.id)
                  .map((item) => (
                    <div
                      key={item.id}
                      className={`tier-chip${item.image ? ' with-img' : ''}`}
                      style={{ cursor: 'default' }}
                    >
                      {item.image && (
                        <img
                          src={item.image}
                          alt=""
                          loading="lazy"
                          className={item.refType === 'figur' || item.refType === 'person' ? 'round' : undefined}
                        />
                      )}
                      <span className="chip-text">
                        {item.label}
                        {item.sublabel && <small>{item.sublabel}</small>}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          ))}
          {sorted.some((i) => !i.tierId) && (
            <p className="faint" style={{ marginTop: 8 }}>
              {sorted.filter((i) => !i.tierId).length} Einträge sind noch nicht eingeordnet und
              werden hier nicht gezeigt.
            </p>
          )}
        </>
      )}

      {snap.kind === 'ranking' &&
        sorted.map((item, i) => (
          <div key={item.id} className="rank-row">
            <div className="rank-num">{item.tiedWithPrev ? '=' : ranks[i]}</div>
            <ItemThumb item={item} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>{item.label}</strong>
              {item.sublabel && <div className="faint">{item.sublabel}</div>}
              {item.reason && <p className="muted" style={{ marginTop: 5 }}>{item.reason}</p>}
            </div>
          </div>
        ))}

      {snap.kind === 'stack' && (
        <div className="grid tiles-auto">
          {sorted.map((item) => (
            <div key={item.id} className="card flat" style={{ display: 'flex', gap: 12, padding: 12 }}>
              <ItemThumb item={item} />
              <div style={{ minWidth: 0 }}>
                <strong>{item.label}</strong>
                {item.sublabel && <div className="faint" style={{ marginTop: 4 }}>{item.sublabel}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
