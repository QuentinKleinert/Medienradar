// Filter nach Erscheinungsjahr (Suche & Stöbern): Schnellauswahl (dieses
// Jahr, Jahrzehnte …) oder ein eigener Zeitraum „von – bis“. Bei einem
// einzelnen Jahr blättern ‹ › ein Jahr vor oder zurück.

import { useEffect, useState } from 'react'
import { hasRange, isYear, rangeLabel, sameRange, YEAR_MAX, YEAR_MIN, yearPresets, type YearRange } from '../lib/years'
import { Icon } from './ui'

export default function YearFilter({ value, onChange }: { value: YearRange; onChange: (r: YearRange) => void }) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(value.from ? String(value.from) : '')
  const [to, setTo] = useState(value.to ? String(value.to) : '')
  const active = hasRange(value)
  const single = active && value.from && value.from === value.to ? value.from : undefined

  // Von außen geändert (Schnellauswahl, ‹ ›, Zurücksetzen) → Felder nachziehen
  useEffect(() => {
    setFrom(value.from ? String(value.from) : '')
    setTo(value.to ? String(value.to) : '')
  }, [value.from, value.to])

  // Eigener Zeitraum: erst übernehmen, wenn jedes ausgefüllte Feld ein ganzes Jahr ist
  function typed(nextFrom: string, nextTo: string) {
    setFrom(nextFrom)
    setTo(nextTo)
    const a = nextFrom.trim() ? Number(nextFrom) : undefined
    const b = nextTo.trim() ? Number(nextTo) : undefined
    if ((a !== undefined && !isYear(a)) || (b !== undefined && !isYear(b))) return
    const r: YearRange = a && b && a > b ? { from: b, to: a } : { from: a, to: b }
    if (!sameRange(r, value)) onChange(r)
  }

  const step = (d: number) => single && isYear(single + d) && onChange({ from: single + d, to: single + d })

  return (
    <div className={`year-filter${open ? ' open' : ''}`}>
      <div className="row" style={{ gap: 6 }}>
        {single && (
          <button className="chip sm year-step" onClick={() => step(-1)} aria-label={`${single - 1} zeigen`} title={String(single - 1)}>
            ‹
          </button>
        )}
        <button
          className={`chip${active ? ' on' : ''}`}
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          title="Nach Erscheinungsjahr filtern"
        >
          <Icon name="calendar" size={13} />
          {active ? `Jahr: ${rangeLabel(value)}` : 'Erscheinungsjahr'}
          <span aria-hidden style={{ fontSize: 10, opacity: 0.7 }}>{open ? '▲' : '▼'}</span>
        </button>
        {single && (
          <button className="chip sm year-step" onClick={() => step(1)} aria-label={`${single + 1} zeigen`} title={String(single + 1)}>
            ›
          </button>
        )}
        {active && (
          <button className="btn ghost xs" onClick={() => onChange({})} title="Jahresfilter aufheben">
            <Icon name="x" size={12} /> Alle Jahre
          </button>
        )}
      </div>

      {open && (
        <div className="year-panel">
          <div className="row" style={{ gap: 6 }}>
            {yearPresets().map((p) => (
              <button
                key={p.label}
                className={`chip sm${sameRange(p.range, value) ? ' on' : ''}`}
                onClick={() => {
                  onChange(sameRange(p.range, value) ? {} : p.range)
                  setOpen(false)
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="row year-custom" style={{ gap: 8, marginTop: 10 }}>
            <span className="faint">Eigener Zeitraum:</span>
            <label className="row" style={{ gap: 6 }}>
              von
              <input
                className="input year-input"
                inputMode="numeric"
                placeholder="z. B. 2010"
                min={YEAR_MIN}
                max={YEAR_MAX}
                maxLength={4}
                value={from}
                onChange={(e) => typed(e.target.value.replace(/\D/g, '').slice(0, 4), to)}
                aria-label="Erscheinungsjahr von"
              />
            </label>
            <label className="row" style={{ gap: 6 }}>
              bis
              <input
                className="input year-input"
                inputMode="numeric"
                placeholder="z. B. 2015"
                min={YEAR_MIN}
                max={YEAR_MAX}
                maxLength={4}
                value={to}
                onChange={(e) => typed(from, e.target.value.replace(/\D/g, '').slice(0, 4))}
                onKeyDown={(e) => e.key === 'Enter' && setOpen(false)}
                aria-label="Erscheinungsjahr bis"
              />
            </label>
            <button className="btn sm" onClick={() => setOpen(false)}>
              Fertig
            </button>
          </div>
          <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>
            Ein einzelnes Jahr: in beide Felder dasselbe Jahr. Nur „von“ heißt „ab diesem Jahr“, nur „bis“
            heißt „bis zu diesem Jahr“. Werke ohne Jahresangabe werden dann ausgeblendet.
          </p>
        </div>
      )}
    </div>
  )
}
