// Sammlungs-Editor (F05/F06): Tierlisten per Drag-and-drop ODER Tastatur,
// Rankings mit Begründungen und gleichen Plätzen, Stacks mit Beschreibung.
// Teilen: privat, per widerrufbarem Link oder öffentlich.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { canGoBack, previousPath } from '../lib/nav'
import {
  CATEGORY_SOURCES,
  importWork,
  runSearch,
  searchCharacters,
  searchPeople,
  type SourceState,
} from '../lib/search'
import { searchAniListCharacters, searchAniListStaff } from '../lib/api/anilist'
import { useAuth } from '../lib/auth'
import {
  isStrongToken,
  newShareToken,
  publishCollection,
  shareUrl,
  unpublishToken,
} from '../lib/sharing'
import { useStore, useToasts } from '../lib/store'
import type {
  CharacterResult,
  Collection,
  CollectionItem,
  CollectionRefType,
  Visibility,
  Work,
} from '../lib/types'
import { COLLECTION_KIND_LABEL, MEDIA_TYPE_LABEL, VISIBILITY_HINT, VISIBILITY_LABEL } from '../lib/types'
import { copyText, normTitle, safePrompt, seriesKindLabel, uid } from '../lib/utils'
import { Cover, Empty, Icon, Modal } from '../components/ui'

export default function CollectionDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const collection = useStore((s) => s.collections.find((c) => c.id === id))
  const updateCollection = useStore((s) => s.updateCollection)
  const removeCollection = useStore((s) => s.removeCollection)
  const push = useToasts((s) => s.push)
  const [showAdd, setShowAdd] = useState(false)
  const [selectedItem, setSelectedItem] = useState<string | null>(null)
  const [fillingImages, setFillingImages] = useState(false)

  if (!collection) {
    return <Empty title="Sammlung nicht gefunden">Vielleicht liegt sie im Papierkorb.</Empty>
  }
  const c = collection

  function patch(fn: (c: Collection) => Collection) {
    updateCollection(c.id, fn)
  }

  // Charaktere/Personen ohne Bild: passendes Bild in den Quellen suchen
  const missingImages = c.items.filter(
    (i) => !i.image && (i.refType === 'figur' || i.refType === 'person'),
  ).length

  async function fillImages() {
    setFillingImages(true)
    let found = 0
    try {
      for (const item of c.items) {
        if (item.image || (item.refType !== 'figur' && item.refType !== 'person')) continue
        const name = item.label.replace(/\s*\([^)]*\)\s*/g, ' ').trim()
        try {
          const hits =
            item.refType === 'figur'
              ? await searchAniListCharacters(name)
              : await searchAniListStaff(name)
          // Bei Charakteren bevorzugt den Treffer aus dem genannten Werk nehmen
          const hint = (item.sublabel ?? '').toLowerCase()
          const best =
            hits.find((h) => h.image && hint && (h.about ?? '').toLowerCase().includes(hint)) ??
            hits.find((h) => h.image)
          if (best?.image) {
            const image = best.image
            patch((x) => ({
              ...x,
              items: x.items.map((i) => (i.id === item.id ? { ...i, image } : i)),
            }))
            found++
          }
        } catch {
          /* Quelle nicht erreichbar → Eintrag bleibt ohne Bild */
        }
        await new Promise((r) => setTimeout(r, 350))
      }
    } finally {
      setFillingImages(false)
      push(found ? `${found} Bild(er) ergänzt` : 'Keine passenden Bilder gefunden')
    }
  }

  return (
    <>
      {/* Zurück zur Übersicht aller Sammlungen (mit alter Scroll-Position) */}
      <button
        className="btn ghost sm"
        style={{ marginBottom: 14 }}
        onClick={() =>
          canGoBack(pathname) && previousPath(pathname) === '/sammlungen' ? navigate(-1) : navigate('/sammlungen')
        }
      >
        ← Sammlungen
      </button>
      <div className="page-head">
        <div style={{ flex: '1 1 420px', minWidth: 'min(100%, 420px)' }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="badge violet">{COLLECTION_KIND_LABEL[c.kind]}</span>
          </div>
          <input
            className="input"
            style={{
              background: 'transparent',
              border: 'none',
              fontSize: 25,
              fontFamily: 'var(--font-display)',
              fontWeight: 700,
              padding: '6px 0',
            }}
            value={c.title}
            onChange={(e) => patch((x) => ({ ...x, title: e.target.value }))}
            aria-label="Titel der Sammlung"
          />
          <textarea
            className="textarea"
            style={{ background: 'transparent', border: 'none', padding: 0, minHeight: 24, color: 'var(--text-dim)' }}
            placeholder="Beschreibung hinzufügen …"
            value={c.description ?? ''}
            onChange={(e) => patch((x) => ({ ...x, description: e.target.value || undefined }))}
          />
        </div>
        <div className="stack" style={{ alignItems: 'flex-end', gap: 8 }}>
          <div className="row">
            {missingImages > 0 && (
              <button className="btn" onClick={fillImages} disabled={fillingImages}>
                <Icon name="download" size={14} />
                {fillingImages ? 'Sucht Bilder …' : `Bilder ergänzen (${missingImages})`}
              </button>
            )}
            <button className="btn primary" onClick={() => setShowAdd(true)}>
              <Icon name="plus" size={14} /> Einträge
            </button>
            <button
              className="btn danger"
              onClick={() => {
                if (isStrongToken(c.shareToken)) void unpublishToken(c.shareToken)
                removeCollection(c.id)
                push(`„${c.title}“ in den Papierkorb gelegt${isStrongToken(c.shareToken) ? ' – Link widerrufen' : ''}`, true)
                navigate('/sammlungen')
              }}
            >
              <Icon name="trash" size={14} />
            </button>
          </div>
          <Sharing collection={c} />
        </div>
      </div>

      {c.kind === 'tierlist' && (
        <TierEditor c={c} patch={patch} selected={selectedItem} setSelected={setSelectedItem} />
      )}
      {c.kind === 'ranking' && <RankingEditor c={c} patch={patch} />}
      {c.kind === 'stack' && <StackEditor c={c} patch={patch} />}

      {showAdd && <AddItemsModal c={c} patch={patch} onClose={() => setShowAdd(false)} />}
    </>
  )
}

