// Schreibgeschützte Darstellung einer geteilten Sammlung (Tierliste,
// Ranking oder Stack) aus ihrem Schnappschuss.

import { rankNumbers } from '../lib/collectionText'
import type { SharedItem, SharedSnapshot } from '../lib/sharing'
import { Cover, Empty } from './ui'

function ItemThumb({ item }: { item: SharedItem }) {
  const round = item.refType === 'figur' || item.refType === 'person'
  if (item.image) {
    return <img src={item.image} alt="" loading="lazy" className={`item-thumb${round ? ' round' : ''}`} />
  }
  return <Cover title={item.label} size="sm" />
}

// Begründungen einer Tierliste: In den Chips ist kein Platz, deshalb darunter
export function ItemNotes({ items }: { items: Pick<SharedItem, 'id' | 'label' | 'sublabel' | 'reason'>[] }) {
  const list = items.filter((i) => i.reason?.trim())
  if (!list.length) return null
  return (
    <section style={{ marginTop: 20 }}>
      <h3 style={{ marginBottom: 8 }}>Begründungen</h3>
      <div className="stack" style={{ gap: 10 }}>
        {list.map((i) => (
          <div key={i.id}>
            <strong>{i.label}</strong>
            {i.sublabel && <span className="faint"> · {i.sublabel}</span>}
            <p className="muted item-reason">{i.reason}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

export default function SnapshotBody({ snap }: { snap: SharedSnapshot }) {
  const sorted = [...snap.items].sort((a, b) => a.position - b.position)

  const ranks = rankNumbers(sorted)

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
          <ItemNotes items={snap.tiers.flatMap((t) => sorted.filter((i) => i.tierId === t.id))} />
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
              {item.reason && <p className="muted item-reason">{item.reason}</p>}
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
                {item.reason && <p className="muted item-reason">{item.reason}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
