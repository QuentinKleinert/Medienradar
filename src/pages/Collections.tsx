// Sammlungen (F05): Tierlisten, Rankings und Stacks – ohne Vorlagenzwang.

import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useStore } from '../lib/store'
import type { Collection, CollectionKind } from '../lib/types'
import { COLLECTION_KIND_LABEL, VISIBILITY_LABEL } from '../lib/types'
import { nowISO, uid } from '../lib/utils'
import { badgeStyle } from '../components/BadgeTile'
import { Empty, Icon, Modal } from '../components/ui'

const KIND_INFO: Record<CollectionKind, { desc: string; example: string; icon: string }> = {
  tierlist: {
    desc: 'Gruppen mit selbst benannten Stufen; Reihenfolge innerhalb einer Stufe optional.',
    example: 'Lieblingscharaktere in S bis D',
    icon: 'layers',
  },
  ranking: {
    desc: 'Eindeutige nummerierte Reihenfolge; optional gleiche Plätze und Begründungen.',
    example: 'Meine zehn besten Rollenspiele',
    icon: 'chart',
  },
  stack: {
    desc: 'Thematische Auswahl mit Beschreibung – ganz ohne Wertung, gern medienübergreifend.',
    example: 'Anime mit einem OP Main Character',
    icon: 'library',
  },
}

export default function Collections() {
  const collections = useStore((s) => s.collections)
  const badgeCount = useStore((s) => s.profile.badges?.length ?? 0)
  const [showCreate, setShowCreate] = useState(false)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Sammlungen</h1>
          <p className="sub">
            Tierlisten, Rankings und thematische Stacks – für Werke, Personen, Figuren
            und Genres. Vorlagen braucht es nicht: Du startest leer oder aus deinen
            eigenen Zusammenstellungen.
          </p>
        </div>
        <button className="btn primary" onClick={() => setShowCreate(true)}>
          <Icon name="plus" size={15} /> Neue Sammlung
        </button>
      </div>

      <Link to="/lieblinge" className="card flat badge-link">
        <span className="badge-medal small" style={badgeStyle('#f5b950')} aria-hidden>👑</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <strong>Lieblinge</strong>
          <span className="faint" style={{ display: 'block' }}>
            {badgeCount
              ? `${badgeCount} Abzeichen – was dir am meisten bedeutet`
              : 'Abzeichen fürs Profil: Lieblingsanime, Lieblingscharakter, Geheimtipp …'}
          </span>
        </span>
        <span className="faint">ansehen →</span>
      </Link>

      {(['tierlist', 'ranking', 'stack'] as CollectionKind[]).map((kind) => {
        const items = collections.filter((c) => c.kind === kind)
        return (
          <section key={kind} style={{ marginBottom: 26 }}>
            <h2 style={{ marginBottom: 4 }}>{{ tierlist: 'Tierlisten', ranking: 'Rankings', stack: 'Stacks' }[kind]}</h2>
            <p className="faint" style={{ marginBottom: 12 }}>
              {KIND_INFO[kind].desc} <em>Beispiel: {KIND_INFO[kind].example}</em>
            </p>
            {items.length === 0 ? (
              <p className="muted">Noch keine.</p>
            ) : (
              <div className="grid tiles-auto">
                {items.map((c) => (
                  <Link key={c.id} to={`/sammlungen/${c.id}`} className="card flat" style={{ color: 'inherit' }}>
                    <div className="row between">
                      <h3>{c.title}</h3>
                      <span className={`badge ${c.visibility === 'privat' ? 'neutral' : c.visibility === 'freunde' ? 'violet' : c.visibility === 'link' ? 'amber' : 'green'}`}>
                        {VISIBILITY_LABEL[c.visibility]}
                      </span>
                    </div>
                    {c.description && (
                      <p className="muted clamp-2" style={{ marginTop: 6 }}>{c.description}</p>
                    )}
                    <p className="faint" style={{ marginTop: 8 }}>
                      {c.items.length} Einträge
                      {kind === 'tierlist' && ` · ${c.tiers.length} Stufen`}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )
      })}

      {collections.length === 0 && (
        <Empty title="Noch keine Sammlungen">Leg einfach los – ganz ohne Vorlage.</Empty>
      )}

      {showCreate && <CreateModal onClose={() => setShowCreate(false)} />}
    </>
  )
}

function CreateModal({ onClose }: { onClose: () => void }) {
  const addCollection = useStore((s) => s.addCollection)
  const navigate = useNavigate()
  const [kind, setKind] = useState<CollectionKind>('tierlist')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')

  function create() {
    if (!title.trim()) return
    const c: Collection = {
      id: uid('col_'),
      kind,
      title: title.trim(),
      description: description.trim() || undefined,
      visibility: 'privat',
      shareToken: null,
      tiers:
        kind === 'tierlist'
          ? [
              { id: uid('t_'), name: 'S', color: '#e8655f' },
              { id: uid('t_'), name: 'A', color: '#f5b950' },
              { id: uid('t_'), name: 'B', color: '#58c2b4' },
              { id: uid('t_'), name: 'C', color: '#7a93c4' },
              { id: uid('t_'), name: 'D', color: '#8b8fa3' },
            ]
          : [],
      items: [],
      createdAt: nowISO(),
      updatedAt: nowISO(),
    }
    addCollection(c)
    onClose()
    navigate(`/sammlungen/${c.id}`)
  }

  return (
    <Modal title="Neue Sammlung" onClose={onClose}>
      <div className="stack">
        <div className="grid cols-3" style={{ gap: 10 }}>
          {(['tierlist', 'ranking', 'stack'] as CollectionKind[]).map((k) => (
            <button
              key={k}
              className="card flat"
              style={{
                cursor: 'pointer',
                textAlign: 'left',
                borderColor: kind === k ? 'var(--accent)' : undefined,
                background: kind === k ? 'var(--accent-soft)' : undefined,
              }}
              onClick={() => setKind(k)}
            >
              <div className="row" style={{ gap: 8, marginBottom: 6 }}>
                <Icon name={KIND_INFO[k].icon} size={16} />
                <strong>{COLLECTION_KIND_LABEL[k]}</strong>
              </div>
              <p className="faint">{KIND_INFO[k].desc}</p>
            </button>
          ))}
        </div>
        <label className="field">
          Name *
          <input
            className="input"
            placeholder={KIND_INFO[kind].example}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
          />
        </label>
        <label className="field">
          Beschreibung (optional{kind === 'stack' ? ', beim Stack empfohlen' : ''})
          <textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn primary" onClick={create} disabled={!title.trim()}>
            <Icon name="plus" size={14} /> Anlegen
          </button>
        </div>
      </div>
    </Modal>
  )
}
