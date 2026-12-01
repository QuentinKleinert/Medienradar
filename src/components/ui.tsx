import { useId, useLayoutEffect, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from 'react'
import type { MediaType, Reliability, ReleaseStatus, EntryStatus } from '../lib/types'
import {
  MEDIA_TYPE_LABEL,
  RELEASE_STATUS_LABEL,
  RELIABILITY_LABEL,
  STATUS_LABEL,
} from '../lib/types'
import { formatMonth, formatRating, hueFromString, initials, shortText, waitOverdue, waitText } from '../lib/utils'

// ─── Icons (Inline-SVG, 1.7px Strich) ────────────────────────────────────

const PATHS: Record<string, ReactNode> = {
  home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /></>,
  library: <><path d="M4 4h4v16H4z" /><path d="M10 4h4v16h-4z" /><path d="m16.5 4.5 4 .8-3 15.2-4-.8z" /></>,
  radar: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><path d="M12 12l6-6" /><circle cx="12" cy="12" r="0.5" fill="currentColor" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M8 3v4M16 3v4M3 10h18" /></>,
  universe: <><circle cx="12" cy="12" r="3.5" /><ellipse cx="12" cy="12" rx="10" ry="4" /><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)" /></>,
  filter: <path d="M3.5 5h17l-6.5 8v5.5l-4 2V13z" />,
  layers: <><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /><path d="m3 17.5 9 5 9-5" opacity=".5" /></>,
  news: <><rect x="3" y="4" width="15" height="17" rx="2" /><path d="M18 8h2a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5" /><path d="M7 8h7M7 12h7M7 16h4" /></>,
  sparkle: <><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></>,
  chart: <><path d="M4 20V10M10 20V4M16 20v-7M21 20H3" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  pencil: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></>,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  sidebar: <><rect x="3" y="4.5" width="18" height="15" rx="3" /><path d="M9.5 4.5v15" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  copy: <><rect x="8.5" y="8.5" width="12" height="12" rx="2" /><path d="M15.5 8.5v-3a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3" /></>,
  undo: <><path d="M4 10h11a5 5 0 0 1 0 10h-3" /><path d="m8 6-4 4 4 4" /></>,
  badge: <><circle cx="12" cy="9" r="6" /><path d="m8.5 14-1.5 7 5-2.6 5 2.6-1.5-7" /><path d="m12 6.4.9 1.7 1.9.3-1.4 1.3.4 1.9-1.8-.9-1.8.9.4-1.9-1.4-1.3 1.9-.3z" /></>,
  star: <path d="m12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17l-5.6 3.2 1.2-6.3L3 9.6l6.3-.8z" />,
  share: <><circle cx="6" cy="12" r="2.5" /><circle cx="17" cy="5.5" r="2.5" /><circle cx="17" cy="18.5" r="2.5" /><path d="m8.3 10.8 6.4-4M8.3 13.2l6.4 4" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  arrowRight: <path d="M4 12h15m0 0-6-6m6 6-6 6" />,
  refresh: <><path d="M20 11A8 8 0 0 0 5.6 6.6L4 8.5" /><path d="M4 13a8 8 0 0 0 14.4 4.4l1.6-1.9" /><path d="M4 4v4.5h4.5M20 20v-4.5h-4.5" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="M4 4l16 16" /><path d="M9.9 5.9A9.4 9.4 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17.4 17.4 0 0 1-3 3.8M6.2 7.4A17 17 0 0 0 2.5 12S6 18.5 12 18.5a9.3 9.3 0 0 0 4-1" /></>,
  note: <><path d="M5 3h11l3 3v15H5z" /><path d="M16 3v4h4M9 12h6M9 16h6" /></>,
  download: <><path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5" /><path d="M4 18v3h16v-3" /></>,
  upload: <><path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5" /><path d="M4 18v3h16v-3" /></>,
  bell: <><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 6H4s2-1 2-6" /><path d="M10 19a2 2 0 0 0 4 0" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 21a7.5 7.5 0 0 1 15 0" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8" /></>,
  grip: <><circle cx="9" cy="6" r="1" fill="currentColor" /><circle cx="15" cy="6" r="1" fill="currentColor" /><circle cx="9" cy="12" r="1" fill="currentColor" /><circle cx="15" cy="12" r="1" fill="currentColor" /><circle cx="9" cy="18" r="1" fill="currentColor" /><circle cx="15" cy="18" r="1" fill="currentColor" /></>,
  up: <path d="m6 14 6-6 6 6" />,
  down: <path d="m6 10 6 6 6-6" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8v.5" /></>,
  warn: <><path d="M12 3 2.5 20h19z" /><path d="M12 9.5v5M12 17v.5" /></>,
  link: <><path d="M9.5 14.5 14.5 9.5" /><path d="M7 17a4 4 0 0 1 0-5.7l2-2M17 7a4 4 0 0 1 0 5.7l-2 2" transform="rotate(45 12 12)" /></>,
}

