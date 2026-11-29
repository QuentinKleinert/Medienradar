// Importieren: eigene Listen (Text, Markdown, PDF, Word, Excel, CSV …) und die
// Exporte anderer Anbieter. Erst lesen, dann die Werke suchen, dann prüfen –
// eingetragen wird erst nach deinem Klick, und alles lässt sich zurücknehmen.

import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Cover, Icon, Switch } from '../components/ui'
import { PROVIDERS } from '../lib/importGuides'
import { readFile, type Doc } from '../lib/importFiles'
import type { ImportItem } from '../lib/importParse'
import type { Found } from '../lib/importResolve'
import {
  acceptAll,
  aiCost,
  apply,
  loadAniListUser,
  loadDocs,
  pick,
  readWithAi,
  resetImport,
  retryMissing,
  setScale,
  sortWithAi,
  startSearch,
  stopSearch,
  textOf,
  toggleOff,
  undoImport,
  useImport,
} from '../lib/importRun'
import { useAuth } from '../lib/auth'
import { useToasts } from '../lib/store'
import type { EntryStatus, MediaType } from '../lib/types'
import { MEDIA_TYPE_LABEL, STATUS_LABEL } from '../lib/types'
import { formatRating } from '../lib/utils'

const works = (n: number) => `${n} ${n === 1 ? 'Werk' : 'Werke'}`
const TYPES: MediaType[] = ['film', 'serie', 'anime', 'manga', 'lightnovel', 'spiel', 'visualnovel', 'buch', 'comic']
const STATUSES: EntryStatus[] = ['abgeschlossen', 'geplant', 'aktiv', 'pausiert', 'gelegentlich', 'abgebrochen']

export default function ImportPage() {
  const step = useImport((s) => s.step)
  const queue = useImport((s) => s.queue)
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Importieren</h1>
          <p className="sub">
            Deine Listen aus Notizen, Dateien oder anderen Diensten übernehmen – erst prüfen, dann eintragen.
          </p>
        </div>
        {step !== 'start' && step !== 'sucht' && (
          <button className="btn" onClick={resetImport}>
            <Icon name="undo" size={14} /> Von vorn
          </button>
        )}
      </div>
      <Message />
      {step === 'start' && <StartStep />}
      {step === 'liste' && <ListStep />}
      {step === 'sucht' && <SearchStep />}
      {step === 'pruefen' && <CheckStep />}
      {step === 'fertig' && <DoneStep />}
      {queue && step !== 'fertig' && (
        <p className="faint" style={{ marginTop: 18 }}>
          <span className="spinner" /> Folgenlisten werden im Hintergrund geladen – noch {queue.left}.
        </p>
      )}
    </>
  )
}

function Message() {
  const error = useImport((s) => s.error)
  const busy = useImport((s) => s.busy)
  if (busy)
    return (
      <div className="card flat import-note">
        <span className="spinner" /> {busy}
      </div>
    )
  if (!error) return null
  return (
    <div className="card flat import-note warn" role="alert">
      <Icon name="info" size={14} /> {error}
    </div>
  )
}

// ─── 1. Woher? ────────────────────────────────────────────────────────────