// ─── Teilen (F06) ─────────────────────────────────────────────────────────
// „Per Link“ und „Öffentlich“ veröffentlichen einen Schnappschuss auf dem
// Server. Änderungen werden automatisch nachgezogen; „Widerrufen“ löscht
// den Schnappschuss und macht den bisherigen Link ungültig. „Nur Freunde“
// hat keinen Link: Die Sammlung steht nur im Profil für bestätigte Freunde.

function Sharing({ collection: c }: { collection: Collection }) {
  const updateCollection = useStore((s) => s.updateCollection)
  const collectionsMode = useStore((s) => s.profile.collectionsMode ?? 'einzeln')
  const session = useAuth((s) => s.session)
  const push = useToasts((s) => s.push)
  const [state, setState] = useState<'idle' | 'publishing' | 'live' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)

  const shared = c.visibility === 'link' || c.visibility === 'oeffentlich'
  const token = isStrongToken(c.shareToken) ? c.shareToken : null

  async function setVisibility(v: Visibility) {
    if (v === c.visibility) return
    if (v === 'privat' || v === 'freunde') {
      if (token) {
        const r = await unpublishToken(token)
        if (!r.ok) {
          push(`Link konnte nicht widerrufen werden: ${r.error}`)
          return
        }
      }
      updateCollection(c.id, { visibility: v, shareToken: null })
      setState('idle')
      const linkGone = token ? ' – der Link funktioniert nicht mehr' : ''
      push(v === 'privat' ? `Sammlung ist privat${linkGone}` : `Nur deine Freunde sehen diese Sammlung${linkGone}`)
      return
    }
    // Alte, kurze Tokens (aus der lokalen Vorversion) durch sichere ersetzen
    updateCollection(c.id, { visibility: v, shareToken: token ?? newShareToken() })
  }

  // Veröffentlichen bzw. nach Änderungen automatisch aktualisieren
  useEffect(() => {
    if (!shared || !token || !session) return
    setState('publishing')
    const timer = setTimeout(async () => {
      const r = await publishCollection(c, token)
      setState(r.ok ? 'live' : 'error')
      setError(r.ok ? null : (r.error ?? 'Unbekannter Fehler'))
    }, 1200)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, token, session?.user.id, c.updatedAt])

  async function revoke() {
    if (!token) return
    const r = await unpublishToken(token)
    if (!r.ok) {
      push(`Widerruf fehlgeschlagen: ${r.error}`)
      return
    }
    updateCollection(c.id, { shareToken: newShareToken() })
    push('Alter Link widerrufen – ein neuer Link wurde erzeugt')
  }

  const url = token ? shareUrl(token) : null

  return (
    <div className="stack" style={{ alignItems: 'flex-end', gap: 6, maxWidth: 420 }}>
      <div className="row" style={{ gap: 6 }}>
        {(['privat', 'freunde', 'link', 'oeffentlich'] as Visibility[]).map((v) => (
          <button
            key={v}
            className={`chip${c.visibility === v ? ' on' : ''}`}
            onClick={() => setVisibility(v)}
            title={VISIBILITY_HINT[v]}
          >
            {VISIBILITY_LABEL[v]}
          </button>
        ))}
      </div>
      <p className="faint" style={{ textAlign: 'right' }}>
        {collectionsMode === 'einzeln'
          ? VISIBILITY_HINT[c.visibility]
          : c.visibility === 'link' || c.visibility === 'oeffentlich'
            ? 'Eigener Link für diese Sammlung.'
            : 'Kein eigener Link.'}
      </p>
      {/* In „Mein Profil“ gilt eine Einstellung für alle Sammlungen */}
      {collectionsMode === 'alle' && (
        <p className="faint" style={{ textAlign: 'right' }}>
          Dein Profil zeigt alle Sammlungen – diese hier {c.profileHidden ? 'ist ausgenommen' : 'erscheint dort'}.{' '}
          <button className="link-btn" onClick={() => updateCollection(c.id, { profileHidden: c.profileHidden ? undefined : true })}>
            {c.profileHidden ? 'Doch zeigen' : 'Nicht im Profil zeigen'}
          </button>
        </p>
      )}
      {collectionsMode === 'keine' && (
        <p className="faint" style={{ textAlign: 'right' }}>
          Dein Profil zeigt keine Sammlungen (einstellbar unter <Link to="/profil">Mein Profil</Link>).
        </p>
      )}

      {c.visibility === 'freunde' && !session && (
        <p className="faint" style={{ textAlign: 'right' }}>
          Freunde gibt es mit Konto – <Link to="/einstellungen?tab=konto">jetzt anmelden</Link>.
        </p>
      )}

      {shared && !session && (
        <p className="faint" style={{ textAlign: 'right' }}>
          Zum Teilen brauchst du ein Konto – der Link entsteht nach dem{' '}
          <Link to="/einstellungen?tab=konto">Anmelden</Link>.
        </p>
      )}

      {shared && session && url && (
        <>
          <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
            <span
              className={`badge ${state === 'live' ? 'green' : state === 'error' ? 'red' : 'neutral'}`}
            >
              {state === 'live'
                ? 'Link aktiv'
                : state === 'error'
                  ? 'Fehler'
                  : 'Wird veröffentlicht …'}
            </span>
            <button
              className="btn xs primary"
              disabled={state !== 'live'}
              onClick={async () => {
                if (await copyText(url)) {
                  push('Link kopiert – wer ihn hat, kann die Sammlung ansehen und weitergeben')
                } else if (safePrompt('Link zum Kopieren:', url) === null) {
                  push('Kopieren nicht möglich – bitte „Öffnen“ nutzen und die Adresse kopieren')
                }
              }}
            >
              <Icon name="link" size={11} /> Link kopieren
            </button>
            <a className="btn xs" href={url} target="_blank" rel="noreferrer">
              Öffnen ↗
            </a>
            <button className="btn xs danger" onClick={revoke}>
              Widerrufen
            </button>
          </div>
          {error && <p style={{ color: 'var(--red)', fontSize: 12.5, textAlign: 'right' }}>{error}</p>}
          <p className="faint" style={{ textAlign: 'right' }}>
            Geteilt werden nur Titel, Beschreibung und Einträge dieser Sammlung – nichts
            aus deiner Bibliothek. Änderungen erscheinen automatisch unter dem Link.
          </p>
        </>
      )}

      <Link className="faint" to={`/s/vorschau/${c.id}`}>
        <Icon name="eye" size={12} /> So sehen es andere (Vorschau)
      </Link>
    </div>
  )
}

