// Werk, Figur, Person oder Genre heraussuchen: Live-Suche mit Bildern, eigener
// Katalog zuerst. Für Sammlungen (mehrere) und Abzeichen (einer).

import { useEffect, useMemo, useRef, useState } from 'react'
import { searchPopularPrefix } from '../lib/api/anilist'
import { CAST_TYPES, castOf } from '../lib/api/figures'
import { searchIgdb } from '../lib/api/proxied'
import { searchTmdb } from '../lib/api/tmdb'
import { searchShows } from '../lib/api/tvmaze'
import { workSub } from '../lib/badges'
import { filterRows, genresByCount } from '../lib/libraryView'
import { CATEGORY_SOURCES, importWork, runSearch, searchCharacters, searchPeople, type SearchCategory, type SourceState } from '../lib/search'
import { titleKeys, titleMatch } from '../lib/searchRank'
import { useStore } from '../lib/store'
import type { CharacterResult, CollectionRefType, MediaType, Work } from '../lib/types'
import { MEDIA_TYPE_LABEL } from '../lib/types'
import { normTitle } from '../lib/utils'
import { Cover, Icon, Modal } from './ui'

const CATEGORY: Record<MediaType, SearchCategory> = {
  anime: 'anime',
  serie: 'serien',
  film: 'filme',
  spiel: 'spiele',
  visualnovel: 'vn',
  manga: 'manga',
  lightnovel: 'manga',
  webnovel: 'alle',
  buch: 'buecher',
  comic: 'comics',
}

export interface NewItem {
  refType: CollectionRefType
  label: string
  sublabel?: string
  workId?: string
  image?: string
}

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