function StartStep() {
  const [text, setText] = useState('')
  const [reading, setReading] = useState(false)
  const [drag, setDrag] = useState(false)
  const [user, setUser] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const parsed = useImport((s) => s.parsed)
  const busy = useImport((s) => s.busy)
  const input = useRef<HTMLInputElement>(null)
  const push = useToasts((s) => s.push)

  async function files(list: FileList | File[] | null) {
    if (!list?.length) return
    setReading(true)
    const docs: Doc[] = []
    for (const f of Array.from(list)) {
      try {
        docs.push(...(await readFile(f)))
      } catch (e) {
        push(e instanceof Error ? e.message : `„${f.name}“ konnte nicht gelesen werden.`)
      }
    }
    setReading(false)
    if (docs.length) loadDocs(docs)
    else push('Darin war nichts Lesbares.')
  }

  return (
    <div className="stack" style={{ gap: 18 }}>
      {parsed?.prose && !parsed.items.length && <AiRead />}
      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3 style={{ marginBottom: 6 }}>Liste einfügen</h3>
          <p className="faint" style={{ marginBottom: 10 }}>
            Aus Apple Notes, Notion, Excel oder sonst woher: einfach hineinkopieren. Überschriften wie „Filme“ oder
            „Geplant“, Jahre, Bewertungen („8/10“, „★★★★“), Häkchen und Staffeln werden erkannt.
          </p>
          <textarea
            className="textarea"
            style={{ minHeight: 190 }}
            placeholder={'Filme (gesehen)\nInception – 9/10\nInterstellar (2014) ★★★★★\n\nSerien\nBreaking Bad – abgeschlossen\nDark, Staffel 1-2\n\nGeplant: Dune, The Last of Us und Elden Ring'}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Liste einfügen"
          />
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
            <button className="btn primary" disabled={!text.trim() || !!busy} onClick={() => loadDocs([{ name: 'Text', kind: 'text', text }])}>
              Liste lesen
            </button>
          </div>
        </div>

        <div
          className={`card import-drop${drag ? ' on' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            void files(e.dataTransfer.files)
          }}
        >
          <h3 style={{ marginBottom: 6 }}>Datei wählen</h3>
          <p className="faint" style={{ marginBottom: 12 }}>
            PDF, Word, Excel, CSV, Markdown, Text, HTML, JSON, XML oder die ZIP-Datei eines Anbieters – auch mehrere auf
            einmal. Die Datei bleibt auf deinem Gerät, gelesen wird sie hier im Browser.
          </p>
          <button className="btn primary" onClick={() => input.current?.click()} disabled={reading}>
            {reading ? <span className="spinner" /> : <Icon name="upload" size={14} />} {reading ? 'Wird gelesen …' : 'Datei wählen'}
          </button>
          <span className="faint import-drop-hint"> oder hierher ziehen</span>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept=".txt,.md,.markdown,.csv,.tsv,.json,.xml,.gz,.zip,.pdf,.docx,.xlsx,.html,.htm,text/*,application/json,application/pdf,application/zip"
            onChange={(e) => {
              void files(e.target.files)
              e.target.value = ''
            }}
          />
          <hr className="divider" />
          <h3 style={{ marginBottom: 6 }}>AniList: nur der Nutzername</h3>
          <p className="faint" style={{ marginBottom: 10 }}>
            Öffentliche AniList-Listen (Anime und Manga) gehen ganz ohne Datei.
          </p>
          <form
            className="row"
            style={{ gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault()
              if (user.trim()) void loadAniListUser(user.trim())
            }}
          >
            <input className="input" style={{ flex: 1, minWidth: 140 }} placeholder="AniList-Name" value={user} onChange={(e) => setUser(e.target.value)} aria-label="AniList-Name" />
            <button className="btn" disabled={!user.trim() || !!busy}>
              Laden
            </button>
          </form>
        </div>
      </div>

      <section>
        <h2 style={{ marginBottom: 4 }}>Von einem anderen Dienst umziehen</h2>
        <p className="faint" style={{ marginBottom: 12 }}>
          Dort die eigenen Daten herunterladen und die Datei oben auswählen – so geht es beim jeweiligen Anbieter:
        </p>
        <div className="import-providers">
          {PROVIDERS.map((p) => (
            <Fragment key={p.name}>
              <div className={`card flat import-provider${open === p.name ? ' open' : ''}`}>
                <button className="import-provider-head" aria-expanded={open === p.name} onClick={() => setOpen(open === p.name ? null : p.name)}>
                  <strong>{p.name}</strong>
                  <span className="faint">{p.what}</span>
                  <span aria-hidden className="faint">{open === p.name ? '▲' : '▼'}</span>
                </button>
              </div>
              {open === p.name && (
                <div className="card flat import-guide import-steps">
                  <strong className="import-guide-title">{p.name}</strong>
                  <ol>
                    {p.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                  {p.note && <p className="faint">{p.note}</p>}
                  {p.url && (
                    <a className="btn xs" href={p.url} target="_blank" rel="noreferrer noopener">
                      Seite öffnen ↗
                    </a>
                  )}
                </div>
              )}
            </Fragment>
          ))}
        </div>
      </section>
    </div>
  )
}

function AiRead() {
  const docs = useImport((s) => s.docs)
  const busy = useImport((s) => s.busy)
  const session = useAuth((s) => s.session)
  const text = textOf(docs)
  return (
    <div className="card flat import-note">
      <div style={{ flex: 1, minWidth: 220 }}>
        <strong>Das sieht eher nach Fließtext als nach einer Liste aus.</strong>
        <div className="faint">
          Die KI kann ihn lesen – das braucht etwa {aiCost(text)} deiner 40 KI-Anfragen für heute. Der Text geht dafür an
          die KI (Groq).
        </div>
      </div>
      {session ? (
        <button className="btn" disabled={!!busy} onClick={() => void readWithAi()}>
          <Icon name="sparkle" size={14} /> Von der KI lesen lassen
        </button>
      ) : (
        <Link className="btn" to="/einstellungen?tab=konto">
          Anmelden
        </Link>
      )}
    </div>
  )
}

// ─── 2. Erkannte Liste ────────────────────────────────────────────────────

const metaLine = (i: ImportItem) =>
  [
    i.status ? STATUS_LABEL[i.status] : '',
    i.rating != null ? `★ ${formatRating(i.rating)}` : '',
    i.seenSeasons?.length ? `Staffel ${i.seenSeasons.length > 1 ? `${i.seenSeasons[0]}–${i.seenSeasons[i.seenSeasons.length - 1]}` : i.seenSeasons[0]}` : '',
    i.seenEps?.length ? `${i.seenEps.length} Folgen` : '',
    i.episodes && i.episodes > 1 ? `${i.episodes} Folgen` : '',
    i.volumes ? `Band ${i.volumes}` : i.units ? `${i.type === 'buch' ? 'Seite' : 'Kapitel'} ${i.units}` : '',
    i.endDate ? `beendet ${i.endDate.split('-').reverse().join('.')}` : '',
    i.favorite ? 'Favorit' : '',
    i.review ? 'mit Bewertungstext' : '',
  ].filter(Boolean)

function ListStep() {
  const { parsed, defaults, extras, scale, busy } = useImport()
  const [all, setAll] = useState(false)
  const items = parsed?.items ?? []
  const open = items.filter((i) => !i.skip)
  const noType = open.filter((i) => !i.type).length
  const noStatus = open.filter((i) => !i.status && i.rating == null).length
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of open) m.set(i.type ? MEDIA_TYPE_LABEL[i.type] : 'Art noch offen', (m.get(i.type ? MEDIA_TYPE_LABEL[i.type] : 'Art noch offen') ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [parsed])
  if (!parsed) return null
  const isAnime = open.some((i) => i.ids?.mal || i.ids?.anilist)
  const remove = (key: string) => useImport.setState({ parsed: { ...parsed, items: items.filter((i) => i.key !== key) } })
  const list = all ? items : items.slice(0, 40)
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card">
        <div className="row between" style={{ gap: 12 }}>
          <div>
            <h3>
              {open.length} {open.length === 1 ? 'Eintrag' : 'Einträge'} erkannt · {parsed.source}
            </h3>
            <p className="faint" style={{ marginTop: 4 }}>{counts.map(([l, n]) => `${l}: ${n}`).join(' · ')}</p>
          </div>
          <button className="btn primary" disabled={!open.length || !!busy} onClick={() => void startSearch()}>
            <Icon name="search" size={14} /> Werke suchen
          </button>
        </div>
        {(noType > 0 || noStatus > 0 || parsed.rawRatings || isAnime) && <hr className="divider" />}
        <div className="import-options">
          {noType > 0 && (
            <label className="field">
              {noType} ohne Art (Film, Serie …)
              <select className="select" value={defaults.type ?? ''} onChange={(e) => useImport.setState({ defaults: { ...defaults, type: (e.target.value || undefined) as MediaType | undefined } })}>
                <option value="">automatisch erkennen</option>
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    alle als {MEDIA_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {noStatus > 0 && (
            <label className="field">
              {noStatus} ohne Status
              <select className="select" value={defaults.status} onChange={(e) => useImport.setState({ defaults: { ...defaults, status: e.target.value as EntryStatus } })}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    als {STATUS_LABEL[s]} eintragen
                  </option>
                ))}
              </select>
            </label>
          )}
          {parsed.rawRatings && (
            <label className="field">
              Bewertungen gehen bis
              <select className="select" value={scale ?? parsed.scaleGuess ?? 10} onChange={(e) => setScale(Number(e.target.value))}>
                <option value={10}>10</option>
                <option value={5}>5 (Sterne)</option>
                <option value={100}>100</option>
              </select>
            </label>
          )}
          {isAnime && (
            <Switch checked={extras} onChange={(v) => useImport.setState({ extras: v })} label="OVAs und Specials auch eintragen" />
          )}
        </div>
      </div>

      {parsed.prose && <AiRead />}

      <div className="card">
        <div className="import-rows">
          {list.map((i) => (
            <div key={i.key} className={`import-row${i.skip ? ' off' : ''}`}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <span className="import-title">{i.title}</span>
                {i.year ? <span className="faint"> ({i.year})</span> : null}
                <div className="faint import-meta">
                  {[i.type ? MEDIA_TYPE_LABEL[i.type] : '', ...metaLine(i), i.skip ? `ausgelassen: ${i.skip}` : ''].filter(Boolean).join(' · ') || '–'}
                </div>
              </div>
              <button className="btn xs ghost" onClick={() => remove(i.key)} aria-label={`${i.title} entfernen`} title="Aus der Liste nehmen">
                <Icon name="x" size={12} />
              </button>
            </div>
          ))}
        </div>
        {!all && items.length > 40 && (
          <button className="series-toggle" style={{ marginLeft: 0 }} onClick={() => setAll(true)}>
            ▸ Alle {items.length} anzeigen
          </button>
        )}
      </div>

      {parsed.ignored.length > 0 && (
        <details className="card flat">
          <summary>
            {parsed.ignored.length} {parsed.ignored.length === 1 ? 'Zeile' : 'Zeilen'} nicht als Titel erkannt
          </summary>
          <ul className="faint import-ignored">
            {parsed.ignored.slice(0, 80).map((x, n) => (
              <li key={n}>
                {x.text} <em>({x.why})</em>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

// ─── 3. Sucht / trägt ein ─────────────────────────────────────────────────

function SearchStep() {
  const p = useImport((s) => s.progress)
  const applying = p?.note === 'Trägt ein …'
  const pct = p?.total ? Math.round((p.done / p.total) * 100) : 0
  return (
    <div className="card">
      <h3 style={{ marginBottom: 10 }}>{applying ? 'Wird eingetragen …' : 'Die Werke werden gesucht …'}</h3>
      <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${pct}%` }} />
      </div>
      <p className="faint" style={{ marginTop: 10 }}>
        {p ? `${p.done} von ${p.total}` : ''}
        {p?.note && !applying ? ` · ${p.note}` : ''}
      </p>
      {!applying && (
        <>
          <p className="faint" style={{ marginTop: 6 }}>
            Das dauert bei langen Listen ein paar Minuten (Serien etwa zwei je Sekunde). Du kannst solange woanders in
            der App weitermachen – nur das Fenster sollte offen bleiben.
          </p>
          <button className="btn sm" style={{ marginTop: 12 }} onClick={stopSearch}>
            Abbrechen
          </button>
        </>
      )}
    </div>
  )
}

