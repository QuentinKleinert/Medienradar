// Titel wählen: deutscher oder englischer Titel (TMDB), weitere bekannte
// Titel (z. B. Romaji bei Anime) oder ein eigener. Steht unter der Überschrift
// der Werkseite.

import { useEffect, useState } from 'react'
import { useStore, useToasts } from '../lib/store'
import { chooseTitle, ensureTitles } from '../lib/titles'
import type { Work } from '../lib/types'
import { normTitle, safePrompt, titleOptions, tmdbTitleKey } from '../lib/utils'
import { Icon } from './ui'

export default function TitlePicker({ work }: { work: Work }) {
  const push = useToasts((s) => s.push)
  const titleLang = useStore((s) => s.profile.titleLang ?? 'de')
  const [loading, setLoading] = useState(false)

  // Deutschen/englischen Titel einmalig bei TMDB nachschlagen
  useEffect(() => {
    if (!tmdbTitleKey(work) || work.titlesChecked) return
    let cancelled = false
    setLoading(true)
    ensureTitles([work.id])
      .catch(() => {
        /* ohne Vorschläge – eigener Titel geht trotzdem */
      })
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work.id])

  const options = titleOptions(work)

  function pick(t: string) {
    if (normTitle(t) === normTitle(work.title)) return
    chooseTitle(work.id, t)
    push(`Titel geändert: „${t}“`, true)
  }

  function custom() {
    const t = safePrompt('Eigener Titel', work.title)
    if (t?.trim() && t.trim() !== work.title) pick(t.trim())
  }

  return (
    <div className="title-picker">
      {options.length > 1 && (
        <>
          <span className="faint">Titel:</span>
          {options.map((o) => {
            const on = normTitle(o.title) === normTitle(work.title)
            return (
              <button
                key={o.title}
                className={`chip sm${on ? ' on' : ''}`}
                onClick={() => pick(o.title)}
                aria-pressed={on}
                title={on ? 'Wird gerade angezeigt' : 'Diesen Titel anzeigen'}
              >
                {o.lang && <span className="lang-tag">{o.lang}</span>}
                {o.title}
              </button>
            )
          })}
        </>
      )}
      {loading && options.length < 2 && (
        <span className="row faint" style={{ gap: 6 }}>
          <span className="spinner" /> Sucht den englischen Titel …
        </span>
      )}
      <button className="chip sm ghost-chip" onClick={custom} title="Eigenen Titel eingeben">
        <Icon name="pencil" size={11} /> {options.length > 1 ? 'Eigener' : 'Titel ändern'}
      </button>
      {work.titleChosen && (
        <span className="faint" title="Bleibt auch, wenn du die Sprache in den Einstellungen umstellst">
          · selbst gewählt
        </span>
      )}
      {!work.titleChosen && options.some((o) => o.lang) && (
        <span className="faint" title="Einstellungen → Titel & Anzeige">
          · automatisch ({titleLang === 'en' ? 'Englisch' : 'Deutsch'})
        </span>
      )}
    </div>
  )
}
