// KI-Fenster unten rechts: per Satz oder Sprache eintragen („Oppenheimer gesehen,
// 8,5“). Normalerweise erscheint je Werk eine Karte zum Bestätigen; mit „Direkt
// eintragen“ kommt eindeutig Gefundenes sofort in die Bibliothek und nur
// Unklares wird nachgefragt. Alles lässt sich zurücknehmen.

import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  applyAction,
  askAssistant,
  changeLines,
  nothingToDo,
  resolveAction,
  revertAction,
  type Applied,
  type AssistantAction,
  type ResolvedAction,
} from '../lib/assistant'
import { useAuth } from '../lib/auth'
import { useMobilePanel } from '../lib/mobilePanel'
import { useStore, useToasts } from '../lib/store'
import type { EntryStatus, Work } from '../lib/types'
import { MEDIA_TYPE_LABEL } from '../lib/types'
import { canRecord, MAX_SECONDS, micErrorText, startRecording, transcribe, type Recording } from '../lib/voice'
import { Cover, Icon } from './ui'

type CardState = 'sucht' | 'offen' | 'laeuft' | 'erledigt' | 'verworfen' | 'schonda' | 'fehlt'
interface Card {
  id: string
  title: string
  state: CardState
  resolved?: ResolvedAction
  applied?: Applied
}
interface Msg {
  id: string
  role: 'user' | 'assistant'
  text: string
  cards?: Card[]
  error?: boolean
}

const EXAMPLES = [
  'Oppenheimer gesehen, 8,5',
  'Ich habe gesehen: Interstellar, Inception, Tenet und alle John-Wick-Filme',
  'Attack on Titan: Staffel 4 gibt eine 9',
  'Was habe ich zuletzt abgeschlossen?',
]

const DIRECT_KEY = 'medienradar-ki-direkt'
const DEFAULT_KEY = 'medienradar-ki-ohne-angabe'
const read = (k: string) => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v)
  } catch {
    /* nur für diese Sitzung */
  }
}

let seq = 0
const nid = () => `m${++seq}`
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const works = (n: number) => `${n} ${n === 1 ? 'Werk' : 'Werke'}`