// ─── 4. Prüfen ────────────────────────────────────────────────────────────

function CheckStep() {
  const { found, off, fill, busy, parsed } = useImport()
  const session = useAuth((s) => s.session)
  const allReady = found.filter((f) => f.sure && f.work && !f.workId && !f.skip)
  const byAi = allReady.filter((f) => f.ai)
  const ready = allReady.filter((f) => !f.ai)
  const check = found.filter((f) => !f.sure && f.work && !f.skip)
  const have = found.filter((f) => f.workId && !f.skip)
  const gone = found.filter((f) => !f.work && !f.workId && !f.skip)
  const offline = gone.filter((f) => f.offline).length
  const skipped = found.filter((f) => f.skip)
  const n = allReady.filter((f) => !off.has(f.key)).length
  const aiN = Math.ceil((check.length + gone.length - offline) / 50)
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card import-sticky">
        <div className="row between" style={{ gap: 12 }}>
          <div>
            <h3>
              {works(n)} bereit
              {have.length ? ` · ${have.length} schon da` : ''}
              {check.length ? ` · ${check.length} unklar` : ''}
              {gone.length ? ` · ${gone.length} nicht gefunden` : ''}
            </h3>
            <p className="faint" style={{ marginTop: 4 }}>
              Quelle: {parsed?.source}. Unklares wird nur eingetragen, wenn du es auswählst.
            </p>
          </div>
          <button className="btn primary" disabled={(!n && !(fill && have.length)) || !!busy} onClick={() => void apply()}>
            <Icon name="check" size={14} /> {n ? `${works(n)} eintragen` : 'Vorhandene ergänzen'}
          </button>
        </div>
      </div>

      {check.length > 0 && (
        <Group title={`Bitte prüfen (${check.length})`} open>
          <div className="row" style={{ gap: 6, marginBottom: 10 }}>
            <button className="btn sm" disabled={!!busy} onClick={acceptAll} title="Nimmt überall den ersten (bekanntesten) Vorschlag">
              <Icon name="check" size={12} /> Überall den ersten Vorschlag nehmen
            </button>
            {session && aiN > 0 && (
              <button className="btn sm" disabled={!!busy} onClick={() => void sortWithAi()}>
                <Icon name="sparkle" size={12} /> Unklares von der KI zuordnen lassen ({aiN} {aiN === 1 ? 'Anfrage' : 'Anfragen'})
              </button>
            )}
          </div>
          <Rows list={check} render={(f) => <CheckRow key={f.key} f={f} />} />
        </Group>
      )}

      {gone.length > 0 && (
        <Group title={`Nicht gefunden (${gone.length})`} open={!check.length}>
          <div className="row" style={{ gap: 6, marginBottom: 10 }}>
            {session && !check.length && aiN > 0 && (
              <button className="btn sm" disabled={!!busy} onClick={() => void sortWithAi()}>
                <Icon name="sparkle" size={12} /> Von der KI zuordnen lassen ({aiN} {aiN === 1 ? 'Anfrage' : 'Anfragen'})
              </button>
            )}
            {offline > 0 && (
              <button className="btn sm" disabled={!!busy} onClick={() => void retryMissing()}>
                <Icon name="refresh" size={12} /> {offline} noch einmal versuchen (Quelle hat nicht geantwortet)
              </button>
            )}
          </div>
          <Rows
            list={gone}
            render={(f) => (
              <div key={f.key} className="import-row">
                <div style={{ minWidth: 0, flex: 1 }}>
                  <span className="import-title">{f.item.title}</span>
                  <div className="faint import-meta">{[f.item.type ? MEDIA_TYPE_LABEL[f.item.type] : '', ...metaLine(f.item)].filter(Boolean).join(' · ')}</div>
                </div>
                <Link className="btn xs" to={`/suche?q=${encodeURIComponent(f.item.title)}`}>
                  <Icon name="search" size={12} /> Selbst suchen
                </Link>
              </div>
            )}
          />
        </Group>
      )}

      {byAi.length > 0 && (
        <Group title={`Von der KI zugeordnet (${byAi.length}) – bitte kurz prüfen`} open>
          <Rows list={byAi} render={(f) => <ReadyRow key={f.key} f={f} on={!off.has(f.key)} />} />
        </Group>
      )}

      {ready.length > 0 && (
        <Group title={`Bereit (${ready.length})`} open={!check.length && !gone.length}>
          <Rows list={ready} render={(f) => <ReadyRow key={f.key} f={f} on={!off.has(f.key)} />} />
        </Group>
      )}

      {have.length > 0 && (
        <Group title={`Schon in deiner Bibliothek (${have.length})`}>
          <div className="row" style={{ gap: 10, marginBottom: 10 }}>
            <Switch
              checked={fill}
              onChange={(v) => useImport.setState({ fill: v })}
              label="Lücken füllen"
              hint="Fehlende Bewertung, Daten und Texte ergänzen, „Geplant“ aktualisieren – nichts wird überschrieben."
            />
          </div>
          <Rows list={have} render={(f) => <ReadyRow key={f.key} f={f} on={!off.has(f.key)} />} />
        </Group>
      )}

      {skipped.length > 0 && (
        <Group title={`Ausgelassen (${skipped.length})`}>
          <Rows
            list={skipped}
            render={(f) => (
              <div key={f.key} className="import-row off">
                <span className="import-title">{f.item.title}</span>
                <span className="faint">{f.skip}</span>
              </div>
            )}
          />
        </Group>
      )}
    </div>
  )
}

