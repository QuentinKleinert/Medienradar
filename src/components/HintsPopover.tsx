// „+4“ auf Kacheln: zeigt alle Hinweise (Umfang, Extras, Ableger, Wartegrund …)
// mit kurzer Erklärung in einem kleinen Fenster. Das Fenster hängt direkt am
// Seitenende (Portal), damit es nicht von der Kachel abgeschnitten wird.

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { TileBadge } from '../lib/libraryView'

export function HintRows({ hints }: { hints: TileBadge[] }) {
  return (
    <div className="hint-rows">
      {hints.map((h, i) => (
        <div key={`${h.text}-${i}`} className="hint-row">
          <span className={`badge ${h.cls}`}>{h.text}</span>
          {/* Gleiche Erklärung wie beim vorigen Hinweis nicht wiederholen */}
          {h.title && h.title !== h.text && h.title !== hints[i - 1]?.title && <span className="hint-why">{h.title}</span>}
        </div>
      ))}
    </div>
  )
}

export default function HintsPopover({ hints, label, title }: { hints: TileBadge[]; label: string; title: string }) {
  const btn = useRef<HTMLButtonElement>(null)
  const [rect, setRect] = useState<DOMRect | null>(null)

  useEffect(() => {
    if (!rect) return
    const close = () => setRect(null)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [rect])

  // Unter dem Knopf – oder darüber, wenn unten kein Platz ist
  const style: CSSProperties = {}
  if (rect) {
    const width = Math.min(360, window.innerWidth - 24)
    style.width = width
    style.left = Math.max(12, Math.min(rect.left - 40, window.innerWidth - width - 12))
    if (rect.bottom + 320 > window.innerHeight && rect.top > 320) style.bottom = window.innerHeight - rect.top + 6
    else style.top = rect.bottom + 6
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="badge neutral hint-more"
        aria-expanded={!!rect}
        title="Alle Hinweise anzeigen"
        onClick={(e) => {
          // Die Kachel ist ein Link – hier nur das Fenster öffnen
          e.preventDefault()
          e.stopPropagation()
          setRect((r) => (r ? null : btn.current!.getBoundingClientRect()))
        }}
      >
        {label}
      </button>
      {rect &&
        createPortal(
          <div
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            <div className="hint-backdrop" onMouseDown={() => setRect(null)} />
            <div className="hint-pop" role="dialog" aria-label={`Alle Hinweise zu ${title}`} style={style}>
              <div className="hint-pop-title">{title}</div>
              <HintRows hints={hints} />
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