export default function AssistantChat() {
  const session = useAuth((s) => s.session)
  const push = useToasts((s) => s.push)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState<string | null>(null) // was gerade passiert
  const [direct, setDirect] = useState(() => read(DIRECT_KEY) === '1')
  const [fallback, setFallback] = useState<EntryStatus>(() => (read(DEFAULT_KEY) === 'geplant' ? 'geplant' : 'abgeschlossen'))
  const [rec, setRec] = useState<Recording | null>(null)
  const [secs, setSecs] = useState(0)
  const panelRef = useRef<HTMLDivElement>(null)
  useMobilePanel(open, panelRef)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  // Nacheinander eintragen, damit sich Änderungen nicht in die Quere kommen
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  // Während einer laufenden Verarbeitung umgestellt → gilt ab sofort
  const opts = useRef({ direct, fallback })
  opts.current = { direct, fallback }
  const stopRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [msgs.length, open, busy])
  useEffect(() => {
    if (open && !('ontouchstart' in window)) setTimeout(() => inputRef.current?.focus(), 50)
  }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !rec && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, rec])
  // Aufnahmedauer; nach 5 Minuten automatisch beenden
  useEffect(() => {
    if (!rec) return
    setSecs(0)
    const t = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [rec])
  useEffect(() => {
    if (rec && secs >= MAX_SECONDS) stopRef.current()
  }, [rec, secs])
  useEffect(() => () => rec?.cancel(), [rec])
  // Abgemeldet oder Konto gewechselt: nichts stehen lassen
  useEffect(() => {
    setMsgs([])
    setText('')
  }, [session?.user.id])

  const patchCard = (msgId: string, cardId: string, patch: Partial<Card>) =>
    setMsgs((list) =>
      list.map((m) => (m.id === msgId ? { ...m, cards: m.cards?.map((c) => (c.id === cardId ? { ...c, ...patch } : c)) } : m)),
    )

  const say = (t: string, error = false) => setMsgs((l) => [...l, { id: nid(), role: 'assistant', text: t, error }])

  // Ohne genannten Status gilt beim direkten Eintragen die gewählte Vorgabe
  const withDefault = (r: ResolvedAction): ResolvedAction =>
    opts.current.direct && !r.workId && !r.action.status ? { ...r, action: { ...r.action, status: opts.current.fallback } } : r

  function apply(msgId: string, cardId: string, resolved: ResolvedAction, quiet: boolean): Promise<boolean> {
    const run = chain.current.then(async () => {
      patchCard(msgId, cardId, { state: 'laeuft' })
      const done = await applyAction(resolved).catch(() => null)
      if (!done) {
        patchCard(msgId, cardId, { state: 'offen' })
        if (!quiet) push('Konnte nicht eingetragen werden – bitte noch einmal versuchen')
        return false
      }
      patchCard(msgId, cardId, { state: 'erledigt', applied: done })
      if (!quiet) {
        const title = useStore.getState().works[done.workId]?.title ?? resolved.action.title
        push(resolved.workId ? `„${title}“ aktualisiert` : `„${title}“ eingetragen`)
      }
      return true
    })
    chain.current = run.catch(() => undefined)
    return run
  }

  // Ein Werk nachschlagen; Ergebnis nur, wenn es gleich eingetragen werden darf
  async function lookUp(msgId: string, cardId: string, action: AssistantAction): Promise<ResolvedAction | null> {
    const res = await resolveAction(action)
      .then(withDefault)
      .catch((): ResolvedAction => ({ action, missing: true, offline: true }))
    patchCard(msgId, cardId, { resolved: res, state: res.missing ? 'fehlt' : nothingToDo(res) ? 'schonda' : 'offen' })
    return !res.missing && !nothingToDo(res) && res.sure && opts.current.direct ? res : null
  }

  // Quelle war nicht erreichbar → noch einmal versuchen
  async function retry(msgId: string, card: Card) {
    const action = card.resolved!.action
    patchCard(msgId, card.id, { resolved: undefined, state: 'sucht' })
    const res = await lookUp(msgId, card.id, action)
    if (res) await apply(msgId, card.id, res, true)
  }

  function revert(msgId: string, card: Card) {
    if (!card.applied) return
    revertAction(card.applied)
    patchCard(msgId, card.id, { state: 'offen', applied: undefined })
  }

  // `now`: direkt nach der Spracherkennung, deren „beschäftigt“ gerade erst endet
  async function send(raw?: string, now = false) {
    const q = (raw ?? text).trim()
    if (!q || (busy && !now)) return
    setText('')
    const history = msgs.filter((m) => !m.error && m.text).map((m) => ({ role: m.role, content: m.text.slice(0, 600) }))
    setMsgs((l) => [...l, { id: nid(), role: 'user', text: q }])
    setBusy('denkt nach …')
    const r = await askAssistant(history, q, (i, n) => setBusy(`liest Teil ${i + 1} von ${n} …`))
    if (r.rest) setText(r.rest)
    if (!r.turn) {
      setBusy(null)
      say(r.error ?? 'Das hat nicht geklappt.', true)
      return
    }
    const msgId = nid()
    const cards: Card[] = r.turn.actions.map((a) => ({ id: nid(), title: a.title, state: 'sucht' }))
    setMsgs((l) => [...l, { id: msgId, role: 'assistant', text: r.turn!.reply || (cards.length ? 'Das habe ich verstanden:' : 'Okay.'), cards }])
    if (!cards.length) return setBusy(null)

    // Nachschlagen: wenige gleichzeitig, um die Quellen nicht zu überlasten
    let next = 0
    let added = 0
    const jobs: Promise<unknown>[] = []
    const worker = async () => {
      while (next < cards.length) {
        const i = next++
        const res = await lookUp(msgId, cards[i]!.id, r.turn!.actions[i]!)
        if (res) jobs.push(apply(msgId, cards[i]!.id, res, true).then((ok) => ok && added++))
        if (cards.length > 5) setBusy(`sucht ${Math.min(next, cards.length)} von ${cards.length} …`)
        if (cards.length > 12) await new Promise((x) => setTimeout(x, 150))
      }
    }
    setBusy(cards.length > 5 ? `sucht ${cards.length} Werke …` : 'sucht …')
    await Promise.all(Array.from({ length: Math.min(3, cards.length) }, worker))
    await Promise.all(jobs)
    setBusy(null)
    if (opts.current.direct && added) push(`${works(added)} eingetragen`)
  }

  // alle eindeutigen – oder (unsure) bei allen offenen den ersten Vorschlag
  async function applyAll(m: Msg, unsure = false) {
    const list = m.cards!.filter((c) => c.state === 'offen' && (unsure ? !c.resolved?.sure : c.resolved?.sure))
    setBusy('trägt ein …')
    let n = 0
    for (const c of list) if (await apply(m.id, c.id, c.resolved!, true)) n++
    setBusy(null)
    push(`${works(n)} eingetragen`)
  }

  function choose(m: Msg, c: Card, w: Work) {
    const entry = Object.values(useStore.getState().works).find(
      (x) => x.external.source === w.external.source && x.external.id === w.external.id && useStore.getState().entries[x.id],
    )
    const resolved: ResolvedAction = entry
      ? { ...c.resolved!, action: { ...c.resolved!.action, op: 'update' }, work: entry, workId: entry.id, sure: true, options: undefined }
      : { ...c.resolved!, work: w, workId: undefined, sure: true, options: undefined }
    if (nothingToDo(resolved)) return patchCard(m.id, c.id, { resolved, state: 'schonda' })
    patchCard(m.id, c.id, { resolved })
    if (direct) void apply(m.id, c.id, resolved, false)
  }

  // ── Sprache ──
  async function record() {
    try {
      setRec(await startRecording())
    } catch (e) {
      say(micErrorText(e), true)
    }
  }
  async function stop() {
    if (!rec) return
    const r = rec
    const short = secs < 1
    setBusy('wandelt Sprache in Text um …')
    const blob = await r.stop()
    setRec(null)
    const t = short ? { error: 'Die Aufnahme war zu kurz.' } : await transcribe(blob)
    setBusy(null)
    if (!('text' in t) || !t.text) return say(t.error ?? 'Ich habe nichts verstanden.', true)
    const full = [text.trim(), t.text].filter(Boolean).join(' ')
    // Ohne „Direkt eintragen“ erst prüfen lassen
    if (opts.current.direct) sendRef.current(full)
    else {
      setText(full)
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }
  stopRef.current = () => void stop()
  const sendRef = useRef<(t: string) => void>(() => undefined)
  sendRef.current = (t) => void send(t, true)

  const search = (t: string) => {
    setOpen(false)
    navigate(`/suche?q=${encodeURIComponent(t)}`)
  }

  if (!open) {
    return (
      <button className="ai-fab" onClick={() => setOpen(true)} aria-label="KI-Assistent öffnen" title="KI-Assistent: per Satz oder Sprache eintragen">
        {busy ? <span className="spinner" /> : <Icon name="sparkle" size={20} />}
        <span className="ai-fab-label">{busy ? busy.replace(/ …$/, '') : 'KI'}</span>
      </button>
    )
  }

  // Eine Karte – ausführlich (wenige Werke) oder als Zeile (lange Listen)
  function renderCard(m: Msg, c: Card, compact: boolean) {
    const r = c.resolved
    const w = r?.work
    const title = r?.collection?.name ?? w?.title ?? c.title
    const image = r?.collection?.image ?? w?.image
    const sub = r?.collection
      ? `Filmreihe · ${r.collection.parts.length} Filme`
      : w
        ? `${w.isCollection ? 'Reihe' : MEDIA_TYPE_LABEL[w.type]}${w.year ? ` · ${w.year}` : ''}`
        : ''
    const lines = r && !r.missing && c.state !== 'erledigt' && c.state !== 'schonda' ? changeLines(r) : []
    return (
      <div key={c.id} className={`ai-card ${c.state}${compact ? ' compact' : ''}`}>
        {!r ? (
          <span className="row faint" style={{ gap: 8 }}>
            <span className="spinner" /> Suche „{c.title}“ …
          </span>
        ) : c.state === 'fehlt' ? (
          <div className="row between" style={{ gap: 8 }}>
            <span className="muted">{r.offline ? `„${c.title}“: Die Quelle hat nicht geantwortet` : `„${c.title}“ nicht gefunden`}</span>
            {r.offline ? (
              <button className="btn xs" onClick={() => void retry(m.id, c)}>
                <Icon name="refresh" size={12} /> Noch einmal
              </button>
            ) : (
              <button className="btn xs" onClick={() => search(c.title)}>
                <Icon name="search" size={12} /> Selbst suchen
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              <Cover title={title} image={image} size="sm" />
              <div style={{ minWidth: 0, flex: 1 }}>
                <strong style={{ fontSize: 13.5, overflowWrap: 'anywhere' }}>{title}</strong>
                <div className="faint" style={{ fontSize: 12 }}>
                  {sub}
                  {r.workId ? ' · schon in deiner Bibliothek' : ''}
                  {compact && lines.length > 0 ? ` · ${lines.map((l) => l.replace(/^Status: /, '').replace(/^Bewertung: /, '★ ')).join(' · ')}` : ''}
                </div>
                {!compact && lines.length > 0 && (
                  <ul className="ai-changes">
                    {lines.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                )}
              </div>
              {compact && c.state === 'erledigt' && (
                <button className="btn xs ghost" onClick={() => revert(m.id, c)} title="Zurücknehmen" aria-label={`${title} zurücknehmen`}>
                  <Icon name="undo" size={12} />
                </button>
              )}
            </div>

            {c.state === 'offen' && !r.sure && (
              <div className="ai-options">
                <span className="faint">
                  {r.why ? `Nicht sicher: ${r.why}.` : 'Nicht ganz sicher.'} {r.options ? 'Welches ist gemeint?' : 'Stimmt das?'}
                </span>
                {r.options?.map((o) => (
                  <button key={`${o.external.source}:${o.external.id}`} className="chip sm" onClick={() => choose(m, c, o)}>
                    {o.title}
                    {o.year ? ` (${o.year})` : ''}
                  </button>
                ))}
              </div>
            )}

            {c.state === 'erledigt' && !compact ? (
              <div className="row" style={{ gap: 6, marginTop: 8 }}>
                <span className="badge green">
                  <Icon name="check" size={11} /> {r.workId ? 'Aktualisiert' : 'Eingetragen'}
                </span>
                <Link className="btn xs ghost" to={`/werk/${c.applied?.workId ?? r.workId}`} onClick={() => setOpen(false)}>
                  Öffnen →
                </Link>
                <button className="btn xs ghost" onClick={() => revert(m.id, c)}>
                  <Icon name="undo" size={11} /> Zurücknehmen
                </button>
              </div>
            ) : c.state === 'schonda' && !compact ? (
              <div className="row" style={{ gap: 6, marginTop: 6 }}>
                <span className="faint" style={{ fontSize: 12 }}>Ist schon genau so eingetragen.</span>
                {r.workId && (
                  <Link className="btn xs ghost" to={`/werk/${r.workId}`} onClick={() => setOpen(false)}>
                    Öffnen →
                  </Link>
                )}
              </div>
            ) : c.state === 'verworfen' ? (
              <span className="faint" style={{ fontSize: 12 }}>Verworfen</span>
            ) : c.state === 'offen' || c.state === 'laeuft' ? (
              <div className="row" style={{ gap: 6, marginTop: 8 }}>
                <button className="btn xs primary" disabled={c.state === 'laeuft'} onClick={() => void apply(m.id, c.id, r, false)}>
                  {c.state === 'laeuft' ? <span className="spinner" /> : <Icon name="check" size={12} />} {r.workId ? 'Übernehmen' : 'Eintragen'}
                </button>
                {!r.workId && (
                  <button className="btn xs ghost" title="Anderes Werk wählen – öffnet die Suche" onClick={() => search(c.title)}>
                    Anderer Treffer
                  </button>
                )}
                <button className="btn xs ghost" onClick={() => patchCard(m.id, c.id, { state: 'verworfen' })}>
                  Verwerfen
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
    )
  }

  function renderCards(m: Msg) {
    const cards = m.cards ?? []
    if (!cards.length) return null
    const of = (...st: CardState[]) => cards.filter((c) => st.includes(c.state))
    const open = of('offen', 'laeuft')
    const sure = open.filter((c) => c.resolved?.sure && c.state === 'offen')
    const unsure = open.filter((c) => !c.resolved?.sure && c.state === 'offen')
    const done = of('erledigt')
    const all = (
      <div className="row" style={{ gap: 6 }}>
        {sure.length > 1 && (
          <button className="btn xs primary" disabled={!!busy} onClick={() => void applyAll(m)}>
            <Icon name="check" size={12} /> Alle übernehmen ({sure.length})
          </button>
        )}
        {unsure.length > 1 && (
          <button className="btn xs" disabled={!!busy} onClick={() => void applyAll(m, true)} title="Trägt bei allen unklaren Werken den ersten Vorschlag ein">
            <Icon name="check" size={12} /> Bei {unsure.length} unklaren den ersten Vorschlag nehmen
          </button>
        )}
        {done.length > 1 && (
          <button
            className="btn xs ghost"
            disabled={!!busy}
            onClick={() => {
              if (!window.confirm(`${works(done.length)} aus dieser Nachricht wieder zurücknehmen?`)) return
              for (const c of done) revert(m.id, c)
            }}
          >
            <Icon name="undo" size={11} /> Alle zurücknehmen
          </button>
        )}
      </div>
    )
    if (cards.length <= 6)
      return (
        <>
          {cards.map((c) => renderCard(m, c, false))}
          {all}
        </>
      )
    // Lange Liste: erst, was Aufmerksamkeit braucht – der Rest zusammengeklappt
    const group = (title: string, list: Card[], openByDefault: boolean) =>
      list.length > 0 && (
        <details className="ai-group" open={openByDefault} key={title}>
          <summary>
            {title} <span className="chip-count">{list.length}</span>
          </summary>
          <div className="stack" style={{ gap: 6 }}>{list.map((c) => renderCard(m, c, true))}</div>
        </details>
      )
    const check = open.filter((c) => !c.resolved?.sure)
    return (
      <>
        {all}
        {group('Bitte prüfen', check, true)}
        {group('Nicht gefunden', of('fehlt'), true)}
        {group('Erkannt', open.filter((c) => c.resolved?.sure), !direct)}
        {group('Wird gesucht', of('sucht'), false)}
        {group('Eingetragen', done, false)}
        {group('Schon in deiner Bibliothek', of('schonda'), false)}
        {group('Verworfen', of('verworfen'), false)}
      </>
    )
  }

  return (
    <div className="ai-panel" role="dialog" aria-label="KI-Assistent" ref={panelRef}>
      <div className="ai-head">
        <strong className="row" style={{ gap: 6 }}>
          <Icon name="sparkle" size={15} /> KI-Assistent
        </strong>
        <span className="row" style={{ gap: 4 }}>
          {msgs.length > 0 && !busy && (
            <button className="btn ghost xs" onClick={() => setMsgs([])} title="Unterhaltung leeren">
              Neu
            </button>
          )}
          <button
            className="btn ghost xs"
            onClick={() => {
              rec?.cancel()
              setRec(null)
              setOpen(false)
            }}
            aria-label="Schließen"
          >
            <Icon name="x" size={14} />
          </button>
        </span>
      </div>

      {session && (
        <div className="ai-opts">
          <label className="row" style={{ gap: 8, cursor: 'pointer', flexWrap: 'nowrap' }} title="Eindeutig gefundene Werke ohne Nachfrage eintragen">
            <span className="switch">
              <input
                type="checkbox"
                checked={direct}
                onChange={(e) => {
                  setDirect(e.target.checked)
                  write(DIRECT_KEY, e.target.checked ? '1' : '0')
                }}
              />
              <span className="track" />
            </span>
            <span>Direkt eintragen</span>
          </label>
          {direct ? (
            <label className="row faint" style={{ gap: 6, flexWrap: 'nowrap' }}>
              ohne Angabe als
              <select
                className="select ai-select"
                value={fallback}
                onChange={(e) => {
                  setFallback(e.target.value as EntryStatus)
                  write(DEFAULT_KEY, e.target.value)
                }}
              >
                <option value="abgeschlossen">Abgeschlossen</option>
                <option value="geplant">Geplant</option>
              </select>
            </label>
          ) : (
            <span className="faint">Du bestätigst jedes Werk</span>
          )}
        </div>
      )}

      <div className="ai-list" ref={listRef}>
        {!session ? (
          <div className="ai-empty">
            <p>Der KI-Assistent braucht ein kostenloses Konto (die KI ist pro Konto begrenzt).</p>
            <Link className="btn sm primary" to="/einstellungen?tab=konto" onClick={() => setOpen(false)}>
              Anmelden oder registrieren
            </Link>
          </div>
        ) : msgs.length === 0 ? (
          <div className="ai-empty">
            <p>
              Schreib oder {canRecord() ? 'sprich' : 'diktiere'} einfach, was du gesehen, gelesen oder gespielt hast – auch eine lange
              Liste. {direct ? 'Eindeutig Gefundenes trage ich sofort ein, bei Unklarem frage ich nach.' : 'Ich suche die Werke und du bestätigst, bevor etwas eingetragen wird.'}
            </p>
            <div className="stack" style={{ gap: 6, marginTop: 10 }}>
              {EXAMPLES.map((ex) => (
                <button key={ex} className="ai-example" onClick={() => void send(ex)}>
                  „{ex}“
                </button>
              ))}
            </div>
            {canRecord() && (
              <p className="faint" style={{ marginTop: 12, fontSize: 12 }}>
                Sprachaufnahmen (bis {MAX_SECONDS / 60} Minuten) werden nur zum Umwandeln in Text an unseren KI-Dienst Groq geschickt; die App
                speichert sie nicht.
              </p>
            )}
          </div>
        ) : (
          msgs.map((m) => (
            <div key={m.id} className={`ai-msg ${m.role}${m.error ? ' error' : ''}`}>
              <div className="ai-bubble">{m.text.length > 700 ? `${m.text.slice(0, 700)} …` : m.text}</div>
              {renderCards(m)}
            </div>
          ))
        )}
        {busy && (
          <div className="ai-msg assistant">
            <div className="ai-bubble" role="status">
              <span className="spinner" /> {busy}
            </div>
          </div>
        )}
      </div>

      {session &&
        (rec ? (
          <div className="ai-input ai-rec" role="group" aria-label="Aufnahme läuft">
            <span className="rec-dot" aria-hidden />
            <span style={{ flex: 1, minWidth: 0 }}>
              <strong>{clock(secs)}</strong>
              <span className="faint"> / {clock(MAX_SECONDS)} – nenne einfach die Titel</span>
            </span>
            <button
              className="btn ghost"
              onClick={() => {
                rec.cancel()
                setRec(null)
              }}
            >
              Abbrechen
            </button>
            <button className="btn primary" onClick={() => void stop()}>
              <Icon name="check" size={14} /> Fertig
            </button>
          </div>
        ) : (
          <form
            className="ai-input"
            onSubmit={(e) => {
              e.preventDefault()
              void send()
            }}
          >
            {canRecord() && (
              <button className="btn ai-mic" type="button" disabled={!!busy} onClick={() => void record()} aria-label="Spracheingabe starten" title="Einsprechen">
                <MicIcon />
              </button>
            )}
            <textarea
              ref={inputRef}
              rows={2}
              className="input"
              placeholder="z. B. „Dune Part Two gesehen, 9“ …"
              value={text}
              maxLength={20000}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void send()
                }
              }}
              aria-label="Nachricht an den KI-Assistenten"
            />
            <button className="btn primary" type="submit" disabled={!!busy || !text.trim()} aria-label="Senden">
              <Icon name="arrowRight" size={16} />
            </button>
          </form>
        ))}
    </div>
  )
}

function MicIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  )
}