// Bild eines Eintrags: eigenes Bild (z. B. Charakter) oder Cover des Werks
function itemImage(item: CollectionItem, works: Record<string, Work>): string | undefined {
  return item.image ?? (item.workId ? works[item.workId]?.image : undefined)
}

function Thumb({ item }: { item: CollectionItem }) {
  const works = useStore((s) => s.works)
  const img = itemImage(item, works)
  const round = item.refType === 'figur' || item.refType === 'person'
  if (img) {
    return <img src={img} alt="" loading="lazy" className={`item-thumb${round ? ' round' : ''}`} />
  }
  return <Cover title={item.label} size="sm" />
}

// ─── Tierlisten-Editor ───────────────────────────────────────────────────

const TIER_COLORS = ['#e8655f', '#f5b950', '#58c2b4', '#7a93c4', '#a78bda', '#8b8fa3', '#6fce8f']

function TierEditor({
  c,
  patch,
  selected,
  setSelected,
}: {
  c: Collection
  patch: (fn: (c: Collection) => Collection) => void
  selected: string | null
  setSelected: (id: string | null) => void
}) {
  const [dragOver, setDragOver] = useState<string | null>(null)
  const works = useStore((s) => s.works)

  function moveItem(itemId: string, tierId: string | null, position?: number) {
    // Fokus nach dem Re-Rendern wiederherstellen (Tastaturbedienung)
    requestAnimationFrame(() => {
      document.querySelector<HTMLElement>(`[data-chip="${itemId}"]`)?.focus()
    })
    patch((x) => {
      const items = x.items.map((i) => ({ ...i }))
      const item = items.find((i) => i.id === itemId)
      if (!item) return x
      item.tierId = tierId
      const siblings = items
        .filter((i) => i.tierId === tierId && i.id !== itemId)
        .sort((a, b) => a.position - b.position)
      const pos = position ?? siblings.length
      siblings.splice(Math.max(0, Math.min(pos, siblings.length)), 0, item)
      siblings.forEach((i, idx) => (i.position = idx))
      return { ...x, items }
    })
  }

  function onKeyDown(e: React.KeyboardEvent, item: CollectionItem) {
    const tierOrder: (string | null)[] = [...c.tiers.map((t) => t.id), null]
    const currentTierIdx = tierOrder.indexOf(item.tierId ?? null)
    if (e.key === 'ArrowUp' && currentTierIdx > 0) {
      e.preventDefault()
      moveItem(item.id, tierOrder[currentTierIdx - 1] ?? null)
    } else if (e.key === 'ArrowDown' && currentTierIdx < tierOrder.length - 1) {
      e.preventDefault()
      moveItem(item.id, tierOrder[currentTierIdx + 1] ?? null)
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      moveItem(item.id, item.tierId ?? null, item.position - 1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      moveItem(item.id, item.tierId ?? null, item.position + 1)
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      patch((x) => ({ ...x, items: x.items.filter((i) => i.id !== item.id) }))
    }
  }

  function renderChip(item: CollectionItem) {
    const img = itemImage(item, works)
    return (
      <div
        key={item.id}
        className={`tier-chip${img ? ' with-img' : ''}${selected === item.id ? ' selected' : ''}`}
        data-chip={item.id}
        draggable
        tabIndex={0}
        role="button"
        aria-label={`${item.label} – mit Pfeiltasten verschieben, Entf entfernt`}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', item.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onClick={() => setSelected(selected === item.id ? null : item.id)}
        onKeyDown={(e) => onKeyDown(e, item)}
      >
        {img && (
          <img
            src={img}
            alt=""
            draggable={false}
            loading="lazy"
            className={item.refType === 'figur' || item.refType === 'person' ? 'round' : undefined}
          />
        )}
        <span className="chip-text">
          {item.label}
          {item.sublabel && <small>{item.sublabel}</small>}
        </span>
      </div>
    )
  }

  function dropZoneProps(tierId: string | null) {
    const key = tierId ?? '__pool__'
    return {
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault()
        setDragOver(key)
      },
      onDragLeave: () => setDragOver(null),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault()
        setDragOver(null)
        const id = e.dataTransfer.getData('text/plain')
        if (id) moveItem(id, tierId)
      },
      className: `tier-items${dragOver === key ? ' drag-over' : ''}`,
    }
  }

  const pool = c.items.filter((i) => !i.tierId).sort((a, b) => a.position - b.position)

  return (
    <>
      <p className="faint" style={{ marginBottom: 14 }}>
        Ziehen mit der Maus oder per Tastatur: Chip fokussieren, Pfeiltasten ↑↓ wechseln
        die Stufe, ←→ ändern die Reihenfolge, Entf entfernt den Eintrag.
      </p>
      {c.tiers.map((tier) => (
        <div key={tier.id} className="tier-row">
          <div className="tier-label" style={{ background: tier.color }}>
            <input
              value={tier.name}
              aria-label="Stufenname"
              onChange={(e) =>
                patch((x) => ({
                  ...x,
                  tiers: x.tiers.map((t) => (t.id === tier.id ? { ...t, name: e.target.value } : t)),
                }))
              }
              style={{
                all: 'unset',
                width: '100%',
                textAlign: 'center',
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: 20,
              }}
            />
            <div className="row" style={{ gap: 3 }}>
              <input
                type="color"
                value={tier.color}
                aria-label="Stufenfarbe"
                onChange={(e) =>
                  patch((x) => ({
                    ...x,
                    tiers: x.tiers.map((t) => (t.id === tier.id ? { ...t, color: e.target.value } : t)),
                  }))
                }
                style={{ width: 18, height: 18, border: 'none', background: 'none', padding: 0, cursor: 'pointer' }}
              />
              <button
                style={{ all: 'unset', cursor: 'pointer', opacity: 0.7, display: 'inline-flex' }}
                aria-label={`Stufe ${tier.name} löschen`}
                title="Stufe löschen (Einträge wandern in den Pool)"
                onClick={() =>
                  patch((x) => ({
                    ...x,
                    tiers: x.tiers.filter((t) => t.id !== tier.id),
                    items: x.items.map((i) => (i.tierId === tier.id ? { ...i, tierId: null } : i)),
                  }))
                }
              >
                <Icon name="x" size={12} />
              </button>
            </div>
          </div>
          <div {...dropZoneProps(tier.id)}>
            {c.items
              .filter((i) => i.tierId === tier.id)
              .sort((a, b) => a.position - b.position)
              .map(renderChip)}
          </div>
        </div>
      ))}

      <button
        className="btn sm ghost"
        onClick={() =>
          patch((x) => ({
            ...x,
            tiers: [
              ...x.tiers,
              { id: uid('t_'), name: '?', color: TIER_COLORS[x.tiers.length % TIER_COLORS.length]! },
            ],
          }))
        }
      >
        <Icon name="plus" size={13} /> Stufe hinzufügen
      </button>

      <h3 style={{ margin: '18px 0 8px' }}>Noch nicht eingeordnet ({pool.length})</h3>
      <div className="tier-row" style={{ borderStyle: 'dashed' }}>
        <div className="tier-label" style={{ background: 'var(--surface-3)', color: 'var(--text-dim)' }}>
          <Icon name="layers" size={18} />
          <small>Pool</small>
        </div>
        <div {...dropZoneProps(null)}>
          {pool.length === 0 && <span className="faint" style={{ alignSelf: 'center' }}>Alles einsortiert ✓</span>}
          {pool.map(renderChip)}
        </div>
      </div>
    </>
  )
}

