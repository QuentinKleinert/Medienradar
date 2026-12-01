// Werkseite: diesem Werk ein Abzeichen geben („Lieblingsanime“, „Geheimtipp“ …)

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { badgeFromPreset, badgeItemOfWork, badgesOfWork, MAX_BADGE_ITEMS, NO_BADGES, presetsForType, type BadgePreset } from '../lib/badges'
import { useStore, useToasts } from '../lib/store'
import type { ProfileBadge, Work } from '../lib/types'
import { shelfType, uid } from '../lib/utils'
import { badgeStyle } from './BadgeTile'
import { Icon, Modal } from './ui'

export default function BadgeGive({ work }: { work: Work }) {
  const badges = useStore((s) => s.profile.badges)
  const [open, setOpen] = useState(false)
  const mine = badgesOfWork(badges, work.id)
  return (
    <>
      <button className={`btn sm${mine.length ? ' primary' : ''}`} onClick={() => setOpen(true)} title="Lieblingsanime, Geheimtipp … – steht in deinem Profil">
        {mine.length ? <span aria-hidden>{mine.slice(0, 3).map((b) => b.emoji).join(' ')}</span> : <Icon name="badge" size={14} />}{' '}
        {mine.length === 1 ? mine[0]!.title : mine.length ? `${mine.length} Abzeichen` : 'Abzeichen'}
      </button>
      {open && <GiveModal work={work} onClose={() => setOpen(false)} />}
    </>
  )
}

function GiveModal({ work, onClose }: { work: Work; onClose: () => void }) {
  const badges = useStore((s) => s.profile.badges ?? NO_BADGES)
  const entry = useStore((s) => s.entries[work.id])
  const setBadges = useStore((s) => s.setBadges)
  const push = useToasts((s) => s.push)
  const [own, setOwn] = useState('')
  const type = entry ? shelfType(work, entry) : work.type

  // Eigene und schon vergebene zuerst, dann die passenden Vorlagen
  const presets = presetsForType(type)
  const fits = (b: ProfileBadge) => !b.preset || presets.some((p) => p.id === b.preset) || b.items.some((i) => i.workId === work.id)
  const given = badges.filter(fits)
  const fresh = presets.filter((p) => !badges.some((b) => b.preset === p.id))
  const item = () => badgeItemOfWork(work, type)
  const has = (b: ProfileBadge) => b.items.some((i) => i.workId === work.id)
  const update = (id: string, items: ProfileBadge['items'], label: string) =>
    setBadges(badges.map((b) => (b.id === id ? { ...b, items } : b)), label)

  function create(p: BadgePreset) {
    setBadges([...badges, badgeFromPreset(p, [item()])], 'Abzeichen vergeben')
    push(`${p.emoji} ${p.title}: „${work.title}“`, true)
  }
  function createOwn() {
    const title = own.trim()
    if (!title) return
    setBadges([...badges, { id: uid('bd_'), title, emoji: '⭐', color: '#f5b950', items: [item()] }], 'Abzeichen vergeben')
    push(`⭐ ${title}: „${work.title}“`, true)
    setOwn('')
  }

  return (
    <Modal title={`Abzeichen für „${work.title}“`} onClose={onClose}>
      <div className="stack" style={{ gap: 6 }}>
        {given.map((b) => (
          <div key={b.id} className="badge-row" style={badgeStyle(b.color)}>
            <span className="badge-medal small" aria-hidden>{b.emoji}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <strong>{b.title}</strong>
              <span className="faint" style={{ display: 'block', overflowWrap: 'anywhere' }}>
                {b.items.length ? b.items.map((i) => i.label).join(', ') : 'noch leer'}
              </span>
            </span>
            {has(b) ? (
              <button className="btn xs" onClick={() => update(b.id, b.items.filter((i) => i.workId !== work.id), 'Abzeichen abgenommen')}>
                <Icon name="check" size={11} /> Abnehmen
              </button>
            ) : b.items.length === 0 ? (
              <button className="btn xs primary" onClick={() => update(b.id, [item()], 'Abzeichen vergeben')}>Geben</button>
            ) : (
              <span className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                <button className="btn xs primary" title={`Statt ${b.items.map((i) => i.label).join(', ')}`} onClick={() => update(b.id, [item()], 'Abzeichen vergeben')}>Ersetzen</button>
                {b.items.length < MAX_BADGE_ITEMS && (
                  <button className="btn xs" onClick={() => update(b.id, [...b.items, item()], 'Abzeichen vergeben')}>Dazu</button>
                )}
              </span>
            )}
          </div>
        ))}
        {given.length > 0 && fresh.length > 0 && <hr className="divider" style={{ margin: '6px 0' }} />}
        <div className="row" style={{ gap: 6 }}>
          {fresh.map((p) => (
            <button key={p.id} className="chip badge-chip" style={badgeStyle(p.color)} onClick={() => create(p)}>
              <span aria-hidden>{p.emoji}</span> {p.title}
            </button>
          ))}
        </div>
        <form
          className="row"
          style={{ gap: 6, marginTop: 8, flexWrap: 'nowrap' }}
          onSubmit={(e) => {
            e.preventDefault()
            createOwn()
          }}
        >
          <input className="input" value={own} maxLength={60} placeholder="Eigenes Abzeichen, z. B. Bester Plottwist" aria-label="Eigenes Abzeichen" onChange={(e) => setOwn(e.target.value)} />
          <button className="btn" disabled={!own.trim()}>Geben</button>
        </form>
        <p className="faint" style={{ marginTop: 6 }}>
          Symbol, Farbe und Begründung änderst du unter <Link to="/lieblinge">Lieblinge</Link>.
        </p>
      </div>
    </Modal>
  )
}