function Group({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [on, setOn] = useState(!!open)
  return (
    <div className="card">
      <button className="import-group" aria-expanded={on} onClick={() => setOn((v) => !v)}>
        <span aria-hidden>{on ? '▾' : '▸'}</span> {title}
      </button>
      {on && <div style={{ marginTop: 10 }}>{children}</div>}
    </div>
  )
}

function Rows({ list, render }: { list: Found[]; render: (f: Found) => ReactNode }) {
  const [max, setMax] = useState(50)
  return (
    <>
      <div className="import-rows">{list.slice(0, max).map(render)}</div>
      {list.length > max && (
        <button className="series-toggle" style={{ marginLeft: 0 }} onClick={() => setMax((m) => m + 200)}>
          ▸ {list.length - max} weitere anzeigen
        </button>
      )}
    </>
  )
}

const subLine = (f: Found) => {
  const w = f.work!
  return [
    MEDIA_TYPE_LABEL[w.type],
    w.year ? String(w.year) : '',
    f.seasons && f.seasons.length > 1 ? `${f.seasons.length} Staffeln` : '',
    ...(f.seasons && f.seasons.length > 1 ? [] : metaLine(f.item)),
  ]
    .filter(Boolean)
    .join(' · ')
}

function ReadyRow({ f, on }: { f: Found; on: boolean }) {
  const w = f.work!
  const other = w.title.toLowerCase() !== f.item.title.toLowerCase()
  return (
    <label className={`import-row pick${on ? '' : ' off'}`}>
      <input type="checkbox" checked={on} onChange={() => toggleOff(f.key)} aria-label={`${w.title} übernehmen`} />
      <Cover title={w.title} image={w.image} size="sm" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <span className="import-title">{w.title}</span>
        {other && <span className="faint"> ← {f.item.title}</span>}
        <div className="faint import-meta">{subLine(f)}</div>
      </div>
    </label>
  )
}

function CheckRow({ f }: { f: Found }) {
  const w = f.work!
  const options = f.options?.length ? f.options : [w]
  return (
    <div className="import-row check">
      <Cover title={w.title} image={w.image} size="sm" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <span className="import-title">{f.item.title}</span>
        {f.item.year ? <span className="faint"> ({f.item.year})</span> : null}
        <div className="faint import-meta">
          {[f.why, ...metaLine(f.item)].filter(Boolean).join(' · ')}
        </div>
        <div className="row" style={{ gap: 6, marginTop: 6 }}>
          {options.map((o) => (
            <button key={`${o.external.source}:${o.external.id}`} className="chip sm" onClick={() => pick(f.key, o)}>
              {o.title}
              {o.year ? ` (${o.year})` : ''}
              {options.some((x) => x.type !== o.type) ? ` · ${MEDIA_TYPE_LABEL[o.type]}` : ''}
            </button>
          ))}
          <Link className="btn xs ghost" to={`/suche?q=${encodeURIComponent(f.item.title)}`}>
            Anderes suchen
          </Link>
        </div>
      </div>
    </div>
  )
}

// ─── 5. Fertig ────────────────────────────────────────────────────────────

function DoneStep() {
  const { result, queue, found } = useImport()
  const push = useToasts((s) => s.push)
  const [undone, setUndone] = useState(false)
  if (!result) return null
  const open = found.filter((f) => !f.skip && !f.workId && !(f.sure && f.work))
  return (
    <div className="card">
      <h3 style={{ marginBottom: 8 }}>
        {undone ? 'Import zurückgenommen' : `${works(result.added.length)} eingetragen${result.changed ? `, ${result.changed} ergänzt` : ''}`}
      </h3>
      {!undone && result.left > 0 && (
        <p className="faint">
          {result.left} {result.left === 1 ? 'Titel ist' : 'Titel sind'} offen geblieben (unklar oder nicht gefunden).
        </p>
      )}
      {!undone && queue && (
        <p className="faint" style={{ marginTop: 6 }}>
          <span className="spinner" /> Folgenlisten der Serien werden im Hintergrund geladen – noch {queue.left}. Das geht
          auch beim nächsten Öffnen weiter.
        </p>
      )}
      <div className="row" style={{ gap: 8, marginTop: 14 }}>
        <Link className="btn primary" to="/bibliothek">
          Zur Bibliothek
        </Link>
        <button className="btn" onClick={resetImport}>
          Weiteren Import
        </button>
        {open.length > 0 && (
          <button
            className="btn"
            onClick={() => {
              void navigator.clipboard.writeText(open.map((f) => f.item.title).join('\n')).then(() => push('Offene Titel kopiert'))
            }}
          >
            <Icon name="copy" size={14} /> Offene Titel kopieren
          </button>
        )}
        {!undone && result.added.length + result.changed > 0 && (
          <button
            className="btn ghost"
            onClick={() => {
              if (!window.confirm(`Diesen Import zurücknehmen? ${works(result.added.length)} werden wieder entfernt.`)) return
              undoImport(result.added, result.before)
              setUndone(true)
            }}
          >
            <Icon name="undo" size={14} /> Import zurücknehmen
          </button>
        )}
      </div>
    </div>
  )
}

