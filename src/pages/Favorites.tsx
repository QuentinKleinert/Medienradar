// Lieblinge: die eigenen Abzeichen ausstellen, anlegen, ordnen

import { useState } from 'react'
import { Link } from 'react-router-dom'
import BadgeEditor from '../components/BadgeEditor'
import BadgeTile, { badgeStyle } from '../components/BadgeTile'
import ItemPicker from '../components/ItemPicker'
import { Icon } from '../components/ui'
import { BADGE_COLORS, BADGE_GROUPS, BADGE_VISIBILITY_LABEL, badgeFromPreset, NO_BADGES, type BadgePreset } from '../lib/badges'
import { useStore, useToasts } from '../lib/store'
import type { BadgeVisibility, ProfileBadge } from '../lib/types'
import { uid } from '../lib/utils'

export function BadgeVisibilityPick() {
  const value = useStore((s) => s.profile.badgesVisibility ?? 'freunde')
  const setProfile = useStore((s) => s.setProfile)
  return (
    <div className="row" style={{ gap: 6 }} role="group" aria-label="Wer sieht deine Lieblinge?">
      {(Object.keys(BADGE_VISIBILITY_LABEL) as BadgeVisibility[]).map((v) => (
        <button key={v} className={`chip sm${value === v ? ' on' : ''}`} aria-pressed={value === v} onClick={() => setProfile({ badgesVisibility: v === 'freunde' ? undefined : v })}>
          {BADGE_VISIBILITY_LABEL[v]}
        </button>
      ))}
    </div>
  )
}

const HINT: Record<BadgeVisibility, string> = {
  oeffentlich: 'Stehen in deinem Profil ganz oben – für Freunde und alle mit deinem Profil-Link, auch im Text-Link für KI-Assistenten.',
  freunde: 'Stehen in deinem Profil ganz oben – nur für bestätigte Freunde.',
  privat: 'Nur du siehst sie. In „Alles für meine KI“ stehen sie trotzdem.',
}

export default function Favorites() {
  const badges = useStore((s) => s.profile.badges ?? NO_BADGES)
  const visibility = useStore((s) => s.profile.badgesVisibility ?? 'freunde')
  const setBadges = useStore((s) => s.setBadges)
  const push = useToasts((s) => s.push)
  const [edit, setEdit] = useState<{ badge: ProfileBadge; isNew?: boolean } | null>(null)
  const [pick, setPick] = useState<BadgePreset | null>(null)
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)

  function start(p: BadgePreset) {
    if (p.ref === 'frei') setEdit({ badge: badgeFromPreset(p), isNew: true })
    else setPick(p)
  }

  // Abzeichen an die Stelle eines anderen ziehen
  function dropOn(targetId: string) {
    const list = [...badges]
    const from = list.findIndex((b) => b.id === drag)
    const to = list.findIndex((b) => b.id === targetId)
    setDrag(null)
    setOver(null)
    if (from < 0 || to < 0 || from === to) return
    const [moved] = list.splice(from, 1)
    list.splice(to, 0, moved!)
    setBadges(list)
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Lieblinge</h1>
          <p className="sub">
            Deine Abzeichen: Lieblingsanime, Lieblingscharakter, Geheimtipp – oder eigene. Andere sehen so auf einen
            Blick, was dir am meisten bedeutet.
          </p>
        </div>
        <button
          className="btn primary"
          onClick={() => setEdit({ badge: { id: uid('bd_'), title: '', emoji: '⭐', color: BADGE_COLORS[0]!, items: [] }, isNew: true })}
        >
          <Icon name="plus" size={15} /> Eigenes Abzeichen
        </button>
      </div>

      <div className="card flat" style={{ marginBottom: 20 }}>
        <div className="row between" style={{ gap: 10 }}>
          <strong>Wer sieht sie?</strong>
          <BadgeVisibilityPick />
        </div>
        <p className="faint" style={{ marginTop: 6 }}>
          {HINT[visibility]} Einzelne kannst du ausblenden. <Link to="/profil">Profil ansehen</Link>
        </p>
      </div>

      {badges.length > 0 && (
        <div className="badge-grid" style={{ marginBottom: 28 }}>
          {badges.map((b) => (
            <BadgeTile
              key={b.id}
              badge={b}
              onClick={() => setEdit({ badge: b })}
              draggable
              aria-label={`${b.title}: ${b.items.map((i) => i.label).join(', ') || 'noch leer'} – ändern`}
              data-drop={over === b.id && drag !== b.id ? '' : undefined}
              onDragStart={(e) => {
                setDrag(b.id)
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', b.id)
              }}
              onDragEnd={() => {
                setDrag(null)
                setOver(null)
              }}
              onDragOver={(e) => {
                if (!drag) return
                e.preventDefault()
                if (over !== b.id) setOver(b.id)
              }}
              onDrop={(e) => {
                e.preventDefault()
                dropOn(b.id)
              }}
            />
          ))}
        </div>
      )}

      <h2 style={{ marginBottom: 4 }}>{badges.length ? 'Weitere Abzeichen' : 'Such dir dein erstes Abzeichen aus'}</h2>
      <p className="faint" style={{ marginBottom: 14 }}>
        Antippen und auswählen. Auf jeder Werkseite deiner Bibliothek geht es auch über „Abzeichen“.
      </p>
      {BADGE_GROUPS.map((g) => {
        const open = g.presets.filter((p) => !badges.some((b) => b.preset === p.id))
        if (!open.length) return null
        return (
          <section key={g.title} style={{ marginBottom: 18 }}>
            <h3 style={{ marginBottom: 8 }}>{g.title}</h3>
            <div className="row" style={{ gap: 8 }}>
              {open.map((p) => (
                <button key={p.id} className="chip badge-chip" style={badgeStyle(p.color)} onClick={() => start(p)}>
                  <span aria-hidden>{p.emoji}</span> {p.title}
                </button>
              ))}
            </div>
          </section>
        )
      })}

      {pick && pick.ref !== 'frei' && (
        <ItemPicker
          title={`${pick.emoji} ${pick.title}`}
          initial={pick.ref}
          types={pick.types}
          single
          has={() => false}
          onAdd={([n]) => {
            if (!n) return
            setBadges([...(useStore.getState().profile.badges ?? []), badgeFromPreset(pick, [{ id: uid('bi_'), ...n }])], 'Abzeichen vergeben')
            push(`${pick.emoji} ${pick.title}: „${n.label}“`, true)
          }}
          onClose={() => setPick(null)}
        />
      )}
      {edit && <BadgeEditor key={edit.badge.id} badge={edit.badge} isNew={edit.isNew} onClose={() => setEdit(null)} />}
    </>
  )
}