// ─── Ranking-Editor ──────────────────────────────────────────────────────

function RankingEditor({
  c,
  patch,
}: {
  c: Collection
  patch: (fn: (c: Collection) => Collection) => void
}) {
  const sorted = useMemo(() => [...c.items].sort((a, b) => a.position - b.position), [c.items])

  // Platznummern unter Berücksichtigung gleicher Plätze
  const ranks = useMemo(() => {
    const out: number[] = []
    let rank = 0
    sorted.forEach((item, i) => {
      if (i === 0 || !item.tiedWithPrev) rank = i + 1
      out.push(rank)
    })
    return out
  }, [sorted])

  function move(idx: number, dir: -1 | 1) {
    patch((x) => {
      const items = [...x.items].sort((a, b) => a.position - b.position)
      const j = idx + dir
      if (j < 0 || j >= items.length) return x
      const tmp = items[idx]!
      items[idx] = items[j]!
      items[j] = tmp
      return { ...x, items: items.map((it, k) => ({ ...it, position: k })) }
    })
  }

  // ── Ziehen & Ablegen ──
  // Die Zeile ist nur ziehbar, solange der Griff gedrückt ist – so bleiben
  // Textfelder in der Zeile normal bedienbar.
  const [grabId, setGrabId] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null)

  function dropOn(targetId: string, after: boolean) {
    const sourceId = dragId
    setDragId(null)
    setGrabId(null)
    setOver(null)
    if (!sourceId || sourceId === targetId) return
    patch((x) => {
      const items = [...x.items].sort((a, b) => a.position - b.position)
      const from = items.findIndex((it) => it.id === sourceId)
      if (from < 0) return x
      const [moved] = items.splice(from, 1)
      let to = items.findIndex((it) => it.id === targetId)
      if (to < 0) return x
      if (after) to += 1
      items.splice(to, 0, moved!)
      return {
        ...x,
        items: items.map((it, k) => ({
          ...it,
          position: k,
          // Der erste Platz kann nicht „gleich wie darüber“ sein
          tiedWithPrev: k === 0 ? false : it.tiedWithPrev,
        })),
      }
    })
  }

  return (
    <>
      <p className="faint" style={{ marginBottom: 14 }}>
        Am Griff links ziehen, um die Reihenfolge zu ändern – oder die Pfeile nutzen.
        Optional gleiche Plätze („=“) und eine Begründung pro Platz.
      </p>
      {sorted.length === 0 && <Empty title="Noch leer">Füge Einträge über den Button oben hinzu.</Empty>}
      {sorted.map((item, i) => (
        <div
          key={item.id}
          className={`rank-row${dragId === item.id ? ' dragging' : ''}${
            over?.id === item.id && dragId !== item.id ? (over.after ? ' drop-after' : ' drop-before') : ''
          }`}
          draggable={grabId === item.id}
          onDragStart={(e) => {
            setDragId(item.id)
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', item.id)
          }}
          onDragEnd={() => {
            setDragId(null)
            setGrabId(null)
            setOver(null)
          }}
          onDragOver={(e) => {
            if (!dragId) return
            e.preventDefault()
            const rect = e.currentTarget.getBoundingClientRect()
            const after = e.clientY > rect.top + rect.height / 2
            if (over?.id !== item.id || over.after !== after) setOver({ id: item.id, after })
          }}
          onDrop={(e) => {
            e.preventDefault()
            const rect = e.currentTarget.getBoundingClientRect()
            dropOn(item.id, e.clientY > rect.top + rect.height / 2)
          }}
        >
          <div
            className="rank-grip"
            title="Ziehen zum Verschieben"
            aria-hidden
            onMouseDown={() => setGrabId(item.id)}
            onMouseUp={() => setGrabId(null)}
            onTouchStart={() => setGrabId(item.id)}
          >
            <Icon name="grip" size={16} />
          </div>
          <div className="rank-num">{item.tiedWithPrev ? '=' : ranks[i]}</div>
          <Thumb item={item} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row between">
              <strong>{item.label}</strong>
              <div className="row" style={{ gap: 4 }}>
                {i > 0 && (
                  <button
                    className={`btn xs${item.tiedWithPrev ? ' primary' : ''}`}
                    title="Gleicher Platz wie der Eintrag darüber"
                    onClick={() =>
                      patch((x) => ({
                        ...x,
                        items: x.items.map((it) =>
                          it.id === item.id ? { ...it, tiedWithPrev: !it.tiedWithPrev } : it,
                        ),
                      }))
                    }
                  >
                    = Platz
                  </button>
                )}
                <button className="btn xs" disabled={i === 0} aria-label="Nach oben" onClick={() => move(i, -1)}>
                  <Icon name="up" size={12} />
                </button>
                <button className="btn xs" disabled={i === sorted.length - 1} aria-label="Nach unten" onClick={() => move(i, 1)}>
                  <Icon name="down" size={12} />
                </button>
                <button
                  className="btn ghost xs"
                  aria-label="Entfernen"
                  onClick={() => patch((x) => ({ ...x, items: x.items.filter((it) => it.id !== item.id) }))}
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
            </div>
            {item.sublabel && <div className="faint">{item.sublabel}</div>}
            <input
              className="input"
              style={{ marginTop: 7, fontSize: 13 }}
              placeholder="Begründung für diesen Platz (optional)"
              value={item.reason ?? ''}
              onChange={(e) =>
                patch((x) => ({
                  ...x,
                  items: x.items.map((it) =>
                    it.id === item.id ? { ...it, reason: e.target.value || undefined } : it,
                  ),
                }))
              }
            />
          </div>
        </div>
      ))}
    </>
  )
}

