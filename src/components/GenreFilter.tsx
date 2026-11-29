// Filter nach Genre (Suche & Stöbern): eines oder mehrere antippen – mehrere
// heißt, dass ein Werk alle davon haben muss („Action + Komödie“).

import { useState } from 'react'
import { genrePhrase, type Genre } from '../lib/genres'
import { Icon } from './ui'

export default function GenreFilter({
  options,
  value,
  onChange,
}: {
  options: Genre[]
  value: Genre[]
  onChange: (keys: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  if (!options.length) return null
  const on = new Set(value.map((g) => g.key))
  const toggle = (k: string) => onChange(on.has(k) ? value.filter((g) => g.key !== k).map((g) => g.key) : [...value.map((g) => g.key), k])
  return (
    <div className={`year-filter${open ? ' open' : ''}`}>
      <div className="row" style={{ gap: 6 }}>
        <button
          className={`chip${value.length ? ' on' : ''}`}
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          title="Nach Genre filtern"
        >
          <Icon name="filter" size={13} />
          {value.length ? `Genre: ${genrePhrase(value)}` : 'Genre'}
          <span aria-hidden style={{ fontSize: 10, opacity: 0.7 }}>{open ? '▲' : '▼'}</span>
        </button>
        {value.length > 0 && (
          <button className="btn ghost xs" onClick={() => onChange([])} title="Genrefilter aufheben">
            <Icon name="x" size={12} /> Alle Genres
          </button>
        )}
      </div>
      {open && (
        <div className="year-panel genre-panel">
          <div className="row" style={{ gap: 6 }}>
            {options.map((g) => (
              <button key={g.key} className={`chip sm${on.has(g.key) ? ' on' : ''}`} aria-pressed={on.has(g.key)} onClick={() => toggle(g.key)}>
                {g.label}
              </button>
            ))}
          </div>
          <div className="row between" style={{ marginTop: 10, gap: 8 }}>
            <span className="faint" style={{ fontSize: 12 }}>
              Mehrere gewählt = das Werk muss alle davon haben.
            </span>
            <button className="btn sm" onClick={() => setOpen(false)}>
              Fertig
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
