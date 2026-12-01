// Darstellung eines Profil-Schnappschusses: Kopf, Sammlungen, Bibliothek
// (filter- und sortierbar, wahlweise nach Kategorie gruppiert) und geteilte
// Tagebucheinträge. Wird für Freundesprofile, die öffentliche Ansicht und
// die eigene Vorschau verwendet.

import { useMemo, useState } from 'react'
import {
  PROFILE_TYPE_ORDER,
  typePlural,
  type ProfileLibraryItem,
  type ProfileSnapshot,
  type SharedBadge,
  type SharedSnapshot,
} from '../lib/sharing'
import { COLLECTION_KIND_LABEL, MEDIA_TYPE_LABEL, STATUS_LABEL, type EntryStatus, type MediaType } from '../lib/types'
import { formatDate, formatRating, normTitle } from '../lib/utils'
import HintsPopover from './HintsPopover'
import { SECTION_DEFS, sectionPrefOf, type SectionStatus } from '../lib/statusSections'
import BadgeTile, { badgeStyle } from './BadgeTile'
import SnapshotBody from './SnapshotBody'
import type { TileBadge } from '../lib/libraryView'
import { Cover, Icon, Modal } from './ui'

const STATUS_CLS: Record<EntryStatus, string> = {
  aktiv: 'accent',
  pausiert: 'amber',
  geplant: 'neutral',
  abgeschlossen: 'green',
  gelegentlich: 'violet',
  abgebrochen: 'red',
}

type Sort = 'bewertung' | 'az' | 'jahr'

// Alle Hinweise eines Profil-Eintrags (wie auf der Kachel), mit Erklärung
function profileHints(item: ProfileLibraryItem): TileBadge[] {
  const out: TileBadge[] = []
  if (item.plan) out.push({ text: `Vorhaben: ${item.plan.length > 24 ? `${item.plan.slice(0, 23)}…` : item.plan}`, cls: 'accent', title: item.plan })
  for (const p of item.planned ?? []) out.push({ text: p.badge, cls: 'accent', title: p.text })
  if (item.scope) out.push({ text: item.scope, cls: 'outline', title: item.scopeText })
  if (item.scopeRest) out.push({ text: item.scopeRest, cls: 'accent', title: item.scopeText })
  for (const x of item.extras ?? []) out.push({ text: x.badge, cls: 'violet', title: x.text })
  if (item.announced) out.push({ text: item.announced, cls: 'amber', title: 'Noch nicht erschienen' })
  if (item.subs) out.push({ text: item.subs.badge, cls: 'violet', title: item.subs.text })
  if (item.excluded) out.push({ text: item.excluded.badge, cls: 'outline', title: item.excluded.text })
  if (item.kindNote === 'Spielereihe') out.push({ text: 'Spielereihe', cls: 'outline', title: 'Die ganze Reihe als ein Eintrag' })
  // Erklärung nur, wenn mehr drinsteht als auf dem Schild (z. B. der Termin)
  if (item.waiting) {
    const [head, ...rest] = item.waiting.split(' · ')
    out.push({ text: head!, cls: 'amber', title: rest.length ? rest.join(' · ') : undefined })
  }
  if (item.pending) out.push({ text: item.pending.badge, cls: 'amber', title: item.pending.text })
  if (item.detail) out.push({ text: item.detail.badge, cls: 'amber', title: item.detail.text })
  return out
}