export function Icon({ name, size = 17 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ flexShrink: 0 }}
    >
      {PATHS[name] ?? <circle cx="12" cy="12" r="8" />}
    </svg>
  )
}

// ─── Badges ───────────────────────────────────────────────────────────────

export function StatusBadge({
  status,
  waitReason,
  waitUntil,
  priority,
}: {
  status: EntryStatus
  waitReason?: string
  waitUntil?: string
  priority?: string
}) {
  const cls: Record<EntryStatus, string> = {
    aktiv: 'accent',
    pausiert: 'amber',
    geplant: 'neutral',
    abgeschlossen: 'green',
    gelegentlich: 'violet',
    abgebrochen: 'red',
  }
  return (
    <span className="row" style={{ gap: 6 }}>
      <span className={`badge ${cls[status]}`}>{STATUS_LABEL[status]}</span>
      {/* Eigener Wartegrund steht direkt da: „Staffel 2 angekündigt · Jul. 2026“ */}
      {waitReason && (
        <span className="badge amber" title={waitText({ waitReason, waitUntil })}>
          <Icon name="clock" size={11} /> {shortText(waitReason, 26)}
          {waitUntil ? ` · ${waitOverdue({ waitUntil }) ? 'fällig' : formatMonth(waitUntil, true)}` : ''}
        </span>
      )}
      {priority === 'optional' && <span className="badge outline">Optional</span>}
    </span>
  )
}

export function TypeBadge({ type }: { type: MediaType }) {
  return <span className="badge neutral">{MEDIA_TYPE_LABEL[type]}</span>
}

export function ReleaseBadge({ status }: { status?: ReleaseStatus }) {
  if (!status || status === 'unbekannt') return null
  const cls =
    status === 'eingestellt' || status === 'verschoben'
      ? 'red'
      : status === 'laufend' || status === 'terminiert'
        ? 'accent'
        : status === 'erschienen'
          ? 'green'
          : 'amber'
  return <span className={`badge ${cls}`}>{RELEASE_STATUS_LABEL[status]}</span>
}

export function ReliabilityBadge({ r }: { r: Reliability }) {
  const cls = r === 'offiziell' ? 'green' : r === 'bericht' ? 'amber' : 'red'
  return <span className={`badge ${cls}`}>{RELIABILITY_LABEL[r]}</span>
}

export function DemoBadge({ show }: { show?: boolean }) {
  if (!show) return null
  return <span className="badge demo">Demo</span>
}

// ─── Cover (Bild oder Platzhalter) ────────────────────────────────────────

export function Cover({ title, image, size }: { title: string; image?: string; size?: 'sm' | 'lg' }) {
  const cls = `cover${size ? ` ${size}` : ''}`
  if (image) return <img className={cls} src={image} alt="" loading="lazy" />
  const hue = hueFromString(title)
  return (
    <div
      className={cls}
      style={{
        background: `linear-gradient(145deg, hsl(${hue} 45% 32%), hsl(${(hue + 40) % 360} 50% 20%))`,
      }}
    >
      {initials(title)}
    </div>
  )
}

// ─── Spoilertext (F13.3) ──────────────────────────────────────────────────

export function SpoilerText({
  children,
  isSpoiler,
  note,
}: {
  children: ReactNode
  isSpoiler: boolean
  note?: string
}) {
  const [revealed, setRevealed] = useState(false)
  if (!isSpoiler) return <>{children}</>
  return (
    <div>
      {!revealed && (
        <div className="spoiler-hint">
          <Icon name="warn" size={13} />
          {note ?? 'Kann Spoiler enthalten – klicken zum Aufdecken'}
        </div>
      )}
      <div
        className={`spoiler${revealed ? ' revealed' : ''}`}
        onClick={() => setRevealed(true)}
        role={revealed ? undefined : 'button'}
        tabIndex={revealed ? undefined : 0}
        onKeyDown={(e) => {
          if (!revealed && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            setRevealed(true)
          }
        }}
      >
        {children}
      </div>
    </div>
  )
}

// ─── Modal ────────────────────────────────────────────────────────────────

export function Modal({
  title,
  onClose,
  children,
  wide,
  locked,
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  wide?: boolean
  locked?: boolean // nur über die eigenen Knöpfe zu schließen (kein ×, kein Klick daneben)
}) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (!locked && e.target === e.currentTarget) onClose()
      }}
    >
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal>
        <div className="row between" style={{ marginBottom: 16 }}>
          <h2>{title}</h2>
          {!locked && (
            <button className="btn ghost sm" onClick={onClose} aria-label="Schließen">
              <Icon name="x" />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  )
}

// ─── Textfeld, das mit dem Text mitwächst ────────────────────────────────

