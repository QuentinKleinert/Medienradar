// Abzeichen anlegen und ändern: Titel, Symbol, Farbe, was es bekommt und warum.

import { useState } from 'react'
import { BADGE_COLORS, BADGE_EMOJI, MAX_BADGE_ITEMS, NO_BADGES, presetOf } from '../lib/badges'
import { useStore, useToasts } from '../lib/store'
import type { BadgeItem, ProfileBadge } from '../lib/types'
import { uid } from '../lib/utils'
import { badgeStyle } from './BadgeTile'
import ItemPicker from './ItemPicker'
import { AutoTextarea, Cover, Icon, Modal, Switch } from './ui'

export default function BadgeEditor({ badge, isNew, onClose }: { badge: ProfileBadge; isNew?: boolean; onClose: () => void }) {
  const setBadges = useStore((s) => s.setBadges)
  const badges = useStore((s) => s.profile.badges ?? NO_BADGES)
  const push = useToasts((s) => s.push)
  const preset = presetOf(badge)
  const free = preset?.ref === 'frei'
  const [title, setTitle] = useState(badge.title)
  const [emoji, setEmoji] = useState(badge.emoji)
  const [color, setColor] = useState(badge.color)
  const [hidden, setHidden] = useState(!!badge.hidden)
  const [items, setItems] = useState<BadgeItem[]>(
    isNew && free && !badge.items.length ? [{ id: uid('bi_'), refType: 'frei', label: '' }] : badge.items,
  )
  const [emojis, setEmojis] = useState(false)
  // Auswahl offen: neuer Eintrag, oder Werk/Bild zu einem freien Text
  const [pick, setPick] = useState<{ forItem?: string } | null>(null)

  const patchItem = (id: string, patch: Partial<BadgeItem>) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...patch } : i)))
  const index = badges.findIndex((b) => b.id === badge.id)

  function save() {
    const next: ProfileBadge = {
      ...badge,
      title: title.trim() || preset?.title || 'Abzeichen',
      emoji,
      color,
      hidden: hidden || undefined,
      items: items
        .filter((i) => i.label.trim())
        .map((i) => ({ ...i, label: i.label.trim(), sublabel: i.sublabel?.trim() || undefined, reason: i.reason?.trim() || undefined })),
    }
    const list = useStore.getState().profile.badges ?? []
    setBadges(list.some((b) => b.id === badge.id) ? list.map((b) => (b.id === badge.id ? next : b)) : [...list, next])
    onClose()
  }

  function move(dir: -1 | 1) {
    const list = [...(useStore.getState().profile.badges ?? [])]
    const from = list.findIndex((b) => b.id === badge.id)
    const to = from + dir
    if (from < 0 || to < 0 || to >= list.length) return
    ;[list[from], list[to]] = [list[to]!, list[from]!]
    setBadges(list)
  }

  if (pick) {
    const target = items.find((i) => i.id === pick.forItem)
    return (
      <ItemPicker
        title={target ? 'Werk oder Figur dazu wählen' : `${title.trim() || 'Abzeichen'} – auswählen`}
        initial={target ? 'werk' : preset && preset.ref !== 'frei' ? preset.ref : 'werk'}
        types={target ? undefined : preset?.types}
        single
        has={(refType, label) => !target && items.some((i) => i.refType === refType && i.label === label)}
        onAdd={([n]) => {
          if (!n) return
          if (target) patchItem(target.id, { sublabel: target.sublabel?.trim() || n.label, image: n.image ?? target.image, workId: n.workId })
          else setItems((l) => [...l, { id: uid('bi_'), ...n }])
        }}
        onClose={() => setPick(null)}
      />
    )
  }

  return (
    <Modal title={isNew ? 'Neues Abzeichen' : 'Abzeichen ändern'} onClose={onClose}>
      <form
        className="stack"
        style={{ gap: 14 }}
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <div className="badge-head" style={badgeStyle(color)}>
          <button type="button" className="badge-medal big" aria-label="Symbol wählen" aria-expanded={emojis} title="Symbol wählen" onClick={() => setEmojis((v) => !v)}>
            {emoji}
          </button>
          <label className="field" style={{ flex: 1, minWidth: 0 }}>
            Titel
            <input className="input" value={title} maxLength={60} placeholder="z. B. Bester Plottwist" onChange={(e) => setTitle(e.target.value)} autoFocus={isNew && !preset} />
          </label>
        </div>
        {emojis && (
          <div className="emoji-grid" role="group" aria-label="Symbole">
            {BADGE_EMOJI.map((e) => (
              <button
                key={e}
                type="button"
                className={e === emoji ? 'on' : undefined}
                onClick={() => {
                  setEmoji(e)
                  setEmojis(false)
                }}
              >
                {e}
              </button>
            ))}
          </div>
        )}
        <div className="row" style={{ gap: 8 }} role="group" aria-label="Farbe">
          {BADGE_COLORS.map((c) => (
            <button key={c} type="button" className={`color-dot${c === color ? ' on' : ''}`} style={{ background: c }} aria-label={`Farbe ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} />
          ))}
        </div>

        {items.map((i, idx) => (
          <div key={i.id} className="badge-item">
            <div className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              {i.image ? (
                <img src={i.image} alt="" className={`item-thumb${i.refType === 'figur' || i.refType === 'person' ? ' round' : ''}`} />
              ) : (
                <Cover title={i.label || emoji} size="sm" />
              )}
              <div className="stack" style={{ flex: 1, minWidth: 0, gap: 7 }}>
                <AutoTextarea
                  className="input"
                  aria-label="Name"
                  placeholder={preset?.hint ?? (i.refType === 'frei' ? 'Dein Text' : 'Name')}
                  value={i.label}
                  maxLength={400}
                  autoFocus={i.refType === 'frei' && !i.label}
                  onChange={(e) => patchItem(i.id, { label: e.target.value })}
                />
                <input className="input" aria-label="Text darunter" placeholder={i.refType === 'frei' ? 'Woraus? (optional)' : 'Text darunter (optional)'} value={i.sublabel ?? ''} maxLength={240} onChange={(e) => patchItem(i.id, { sublabel: e.target.value })} />
                <AutoTextarea className="input" aria-label="Warum?" placeholder="Warum? (optional)" value={i.reason ?? ''} onChange={(e) => patchItem(i.id, { reason: e.target.value })} />
                <div className="row" style={{ gap: 4 }}>
                  {i.refType === 'frei' && (
                    <button type="button" className="btn xs" onClick={() => setPick({ forItem: i.id })}>
                      <Icon name="search" size={11} /> {i.image ? 'Anderes Bild' : 'Werk & Bild dazu'}
                    </button>
                  )}
                  {idx > 0 && (
                    <button type="button" className="btn xs" aria-label="Nach oben" onClick={() => setItems((l) => { const n = [...l]; [n[idx - 1], n[idx]] = [n[idx]!, n[idx - 1]!]; return n })}>
                      <Icon name="up" size={12} />
                    </button>
                  )}
                  <button type="button" className="btn ghost xs" onClick={() => setItems((l) => l.filter((x) => x.id !== i.id))}>
                    <Icon name="x" size={12} /> Herausnehmen
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
        {items.length < MAX_BADGE_ITEMS && (
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className={`btn sm${items.length ? '' : ' primary'}`} onClick={() => setPick({})}>
              <Icon name="search" size={13} /> {items.length ? 'Noch etwas dazu' : 'Auswählen'}
            </button>
            <button type="button" className="btn sm" onClick={() => setItems((l) => [...l, { id: uid('bi_'), refType: 'frei', label: '' }])}>
              <Icon name="pencil" size={13} /> Freier Text
            </button>
          </div>
        )}

        <Switch checked={!hidden} onChange={(v) => setHidden(!v)} label="Im Profil zeigen" hint={hidden ? 'Nur du siehst dieses Abzeichen.' : undefined} />

        <div className="row between" style={{ gap: 8 }}>
          {isNew ? (
            <button type="button" className="btn" onClick={onClose}>Abbrechen</button>
          ) : (
            <span className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn danger"
                aria-label="Abzeichen entfernen"
                title="Abzeichen entfernen"
                onClick={() => {
                  setBadges((useStore.getState().profile.badges ?? []).filter((b) => b.id !== badge.id), 'Abzeichen entfernt')
                  push(`„${badge.title}“ entfernt`, true)
                  onClose()
                }}
              >
                <Icon name="trash" size={13} />
              </button>
              {badges.length > 1 && (
                <>
                  <button type="button" className="btn" disabled={index <= 0} aria-label="Weiter nach vorn" title="Weiter nach vorn" onClick={() => move(-1)}>←</button>
                  <button type="button" className="btn" disabled={index < 0 || index >= badges.length - 1} aria-label="Weiter nach hinten" title="Weiter nach hinten" onClick={() => move(1)}>→</button>
                </>
              )}
            </span>
          )}
          <button type="submit" className="btn primary">Speichern</button>
        </div>
      </form>
    </Modal>
  )
}