// Freigegebene Details eines Werks (Antippen im Profil): Bewertung,
// Bewertungstext, Zeitraum, Einzelbewertungen, Teile, Tags, Warten, Vorhaben
function ItemDetails({ item }: { item: ProfileLibraryItem }) {
  const d = item.details ?? {}
  // Was nicht schon eigene Zeilen hat (Vorhaben, Warten, Einzelbewertungen)
  // (die Teile stehen schon unter „Teile & Ableger“)
  const partBadges = new Set(
    d.parts ? [item.subs?.badge, ...(item.planned ?? []).filter((p) => p.kind === 'teil').map((p) => p.badge)] : [],
  )
  const more = profileHints(item).filter(
    (h) =>
      h.title !== item.plan &&
      !(item.waiting && item.waiting.startsWith(h.text)) &&
      h.text !== item.detail?.badge &&
      !partBadges.has(h.text),
  )
  return (
    <div className="stack item-details" style={{ gap: 16 }}>
      <div className="row" style={{ gap: 14, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <Cover title={item.title} image={item.image} />
        <div className="stack" style={{ gap: 6, minWidth: 0 }}>
          <span className="faint">
            {MEDIA_TYPE_LABEL[item.type]}
            {item.year ? ` · ${item.year}` : ''}
            {item.kindNote ? ` · ${item.kindNote}` : ''}
          </span>
          <span className="row" style={{ gap: 6 }}>
            <span className={`badge ${STATUS_CLS[item.status]}`}>{STATUS_LABEL[item.status]}</span>
            {item.rating != null && (
              <span className="badge amber item-rating">
                ★ {formatRating(item.rating)}/10{item.ratingAvg ? ' · Ø der Einzelbewertungen' : ''}
              </span>
            )}
            {item.favorite && <span className="badge amber">★ Favorit</span>}
            {item.stickers?.map((x) => (
              <span key={x.title} className="badge violet">{x.emoji} {x.title}</span>
            ))}
          </span>
          {(item.startDate || item.endDate) && (
            <span className="muted">
              {item.startDate ? `Gestartet ${formatDate(item.startDate)}` : ''}
              {item.startDate && item.endDate ? ' · ' : ''}
              {item.endDate ? `${item.status === 'abgebrochen' ? 'Abgebrochen' : 'Abgeschlossen'} ${formatDate(item.endDate)}` : ''}
            </span>
          )}
          {item.progress && <span className="muted">Fortschritt: {item.progress}</span>}
        </div>
      </div>

      {d.review && (
        <div>
          <h4 className="item-details-h">Bewertungstext</h4>
          <blockquote className="review-quote">{d.review}</blockquote>
        </div>
      )}

      {(item.waiting || item.plan) && (
        <div className="stack" style={{ gap: 4 }}>
          {item.waiting && (
            <span>
              <span className="badge amber">Wartet auf</span> {item.waiting}
            </span>
          )}
          {item.plan && (
            <span>
              <span className="badge accent">Vorhaben</span> {item.plan}
            </span>
          )}
        </div>
      )}

      {d.ratings && (
        <div>
          <h4 className="item-details-h">Einzelbewertungen</h4>
          <div className="stack" style={{ gap: 4 }}>
            {d.ratings.map((r) => (
              <div key={r.label} className="row between detail-line">
                <span>{r.label}</span>
                <span className="badge amber">★ {formatRating(r.rating)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {d.parts && (
        <div>
          <h4 className="item-details-h">Teile & Ableger</h4>
          <div className="stack" style={{ gap: 6 }}>
            {d.parts.map((p, i) => (
              <div key={`${p.title}-${i}`} className="detail-line">
                <div className="row between" style={{ gap: 8 }}>
                  <span style={{ minWidth: 0 }}>
                    {p.title}
                    {p.group && p.group !== 'Teile der Reihe' && <span className="faint"> · {p.group}</span>}
                  </span>
                  <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                    <span className={`badge ${STATUS_CLS[p.status]}`}>{STATUS_LABEL[p.status]}</span>
                    {p.rating != null && <span className="badge amber">★ {formatRating(p.rating)}</span>}
                  </span>
                </div>
                {p.review && <p className="faint" style={{ marginTop: 3 }}>„{p.review}“</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {(d.routes || d.milestones) && (
        <div>
          <h4 className="item-details-h">Fortschritt</h4>
          {d.routes && <p className="muted">Routen: {d.routes}</p>}
          {d.milestones && <p className="muted">Meilensteine {d.milestones}</p>}
        </div>
      )}

      {d.goal && (
        <div>
          <h4 className="item-details-h">Abschlussziel</h4>
          {d.goal.description && <p className="muted" style={{ marginBottom: 6 }}>{d.goal.description}</p>}
          {d.goal.items.length > 0 && (
            <div className="stack" style={{ gap: 3 }}>
              {d.goal.items.map((x, i) => (
                <div key={`${x.text}-${i}`} className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                  <span aria-hidden style={{ color: x.done ? 'var(--green)' : 'var(--text-faint)' }}>{x.done ? '✓' : '☐'}</span>
                  <span style={{ textDecoration: x.done ? 'line-through' : 'none', color: x.done ? 'var(--text-faint)' : undefined }}>
                    {x.text}
                    {x.optional && <span className="faint"> (optional)</span>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {d.tags && (
        <div>
          <h4 className="item-details-h">Tags</h4>
          <div className="row" style={{ gap: 6 }}>
            {d.tags.map((t) => (
              <span key={t} className="badge outline">{t}</span>
            ))}
          </div>
        </div>
      )}

      {more.length > 0 && (
        <div>
          <h4 className="item-details-h">Außerdem</h4>
          <div className="stack" style={{ gap: 6 }}>
            {more.map((h, i) => (
              <div key={`${h.text}-${i}`}>
                <span className={`badge ${h.cls}`}>{h.text}</span>
                {h.title && h.title !== h.text && <span className="faint"> {h.title}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {!d.review && !d.ratings && !d.parts && !d.tags && !item.waiting && !item.plan && (
        <p className="faint">Zu diesem Werk gibt es noch keinen Bewertungstext und keine Einzelbewertungen.</p>
      )}
    </div>
  )
}

export function ownKey(type: MediaType, title: string): string {
  return `${type}:${normTitle(title)}`
}

export default function ProfileView({
  snap,
  onCopyCollection,
  ownKeys,
}: {
  snap: ProfileSnapshot
  onCopyCollection?: (c: SharedSnapshot) => void
  // Werke der eigenen Bibliothek (Typ + Titel) – für „auch bei dir“
  ownKeys?: Set<string>
}) {
  const [open, setOpen] = useState<SharedSnapshot | null>(null)
  const [openItem, setOpenItem] = useState<ProfileLibraryItem | null>(null)
  const [openBadge, setOpenBadge] = useState<SharedBadge | null>(null)
  const [typeFilter, setTypeFilter] = useState<MediaType | null>(null)
  const [sort, setSort] = useState<Sort>('bewertung')
  const [minRating, setMinRating] = useState('')
  const [genre, setGenre] = useState('')
  const [query, setQuery] = useState('')
  const [grouped, setGrouped] = useState(true)
  const [onlyNew, setOnlyNew] = useState(false)

  const types = useMemo(
    () => PROFILE_TYPE_ORDER.filter((t) => snap.library.some((i) => i.type === t)),
    [snap.library],
  )
  const genres = useMemo(() => {
    const count = new Map<string, number>()
    for (const i of snap.library) for (const g of i.genres ?? []) count.set(g, (count.get(g) ?? 0) + 1)
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g)
  }, [snap.library])

  const isOwn = (i: ProfileLibraryItem) => !!ownKeys?.has(ownKey(i.type, i.title))

  const items = useMemo(() => {
    const nq = normTitle(query)
    const rows = snap.library.filter((i) => {
      if (typeFilter && i.type !== typeFilter) return false
      if (minRating === '0' && i.rating != null) return false
      if (minRating && minRating !== '0' && (i.rating ?? 0) < Number(minRating)) return false
      if (genre && !(i.genres ?? []).includes(genre)) return false
      if (nq && !normTitle(i.title).includes(nq)) return false
      if (onlyNew && isOwn(i)) return false
      return true
    })
    const byTitle = (a: ProfileLibraryItem, b: ProfileLibraryItem) => a.title.localeCompare(b.title, 'de')
    if (sort === 'az') return rows.sort(byTitle)
    if (sort === 'jahr') return rows.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || byTitle(a, b))
    return rows.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byTitle(a, b))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.library, typeFilter, minRating, genre, query, sort, onlyNew, ownKeys])

  const showGroups = grouped && !typeFilter
  // Abschnitte nach Status, wie der Besitzer sein Profil angeordnet hat
  const layout = snap.layout
  const enabled = layout && showGroups ? SECTION_DEFS.filter((d) => sectionPrefOf(layout.sections, d.status).mode !== 'aus') : []
  const waitOn = enabled.some((d) => d.status === 'warten')
  const inSection = (st: SectionStatus, i: ProfileLibraryItem) => {
    if (st === 'warten') return !!i.isWaiting
    if (waitOn && i.isWaiting) return false
    if (st === 'geplant') return i.status === 'geplant' || !!i.partlyPlanned
    return i.status === st
  }
  const ownedBySection = (i: ProfileLibraryItem) =>
    enabled.some((d) => (d.status === 'warten' ? !!i.isWaiting : i.status === d.status))
  const groupItems = layout?.onlyThere && enabled.length ? items.filter((i) => !ownedBySection(i)) : items
  const groups = showGroups
    ? types.map((t) => ({ type: t, rows: groupItems.filter((i) => i.type === t) })).filter((g) => g.rows.length)
    : []

  function renderSection(d: (typeof SECTION_DEFS)[number]) {
    const rows = items.filter((i) => inSection(d.status, i))
    if (!rows.length) return []
    const head = (label: string, n: number) => (
      <h3 style={{ marginBottom: 10, fontSize: 16 }}>
        <span className={`active-dot ${d.dot}`} aria-hidden /> {label}{' '}
        <span className="faint" style={{ fontWeight: 500 }}>· {n}</span>
      </h3>
    )
    if (sectionPrefOf(layout!.sections, d.status).mode === 'zusammen') {
      return [
        <div key={d.status} style={{ marginBottom: 24 }}>
          {head(d.title, rows.length)}
          {renderGrid(rows)}
        </div>,
      ]
    }
    return types
      .map((t) => ({ t, rows: rows.filter((i) => i.type === t) }))
      .filter((g) => g.rows.length)
      .map((g) => (
        <div key={`${d.status}-${g.t}`} style={{ marginBottom: 24 }}>
          {head(`${d.short} · ${typePlural(g.t)}`, g.rows.length)}
          {renderGrid(g.rows)}
        </div>
      ))
  }
  const shared = ownKeys ? snap.library.filter(isOwn).length : 0

  function renderGrid(rows: ProfileLibraryItem[]) {
    return (
      <div className="poster-grid">
        {rows.map((item, i) => (
          <div
            key={`${item.type}-${item.title}-${i}`}
            className={`poster${item.details ? ' has-details' : ''}`}
            style={{ cursor: item.details ? 'pointer' : 'default' }}
            // Nur mit freigegebenen Details anklickbar
            {...(item.details
              ? {
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': `${item.title} – Details ansehen`,
                  onClick: () => setOpenItem(item),
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setOpenItem(item)
                    }
                  },
                }
              : {})}
          >
            <Cover title={item.title} image={item.image} size="lg" />
            <span className="poster-title clamp-2">
              {item.favorite && <span style={{ color: 'var(--amber)' }}>★ </span>}
              {item.title}
              {item.stickers && (
                <span className="stickers" title={item.stickers.map((x) => x.title).join(' · ')}>
                  {item.stickers.slice(0, 3).map((x) => (
                    <span key={x.title} aria-hidden>{x.emoji}</span>
                  ))}
                </span>
              )}
            </span>
            <span className="row" style={{ gap: 4 }}>
              <span className={`badge ${STATUS_CLS[item.status]}`}>{STATUS_LABEL[item.status]}</span>
              {item.rating != null && (
                <span className="badge amber" title={item.ratingAvg ? 'Durchschnitt der Einzelbewertungen' : undefined}>
                  ★ {formatRating(item.rating)}{item.ratingAvg ? ' Ø' : ''}
                </span>
              )}
            </span>
            {isOwn(item) && <span className="badge outline" style={{ alignSelf: 'flex-start' }}>auch bei dir</span>}
            {(() => {
              const hints = profileHints(item)
              if (!hints.length) return null
              // Erklärungen (sonst nur beim Drüberfahren) per Antippen
              const explain = hints.some((h) => h.title && h.title !== h.text)
              return (
                <span className="row" style={{ gap: 4 }}>
                  {hints.map((h, i) => (
                    <span key={`${h.text}-${i}`} className={`badge ${h.cls}`} title={h.title}>{h.text}</span>
                  ))}
                  {explain && !item.details && (
                    <HintsPopover
                      // im Fenster das Vorhaben ungekürzt
                      hints={hints.map((h) =>
                        item.plan && h.title === item.plan ? { ...h, text: `Vorhaben: ${item.plan}`, title: undefined } : h,
                      )}
                      label="Details"
                      title={item.title}
                    />
                  )}
                </span>
              )
            })()}
            {item.progress && (
              <span className="faint" style={{ lineHeight: 1.3 }}>{item.progress}</span>
            )}
            {(item.startDate || item.endDate) && (
              <span className="faint" style={{ lineHeight: 1.3 }}>
                {item.startDate && formatDate(item.startDate)}
                {item.endDate && ` – ${formatDate(item.endDate)}`}
              </span>
            )}
            {item.details && <span className="details-link">Details ansehen →</span>}
          </div>
        ))}
      </div>
    )
  }

  return (
    <>
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="row" style={{ gap: 16, flexWrap: 'nowrap' }}>
          <div
            className="cover"
            style={{
              width: 64,
              height: 64,
              borderRadius: '50%',
              background: `linear-gradient(135deg, ${snap.accent}, #28667f)`,
              fontSize: 26,
            }}
          >
            {snap.displayName[0]?.toUpperCase() ?? '?'}
          </div>
          <div style={{ minWidth: 0 }}>
            <h1>{snap.displayName}</h1>
            {snap.bio && <p className="muted" style={{ marginTop: 3 }}>{snap.bio}</p>}
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              <span className="badge neutral">{snap.library.length} Werke</span>
              <span className="badge neutral">{snap.collections.length} Sammlungen</span>
              {snap.library.some((i) => i.favorite) && (
                <span className="badge amber">
                  ★ {snap.library.filter((i) => i.favorite).length} Favoriten
                </span>
              )}
              {ownKeys && shared > 0 && (
                <span className="badge accent">{shared} habt ihr beide</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Lieblinge */}
      {snap.badges && snap.badges.length > 0 && (
        <section style={{ marginBottom: 26 }}>
          <h2 style={{ marginBottom: 12 }}>Lieblinge</h2>
          <div className="badge-grid">
            {snap.badges.map((b) => (
              // Antippen zeigt lange Texte und Begründungen ganz
              <BadgeTile key={b.id} badge={b} onClick={b.items.some((i) => i.reason || i.label.length > 60) ? () => setOpenBadge(b) : undefined} />
            ))}
          </div>
        </section>
      )}

      {/* Sammlungen */}
      {snap.collections.length > 0 && (
        <section style={{ marginBottom: 26 }}>
          <h2 style={{ marginBottom: 12 }}>Sammlungen</h2>
          <div className="grid tiles-auto">
            {snap.collections.map((c, i) => {
              const thumbs = c.items.filter((x) => x.image).slice(0, 5)
              return (
                <button
                  key={i}
                  className="card flat"
                  style={{ textAlign: 'left', cursor: 'pointer', color: 'inherit', font: 'inherit' }}
                  onClick={() => setOpen(c)}
                >
                  <div className="row between">
                    <h3>{c.title}</h3>
                    <span className="badge violet">{COLLECTION_KIND_LABEL[c.kind]}</span>
                  </div>
                  {c.description && <p className="muted clamp-2" style={{ marginTop: 6 }}>{c.description}</p>}
                  {thumbs.length > 0 && (
                    <div className="row" style={{ gap: 6, marginTop: 10 }}>
                      {thumbs.map((t) => (
                        <img
                          key={t.id}
                          src={t.image}
                          alt=""
                          loading="lazy"
                          className={`item-thumb${t.refType === 'figur' || t.refType === 'person' ? ' round' : ''}`}
                          style={{ width: 34, height: t.refType === 'figur' || t.refType === 'person' ? 34 : 46 }}
                        />
                      ))}
                    </div>
                  )}
                  <p className="faint" style={{ marginTop: 8 }}>{c.items.length} Einträge · ansehen →</p>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* Bibliothek */}
      {snap.library.length > 0 ? (
        <section>
          <h2 style={{ marginBottom: 12 }}>Bibliothek</h2>

          <div className="row" style={{ marginBottom: 10 }}>
            <button className={`chip${!typeFilter ? ' on' : ''}`} onClick={() => setTypeFilter(null)}>
              Alle · {snap.library.length}
            </button>
            {types.map((t) => (
              <button
                key={t}
                className={`chip${typeFilter === t ? ' on' : ''}`}
                onClick={() => setTypeFilter(typeFilter === t ? null : t)}
              >
                {typePlural(t)} · {snap.library.filter((i) => i.type === t).length}
              </button>
            ))}
          </div>

          <div className="card flat toolbar">
            <input
              className="input"
              style={{ width: 190, padding: '6px 10px', fontSize: 13 }}
              placeholder="Titel suchen …"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Titel suchen"
            />
            <label className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <span className="faint">Sortieren</span>
              <select className="select" style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="bewertung">Beste Bewertung</option>
                <option value="az">A–Z</option>
                <option value="jahr">Erscheinungsjahr</option>
              </select>
            </label>
            <label className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <span className="faint">Bewertung</span>
              <select className="select" style={{ width: 'auto' }} value={minRating} onChange={(e) => setMinRating(e.target.value)}>
                <option value="">Alle</option>
                <option value="9">ab 9</option>
                <option value="8">ab 8</option>
                <option value="7">ab 7</option>
                <option value="6">ab 6</option>
                <option value="0">Unbewertet</option>
              </select>
            </label>
            {genres.length > 0 && (
              <label className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                <span className="faint">Genre</span>
                <select className="select" style={{ width: 'auto' }} value={genre} onChange={(e) => setGenre(e.target.value)}>
                  <option value="">Alle</option>
                  {genres.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="row" style={{ gap: 8, flexWrap: 'nowrap', cursor: 'pointer' }}>
              <span className="switch">
                <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
                <span className="track" />
              </span>
              <span style={{ fontSize: 13.5 }}>Nach Kategorie</span>
            </label>
            {ownKeys && (
              <label className="row" style={{ gap: 8, flexWrap: 'nowrap', cursor: 'pointer' }}>
                <span className="switch">
                  <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />
                  <span className="track" />
                </span>
                <span style={{ fontSize: 13.5 }}>Nur, was ich nicht habe</span>
              </label>
            )}
          </div>

          {items.length === 0 && <p className="muted">Keine Treffer mit diesen Filtern.</p>}
          {showGroups
            ? [
                ...enabled.filter((d) => sectionPrefOf(layout!.sections, d.status).pos === 'oben').flatMap(renderSection),
                ...groups.map((g) => (
                  <div key={g.type} style={{ marginBottom: 24 }}>
                    <h3 style={{ marginBottom: 10, fontSize: 16 }}>
                      {typePlural(g.type)} <span className="faint" style={{ fontWeight: 500 }}>· {g.rows.length}</span>
                    </h3>
                    {renderGrid(g.rows)}
                  </div>
                )),
                ...enabled.filter((d) => sectionPrefOf(layout!.sections, d.status).pos === 'unten').flatMap(renderSection),
              ]
            : renderGrid(items)}
        </section>
      ) : (
        <div className="empty">
          <h3>Noch keine Werke freigegeben</h3>
          <div className="muted">Dieses Profil zeigt aktuell keine Bibliothek.</div>
        </div>
      )}

      {/* Tagebuch */}
      {snap.diary.length > 0 && (
        <section style={{ marginTop: 10 }}>
          <h2 style={{ marginBottom: 12 }}>Geteilte Gedanken</h2>
          <div className="grid cols-2">
            {snap.diary.map((d, i) => (
              <div key={i} className="card flat">
                <div className="row between">
                  <strong>{d.workTitle}</strong>
                  <span className="faint">{formatDate(d.date)}</span>
                </div>
                <p className="muted" style={{ marginTop: 6 }}>{d.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {openItem && (
        <Modal title={openItem.title} onClose={() => setOpenItem(null)}>
          <ItemDetails item={openItem} />
        </Modal>
      )}

      {openBadge && (
        <Modal title={`${openBadge.emoji} ${openBadge.title}`} onClose={() => setOpenBadge(null)}>
          <div className="stack" style={{ gap: 16, ...badgeStyle(openBadge.color) }}>
            {openBadge.items.map((i) => (
              <div key={i.id} className="row" style={{ gap: 14, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                {i.image && <img src={i.image} alt="" className="badge-open-img" />}
                <div style={{ minWidth: 0 }}>
                  <strong style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}>{i.label}</strong>
                  {i.sublabel && <div className="faint">{i.sublabel}</div>}
                  {i.reason && <p className="muted item-reason">{i.reason}</p>}
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {open && (
        <Modal title={open.title} onClose={() => setOpen(null)} wide>
          {open.description && <p className="muted" style={{ marginBottom: 14, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{open.description}</p>}
          <SnapshotBody snap={open} />
          {onCopyCollection && (
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
              <button
                className="btn primary"
                onClick={() => {
                  onCopyCollection(open)
                  setOpen(null)
                }}
              >
                <Icon name="plus" size={14} /> In meine Sammlungen kopieren
              </button>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
