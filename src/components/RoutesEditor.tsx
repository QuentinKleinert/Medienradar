// Routen einzeln abhaken (Visual Novels, Spiele mit Handlungszweigen):
// „Fate ✓ · Unlimited Blade Works als Nächstes · Heaven's Feel offen“.
// Das Werk bleibt ein Bibliothekseintrag; die erste offene Route gilt als
// „als Nächstes“ – die Reihenfolge lässt sich mit ↑ ändern.

import { useState } from 'react'
import { useStore, useToasts } from '../lib/store'
import type { RouteItem } from '../lib/types'
import { formatDate, routesSummary, todayISO, uid } from '../lib/utils'
import { Icon } from './ui'

const EXAMPLES: Record<string, string> = {
  visualnovel: 'z. B. Fate, Unlimited Blade Works, Heaven’s Feel',
  spiel: 'z. B. Crimson Flower, Azure Moon, Verdant Wind, Silver Snow',
}

export default function RoutesEditor({ workId }: { workId: string }) {
  const entry = useStore((s) => s.entries[workId])!
  const work = useStore((s) => s.works[workId])!
  const updateEntry = useStore((s) => s.updateEntry)
  const push = useToasts((s) => s.push)
  const [text, setText] = useState('')
  const routes = entry.routes ?? []
  const done = routes.filter((r) => r.done).length

  const save = (next: RouteItem[], label: string) =>
    updateEntry(workId, { routes: next.length ? next : undefined }, label)

  function add() {
    // Mehrere auf einmal: „Fate, Unlimited Blade Works, Heaven's Feel“
    const names = text
      .split(/[,;\n]/)
      .map((t) => t.trim())
      .filter((t) => t && !routes.some((r) => r.name.toLowerCase() === t.toLowerCase()))
    if (!names.length) return
    save([...routes, ...names.map((name) => ({ id: uid('r_'), name: name.slice(0, 80), done: false }))], 'Route hinzugefügt')
    setText('')
  }

  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 4 }}>
        <h3>Routen</h3>
        {routes.length > 0 && (
          <span className="badge neutral">
            {done}/{routes.length} geschafft
          </span>
        )}
      </div>
      <p className="faint" style={{ marginBottom: 12 }}>
        {routes.length
          ? routesSummary(routes)
          : 'Mehrere Routen oder Handlungszweige? Trag sie hier ein und hak sie einzeln ab – das Werk bleibt ein Eintrag, und du siehst auf einen Blick, was noch fehlt.'}
      </p>
      {routes.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          {routes.map((r, i) => (
            <div key={r.id} className="row" style={{ flexWrap: 'nowrap' }}>
              <button
                className={`checkbox${r.done ? ' on' : ''}`}
                onClick={() =>
                  save(
                    routes.map((x) => (x.id === r.id ? { ...x, done: !x.done, date: !x.done ? todayISO() : undefined } : x)),
                    r.done ? 'Route zurückgesetzt' : 'Route abgehakt',
                  )
                }
                aria-label={`${r.name} ${r.done ? 'als offen markieren' : 'abhaken'}`}
              >
                {r.done && <Icon name="check" size={12} />}
              </button>
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  textDecoration: r.done ? 'line-through' : 'none',
                  color: r.done ? 'var(--text-faint)' : 'inherit',
                }}
              >
                {r.name}
                {!r.done && r === routes.find((x) => !x.done) && (
                  <span className="badge accent" style={{ marginLeft: 8 }}>
                    Als Nächstes
                  </span>
                )}
              </span>
              {r.date && <span className="faint">{formatDate(r.date)}</span>}
              {i > 0 && (
                <button
                  className="btn ghost xs"
                  title="Nach oben"
                  aria-label={`${r.name} nach oben`}
                  onClick={() => {
                    const next = [...routes]
                    ;[next[i - 1], next[i]] = [next[i]!, next[i - 1]!]
                    save(next, 'Reihenfolge geändert')
                  }}
                >
                  ↑
                </button>
              )}
              <button
                className="btn ghost xs"
                aria-label={`${r.name} entfernen`}
                onClick={() => save(routes.filter((x) => x.id !== r.id), 'Route entfernt')}
              >
                <Icon name="x" size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      <form
        className="row"
        style={{ marginTop: 10, flexWrap: 'nowrap' }}
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input
          className="input"
          style={{ flex: 1, minWidth: 0 }}
          placeholder={`Route(n) hinzufügen, ${EXAMPLES[work.type] ?? 'mehrere mit Komma trennen'}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Routen hinzufügen"
        />
        <button className="btn" type="submit" aria-label="Hinzufügen">
          <Icon name="plus" size={14} />
        </button>
      </form>
      {routes.length > 0 && done === routes.length && entry.status !== 'abgeschlossen' && (
        <div className="row" style={{ marginTop: 12, gap: 8 }}>
          <span className="muted">Alle Routen geschafft.</span>
          <button
            className="btn sm primary"
            onClick={() => {
              updateEntry(workId, { status: 'abgeschlossen', endDate: entry.endDate ?? todayISO() }, 'Abgeschlossen')
              push(`„${work.title}“ abgeschlossen`, true)
            }}
          >
            <Icon name="check" size={13} /> Als abgeschlossen markieren
          </button>
        </div>
      )}
    </div>
  )
}