export default function ItemPicker({
  title,
  has,
  onAdd,
  onClose,
  initial = 'werk',
  types,
  single,
}: {
  title: string
  has: (refType: CollectionRefType, label: string, sublabel?: string, image?: string) => boolean
  onAdd: (items: NewItem[]) => void
  onClose: () => void
  initial?: CollectionRefType
  types?: MediaType[] // nur diese Kategorien (abschaltbar)
  single?: boolean // ein Eintrag, dann schließen (Abzeichen)
}) {
  const works = useStore((s) => s.works)
  const collections = useStore((s) => s.collections)
  const [query, setQuery] = useState('')
  const [refType, setRefType] = useState<CollectionRefType>(initial)
  const [onlyTypes, setOnlyTypes] = useState(true)
  const [remote, setRemote] = useState<Pick[]>([])
  const [loading, setLoading] = useState(false)
  const cancelRef = useRef<(() => void) | null>(null)
  // Figuren: Werke zur Eingabe („Breaking Bad“) und die geöffnete Figurenliste
  const entries = useStore((s) => s.entries)
  const [workHits, setWorkHits] = useState<Work[]>([])
  const [castWork, setCastWork] = useState<Work | null>(null)
  const [cast, setCast] = useState<CharacterResult[] | 'loading' | 'error'>('loading')

  const want = types?.length && onlyTypes && refType === 'werk' ? types : undefined

  // Werke, deren Figuren man sich zeigen lassen kann: erst die eigenen
  const castWorks = useMemo<Work[]>(() => {
    if (refType !== 'figur') return []
    const nq = normTitle(query)
    const usable = (w: Work) => CAST_TYPES.includes(w.type) && !!w.external.id && w.external.source !== 'manuell' && !(w.isCollection && w.external.source !== 'tmdb')
    if (nq.length < 2) {
      return Object.values(entries)
        .filter((e) => works[e.workId] && usable(works[e.workId]!) && !e.parentWorkId)
        .sort((a, b) => (b.lastActivity ?? b.addedAt).localeCompare(a.lastActivity ?? a.addedAt))
        .slice(0, 6)
        .map((e) => works[e.workId]!)
    }
    const own = Object.values(works)
      .filter((w) => usable(w) && (titleMatch(query, titleKeys(w)) >= 2 || (entries[w.id] && normTitle(w.title).includes(nq))))
      .sort((a, b) => Number(!!entries[b.id]) - Number(!!entries[a.id]) || titleMatch(query, titleKeys(b)) - titleMatch(query, titleKeys(a)))
      .slice(0, 4)
    const same = (a: Work, b: Work) => a.type === b.type && titleKeys(a).some((k) => titleKeys(b).includes(k)) && (!a.year || !b.year || Math.abs(a.year - b.year) <= 1)
    return [...own, ...workHits.filter((w) => !own.some((o) => same(o, w)))].slice(0, 6)
  }, [refType, query, works, entries, workHits])

  useEffect(() => {
    setWorkHits([])
    const q = query.trim()
    if (refType !== 'figur' || castWork || q.length < 3) return
    let cancelled = false
    const timer = setTimeout(() => {
      const add = (run: Promise<Work[]>, n: number) =>
        run
          .then((list) => {
            if (cancelled) return
            // Bekannte Werke – Unbekanntes nur, wenn es genau so heißt
            const fit = list
              .filter((w) => CAST_TYPES.includes(w.type) && (titleMatch(q, titleKeys(w)) === 3 || (titleMatch(q, titleKeys(w)) === 2 && (w.fame ?? 0) >= 2)))
              .sort((a, b) => (b.fame ?? 0) - (a.fame ?? 0))
              .filter((w, i, l) => i === 0 || (w.fame ?? 0) >= 2 || ((l[0]!.fame ?? 0) < 2 && i < 2))
              .slice(0, n)
            // Bekannte zuerst
            setWorkHits((l) => [...l, ...fit].sort((a, b) => titleMatch(q, titleKeys(b)) + (b.fame ?? 0) - titleMatch(q, titleKeys(a)) - (a.fame ?? 0)))
          })
          .catch(() => undefined)
      void add(searchShows(q), 3)
      void add(searchTmdb(q).then((l) => l.filter((w) => w.type === 'film')), 4)
      void add(searchPopularPrefix(q), 3)
      void add(searchIgdb(q), 2)
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, refType, castWork])

  // Figurenliste eines Werks öffnen
  function openCast(w: Work) {
    setCastWork(w)
    setQuery('')
    setCast('loading')
    castOf(w)
      .then((l) => setCast(l))
      .catch(() => setCast('error'))
  }

  // Treffer aus dem eigenen Katalog (sofort)
  const localPicks = useMemo<Pick[]>(() => {
    const nq = normTitle(query)
    if (refType === 'werk') {
      // Eigene Bibliothek zuerst: Favoriten, dann die besten Bewertungen
      const score = (w: Work) => {
        const e = entries[w.id]
        return e ? 100 + (e.favorite ? 20 : 0) + (e.rating ?? 0) : 0
      }
      return Object.values(works)
        .filter((w) => (!nq || normTitle(w.title).includes(nq)) && (!want || want.includes(entries[w.id]?.category ?? w.type)))
        .sort((a, b) => score(b) - score(a))
        .slice(0, nq ? 6 : single ? 14 : 8)
        .map((w) => ({ key: `local:${w.id}`, label: w.title, sublabel: workSub(w), image: w.image, workId: w.id }))
    }
    // Abzeichen: Figuren und Personen, die schon in deinen Sammlungen stehen
    const own: Pick[] = []
    if (single && (refType === 'figur' || refType === 'person')) {
      const seen = new Set<string>()
      for (const c of collections)
        for (const i of c.items) {
          const k = normTitle(`${i.label} ${i.sublabel ?? ''}`)
          if (i.refType !== refType || seen.has(k) || (nq && !k.includes(nq))) continue
          seen.add(k)
          own.push({ key: `sammlung:${i.id}`, label: i.label, sublabel: i.sublabel, image: i.image })
        }
    }
    if (refType === 'genre') {
      return genresByCount(filterRows(entries, works, {}))
        .filter((g) => !nq || normTitle(g).includes(nq))
        .slice(0, 12)
        .map((g) => ({ key: `genre:${g}`, label: g }))
    }
    if (refType === 'figur') return own.slice(0, nq ? 6 : 20)
    if (refType === 'person') {
      const people = new Map<string, string>()
      for (const w of Object.values(works)) for (const p of w.people ?? []) people.set(p.name, p.role)
      return [
        ...own.slice(0, 8),
        ...[...people.entries()]
          .filter(([name]) => (!nq || normTitle(name).includes(nq)) && !own.some((o) => o.label === name))
          .slice(0, 6)
          .map(([name, role]) => ({ key: `localp:${name}`, label: name, sublabel: role })),
      ]
    }
    return []
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [works, entries, collections, query, refType, onlyTypes])

  // Externe Live-Suche (debounced)
  useEffect(() => {
    cancelRef.current?.()
    setRemote([])
    const q = query.trim()
    if (q.length < 2 || refType === 'genre' || castWork) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const timer = setTimeout(() => {
      if (refType === 'werk') {
        const states: Record<string, SourceState> = {}
        const category = want?.length === 1 ? CATEGORY[want[0]!] : 'alle'
        const stop = runSearch(q, category, (st) => {
          if (cancelled) return
          states[st.key] = st
          const seen = new Set<string>()
          const picks: Pick[] = []
          for (const key of CATEGORY_SOURCES[category]) {
            for (const w of states[key]?.works ?? []) {
              if (want && !want.includes(w.type)) continue
              const k = `${w.type}:${normTitle(w.title)}`
              if (seen.has(k)) continue
              seen.add(k)
              picks.push({
                key: `${w.external.source}:${w.external.id}`,
                label: w.title,
                sublabel: workSub(w),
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, refType, castWork, onlyTypes])

  function addMany(list: CharacterResult[]) {
    onAdd(list.map((r) => ({ refType: 'figur' as const, label: r.name, sublabel: r.about, image: r.image })))
  }

  function addPick(p: Pick) {
    addItem(p.label, p.sublabel, p.workId ?? (p.work ? importWork(p.work) : undefined), p.image)
  }

  function addItem(label: string, sublabel?: string, workId?: string, image?: string) {
    onAdd([{ refType, workId, label, sublabel, image }])
    if (single) onClose()
  }

  // Lokale Treffer zuerst, externe ohne Dubletten dahinter
  const picks = useMemo(() => {
    if (castWork) {
      const nq = normTitle(query)
      return Array.isArray(cast)
        ? cast
            .filter((r) => !nq || normTitle(`${r.name} ${r.about ?? ''}`).includes(nq))
            .map((r): Pick => ({ key: `${r.source}:${r.sourceId}`, label: r.name, sublabel: r.about, image: r.image }))
        : []
    }
    const seen = new Set(localPicks.map((p) => normTitle(p.label)))
    return [...localPicks, ...remote.filter((p) => !seen.has(normTitle(p.label)))]
  }, [localPicks, remote, castWork, cast, query])
  const openFigures = castWork && Array.isArray(cast) ? cast.filter((r) => picks.some((p) => p.key === `${r.source}:${r.sourceId}`) && !has('figur', r.name, r.about, r.image)) : []

  const round = refType === 'figur' || refType === 'person'

  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="row" style={{ marginBottom: 12 }}>
        {(Object.keys(REF_LABEL) as CollectionRefType[]).map((t) => (
          <button
            key={t}
            className={`chip${refType === t ? ' on' : ''}`}
            onClick={() => {
              setRefType(t)
              setCastWork(null)
            }}
          >
            {REF_LABEL[t]}
          </button>
        ))}
      </div>
      {types?.length && refType === 'werk' ? (
        <div style={{ marginBottom: 12 }}>
          <button className={`chip sm${onlyTypes ? ' on' : ''}`} aria-pressed={onlyTypes} onClick={() => setOnlyTypes((v) => !v)}>
            {onlyTypes && <Icon name="check" size={11} />} Nur {types.map((t) => MEDIA_TYPE_LABEL[t]).join(', ')}
          </button>
        </div>
      ) : null}
      <div className="search-box" style={{ padding: '9px 13px' }}>
        <Icon name="search" size={17} />
        <input
          style={{ fontSize: 15 }}
          placeholder={
            castWork
              ? `In den Figuren aus „${castWork.title}“ suchen …`
              : refType === 'werk'
              ? 'Werk suchen – eigener Katalog und alle Quellen …'
              : refType === 'figur'
                ? 'Figur oder Werk, z. B. „Walter White“ oder „Breaking Bad“ …'
                : refType === 'person'
                  ? 'Person suchen (Schauspiel, Regie, Sprecher:in, Autor:in) …'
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
          ? 'Figuren aus Filmen, Serien, Spielen, Anime, Manga und Visual Novels – nach Namen oder alle eines Werks. Quellen: TVmaze, TMDB, IGDB, Wikidata, AniList, MyAnimeList, VNDB.'
          : refType === 'werk'
            ? 'Treffer aus deinem Katalog stehen oben; externe Treffer werden beim Hinzufügen übernommen.'
            : 'Fehlendes kannst du unten frei ergänzen.'}
      </p>

      {castWork && (
        <div className="row between" style={{ marginTop: 10, gap: 8 }}>
          <span className="row" style={{ gap: 8, minWidth: 0 }}>
            <button
              className="btn xs"
              onClick={() => {
                setCastWork(null)
                setQuery('')
              }}
            >
              ← Zurück
            </button>
            <strong style={{ overflowWrap: 'anywhere' }}>Figuren aus „{castWork.title}“</strong>
            {Array.isArray(cast) && <span className="faint">{cast.length}</span>}
          </span>
          {!single && openFigures.length > 25 && (
            <button className="btn xs" onClick={() => addMany(openFigures.slice(0, 20))} title="Die ersten 20 – Hauptfiguren stehen oben">
              <Icon name="plus" size={11} /> Wichtigste 20
            </button>
          )}
          {!single && openFigures.length > 1 && (
            <button
              className="btn xs"
              onClick={() => {
                if (openFigures.length > 25 && !window.confirm(`Wirklich alle ${openFigures.length} Figuren hinzufügen?`)) return
                addMany(openFigures)
              }}
            >
              <Icon name="plus" size={11} /> Alle {openFigures.length} hinzufügen
            </button>
          )}
        </div>
      )}

      <div className="stack" style={{ marginTop: 12, maxHeight: 360, overflowY: 'auto', gap: 6 }}>
        {castWork && cast === 'loading' && (
          <span className="row muted" style={{ gap: 8 }}>
            <span className="spinner" /> Figuren werden geladen …
          </span>
        )}
        {castWork && (cast === 'error' || (Array.isArray(cast) && !cast.length)) && (
          <p className="muted">
            {cast === 'error' ? 'Die Figuren konnten gerade nicht geladen werden.' : 'Zu diesem Werk sind keine Figuren hinterlegt – such die Figur direkt beim Namen.'}
          </p>
        )}
        {!castWork && castWorks.length > 0 && (
          <div className="figure-works">
            <span className="faint">{query.trim().length < 2 ? 'Alle Figuren aus einem deiner Werke:' : 'Alle Figuren aus:'}</span>
            <div className="figure-works-list">
              {castWorks.map((w) => (
                <button key={`${w.external.source}:${w.external.id}`} className="figure-work" onClick={() => openCast(w)}>
                  <Cover title={w.title} image={w.image} size="sm" />
                  <span style={{ minWidth: 0 }}>
                    <strong className="clamp-2">{w.title}</strong>
                    <span className="faint">{workSub(w)}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {picks.map((p) => {
          const exists = has(refType, p.label, p.sublabel, p.image)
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
                  {single ? 'Auswählen' : <><Icon name="plus" size={11} /> Hinzufügen</>}
                </button>
              )}
            </div>
          )
        })}
        {query.trim() && !castWork && (
          <button
            className="btn sm"
            onClick={() => {
              addItem(query.trim())
              setQuery('')
            }}
          >
            <Icon name="plus" size={13} /> „{query.trim()}“ frei als {REF_LABEL[refType]} {single ? 'eintragen' : 'hinzufügen'} (ohne Bild)
          </button>
        )}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn" onClick={onClose}>{single ? 'Abbrechen' : 'Fertig'}</button>
      </div>
    </Modal>
  )
}