// ─── Stack-Editor ────────────────────────────────────────────────────────

function StackEditor({
  c,
  patch,
}: {
  c: Collection
  patch: (fn: (c: Collection) => Collection) => void
}) {
  const sorted = [...c.items].sort((a, b) => a.position - b.position)
  return (
    <>
      <p className="faint" style={{ marginBottom: 14 }}>
        Ein Stack bündelt Werke nach Thema oder Stimmung – er darf Anime, Spiele, Filme
        und Bücher mischen und braucht keine Wertung.
      </p>
      {sorted.length === 0 && <Empty title="Noch leer">Füge Einträge über den Button oben hinzu.</Empty>}
      <div className="grid tiles-auto">
        {sorted.map((item) => (
          <div key={item.id} className="card flat" style={{ display: 'flex', gap: 12, padding: 12 }}>
            <Thumb item={item} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                {item.workId ? (
                  <Link to={`/werk/${item.workId}`} style={{ color: 'inherit', fontWeight: 600 }}>
                    {item.label}
                  </Link>
                ) : (
                  <strong>{item.label}</strong>
                )}
                <button
                  className="btn ghost xs"
                  aria-label="Entfernen"
                  onClick={() => patch((x) => ({ ...x, items: x.items.filter((it) => it.id !== item.id) }))}
                >
                  <Icon name="x" size={12} />
                </button>
              </div>
              {item.sublabel && <div className="faint" style={{ marginTop: 4 }}>{item.sublabel}</div>}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

// ─── Einträge hinzufügen (Live-Suche mit Bildern) ────────────────────────

const REF_LABEL: Record<CollectionRefType, string> = {
  werk: 'Werk',
  figur: 'Charakter',
  person: 'Person',
  genre: 'Genre',
}

interface Pick {
  key: string
  label: string
  sublabel?: string
  image?: string
  work?: Work // externer Treffer, wird beim Hinzufügen in den Katalog übernommen
  workId?: string // bereits im Katalog
}

function AddItemsModal({
  c,
  patch,
  onClose,
}: {
  c: Collection
  patch: (fn: (c: Collection) => Collection) => void
  onClose: () => void
}) {
  const works = useStore((s) => s.works)
  const push = useToasts((s) => s.push)
  const [query, setQuery] = useState('')
  const [refType, setRefType] = useState<CollectionRefType>('werk')
  const [remote, setRemote] = useState<Pick[]>([])
  const [loading, setLoading] = useState(false)
  const cancelRef = useRef<(() => void) | null>(null)

  // Treffer aus dem eigenen Katalog (sofort)
  const localPicks = useMemo<Pick[]>(() => {
    const nq = normTitle(query)
    if (refType === 'werk') {
      return Object.values(works)
        .filter((w) => !nq || normTitle(w.title).includes(nq))
        .slice(0, nq ? 6 : 8)
        .map((w) => ({
          key: `local:${w.id}`,
          label: w.title,
          sublabel: [w.isCollection ? seriesKindLabel(w.type) : MEDIA_TYPE_LABEL[w.type], w.year].filter(Boolean).join(' · '),
          image: w.image,
          workId: w.id,
        }))
    }
    if (refType === 'person') {
      const people = new Map<string, string>()
      for (const w of Object.values(works)) for (const p of w.people ?? []) people.set(p.name, p.role)
      return [...people.entries()]
        .filter(([name]) => !nq || normTitle(name).includes(nq))
        .slice(0, 6)
        .map(([name, role]) => ({ key: `localp:${name}`, label: name, sublabel: role }))
    }
    return []
  }, [works, query, refType])

  // Externe Live-Suche (debounced)
  useEffect(() => {
    cancelRef.current?.()
    setRemote([])
    const q = query.trim()
    if (q.length < 2 || refType === 'genre') {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const timer = setTimeout(() => {
      if (refType === 'werk') {
        const states: Record<string, SourceState> = {}
        const stop = runSearch(q, 'alle', (st) => {
          if (cancelled) return
          states[st.key] = st
          const seen = new Set<string>()
          const picks: Pick[] = []
          for (const key of CATEGORY_SOURCES.alle) {
            for (const w of states[key]?.works ?? []) {
              const k = `${w.type}:${normTitle(w.title)}`
              if (seen.has(k)) continue
              seen.add(k)
              picks.push({
                key: `${w.external.source}:${w.external.id}`,
                label: w.title,
                sublabel: [w.isCollection ? seriesKindLabel(w.type) : MEDIA_TYPE_LABEL[w.type], w.year].filter(Boolean).join(' · '),
                image: w.image,
                work: w,
              })
            }
          }
          setRemote(picks.slice(0, 14))
          setLoading(Object.values(states).some((x) => x.loading))
        })
        cancelRef.current = () => {
          cancelled = true
          stop()
        }
      } else {
        const run = refType === 'figur' ? searchCharacters : searchPeople
        run(q, (res: CharacterResult[], done: boolean) => {
          if (cancelled) return
          setRemote(
            res.map((r) => ({
              key: `${r.source}:${r.sourceId}`,
              label: r.name,
              sublabel: r.about,
              image: r.image,
            })),
          )
          if (done) setLoading(false)
        })
        cancelRef.current = () => {
          cancelled = true
        }
      }
    }, 320)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, refType])

  function addPick(p: Pick) {
    const workId = p.workId ?? (p.work ? importWork(p.work) : undefined)
    addItem(p.label, p.sublabel, workId, p.image)
  }

  function addItem(label: string, sublabel?: string, workId?: string, image?: string) {
    patch((x) => {
      if (x.items.some((i) => i.label === label && i.refType === refType)) return x
      const maxPos = Math.max(
        -1,
        ...x.items.filter((i) => (x.kind === 'tierlist' ? !i.tierId : true)).map((i) => i.position),
      )
      return {
        ...x,
        items: [
          ...x.items,
          { id: uid('ci_'), refType, workId, label, sublabel, image, tierId: null, position: maxPos + 1 },
        ],
      }
    })
    push(`„${label}“ hinzugefügt`)
  }

  // Lokale Treffer zuerst, externe ohne Dubletten dahinter
  const picks = useMemo(() => {
    const seen = new Set(localPicks.map((p) => normTitle(p.label)))
    return [...localPicks, ...remote.filter((p) => !seen.has(normTitle(p.label)))]
  }, [localPicks, remote])

  const round = refType === 'figur' || refType === 'person'

  return (
    <Modal title="Einträge hinzufügen" onClose={onClose} wide>
      <div className="row" style={{ marginBottom: 12 }}>
        {(Object.keys(REF_LABEL) as CollectionRefType[]).map((t) => (
          <button key={t} className={`chip${refType === t ? ' on' : ''}`} onClick={() => setRefType(t)}>
            {REF_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="search-box" style={{ padding: '9px 13px' }}>
        <Icon name="search" size={17} />
        <input
          style={{ fontSize: 15 }}
          placeholder={
            refType === 'werk'
              ? 'Werk suchen – eigener Katalog und alle Quellen …'
              : refType === 'figur'
                ? 'Charakter suchen, z. B. „Levi“ oder „Saber“ …'
                : refType === 'person'
                  ? 'Person suchen (Sprecher:in, Regie, Autor:in) …'
                  : 'Genre eintragen und Enter drücken …'
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query.trim() && refType === 'genre') {
              addItem(query.trim())
              setQuery('')
            }
          }}
          autoFocus
        />
        {loading && <span className="spinner" />}
      </div>
      <p className="faint" style={{ marginTop: 6 }}>
        {refType === 'figur'
          ? 'Charaktere mit Bild aus MyAnimeList, AniList und VNDB.'
          : refType === 'werk'
            ? 'Treffer aus deinem Katalog stehen oben; externe Treffer werden beim Hinzufügen übernommen.'
            : 'Fehlende Einträge kannst du unten frei ergänzen.'}
      </p>

      <div className="stack" style={{ marginTop: 12, maxHeight: 360, overflowY: 'auto', gap: 6 }}>
        {picks.map((p) => {
          const exists = c.items.some((i) => i.label === p.label && i.refType === refType)
          return (
            <div key={p.key} className="pick-row">
              {p.image ? (
                <img src={p.image} alt="" loading="lazy" className={`item-thumb${round ? ' round' : ''}`} />
              ) : (
                <Cover title={p.label} size="sm" />
              )}
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ fontSize: 13.5 }}>{p.label}</strong>
                {p.sublabel && <div className="faint">{p.sublabel}</div>}
              </span>
              {exists ? (
                <span className="badge green"><Icon name="check" size={11} /> Drin</span>
              ) : (
                <button className="btn xs primary" onClick={() => addPick(p)}>
                  <Icon name="plus" size={11} /> Hinzufügen
                </button>
              )}
            </div>
          )
        })}
        {query.trim() && (
          <button
            className="btn sm"
            onClick={() => {
              addItem(query.trim())
              setQuery('')
            }}
          >
            <Icon name="plus" size={13} /> „{query.trim()}“ frei als {REF_LABEL[refType]} hinzufügen (ohne Bild)
          </button>
        )}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn" onClick={onClose}>Fertig</button>
      </div>
    </Modal>
  )
}