export function AutoTextarea({ style, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`
    }
    fit()
    // Andere Breite (Drehen, Fenster) = anderer Umbruch
    let width = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fit()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [props.value])
  return <textarea ref={ref} rows={1} {...props} style={{ resize: 'none', overflow: 'hidden', ...style }} />
}

// ─── Switch ───────────────────────────────────────────────────────────────

export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label?: ReactNode
  hint?: string
  disabled?: boolean // z. B. weil eine übergeordnete Einstellung es schon einschaltet
}) {
  const sw = (
    <span className="switch">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" />
    </span>
  )
  if (!label) return <label>{sw}</label>
  return (
    <label
      className="row between"
      style={{ cursor: disabled ? 'default' : 'pointer', gap: 14, flexWrap: 'nowrap', opacity: disabled ? 0.7 : 1 }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: 14, fontWeight: 500 }}>{label}</span>
        {hint && <div className="faint">{hint}</div>}
      </span>
      {sw}
    </label>
  )
}

// ─── Leerzustand ──────────────────────────────────────────────────────────

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <div className="muted">{children}</div>}
    </div>
  )
}

// ─── Bewertung: 10 Sterne, halbe Schritte ─────────────────────────────────

const STAR = 'm12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17l-5.6 3.2 1.2-6.3L3 9.6l6.3-.8z'

export function RatingInput({
  value,
  onChange,
  compact,
}: {
  value?: number
  onChange: (v: number | undefined) => void
  // Kleine Variante für Listen (z. B. Staffeln, Filme einer Reihe): ohne „nicht
  // bewertet“; ein kleines × entfernt die Bewertung (auch erneuter Klick auf
  // denselben Wert). Zahl und × haben feste Breite, damit die Sterne beim
  // Überfahren nicht verrutschen
  compact?: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const shown = hover ?? value ?? 0
  const maskId = useId().replace(/:/g, '')
  const size = compact ? 15 : 22

  return (
    <div
      className={`rating${compact ? ' compact' : ''}${value == null ? ' unrated' : ''}`}
      onMouseLeave={() => setHover(null)}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="rating-stars"
        role="slider"
        tabIndex={0}
        aria-label="Bewertung"
        aria-valuemin={0}
        aria-valuemax={10}
        aria-valuenow={value ?? 0}
        aria-valuetext={value ? `${formatRating(value)} von 10` : 'nicht bewertet'}
        onKeyDown={(e) => {
          const cur = value ?? 0
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault()
            onChange(Math.min(10, cur + 0.5))
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault()
            onChange(cur - 0.5 >= 0.5 ? cur - 0.5 : undefined)
          } else if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault()
            onChange(undefined)
          }
        }}
      >
        {Array.from({ length: 10 }, (_, i) => {
          const fill = shown >= i + 1 ? 100 : shown >= i + 0.5 ? 50 : 0
          return (
            <span key={i} className="rating-star">
              <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
                <defs>
                  <clipPath id={`${maskId}-${i}`}>
                    <rect x="0" y="0" width={fill === 50 ? 12 : fill === 100 ? 24 : 0} height="24" />
                  </clipPath>
                </defs>
                <path d={STAR} fill="none" stroke="var(--line-strong)" strokeWidth="1.5" strokeLinejoin="round" />
                <path d={STAR} fill="var(--amber)" stroke="var(--amber)" strokeWidth="1.5" strokeLinejoin="round" clipPath={`url(#${maskId}-${i})`} />
              </svg>
              {/* linke Hälfte = halber, rechte Hälfte = ganzer Stern */}
              <button
                type="button"
                className="rating-hit left"
                tabIndex={-1}
                aria-label={`${formatRating(i + 0.5)} von 10`}
                onMouseEnter={() => setHover(i + 0.5)}
                onClick={() => onChange(value === i + 0.5 ? undefined : i + 0.5)}
              />
              <button
                type="button"
                className="rating-hit right"
                tabIndex={-1}
                aria-label={`${i + 1} von 10`}
                onMouseEnter={() => setHover(i + 1)}
                onClick={() => onChange(value === i + 1 ? undefined : i + 1)}
              />
            </span>
          )
        })}
      </div>
      <span className="rating-value">
        {shown ? (compact ? formatRating(shown) : `${formatRating(shown)} / 10`) : compact ? '' : 'nicht bewertet'}
      </span>
      {compact && (
        <button
          type="button"
          className="rating-clear"
          aria-label="Bewertung entfernen"
          title="Bewertung entfernen"
          disabled={value == null}
          style={{ visibility: value == null ? 'hidden' : 'visible' }}
          onClick={() => {
            setHover(null)
            onChange(undefined)
          }}
        >
          <Icon name="x" size={11} />
        </button>
      )}
      {value != null && !compact && (
        <button type="button" className="btn ghost xs" onClick={() => onChange(undefined)}>
          Löschen
        </button>
      )}
    </div>
  )
}
