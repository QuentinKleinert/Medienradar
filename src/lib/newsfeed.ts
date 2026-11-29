// Persönlicher Newsfeed: RSS-Quellen über die Edge Function abrufen,
// mit den News-Abos abgleichen, Dubletten vermeiden.
// Die KI ist optional – ohne sie zeigt der Feed Überschrift, Teaser, Link.

import { invokeFunction } from './supabase'
import { useStore } from './store'
import type { NewsItem, NewsKind, NewsSub } from './types'
import { nowISO, uid } from './utils'

interface RawFeedItem {
  feedUrl: string
  feedTitle: string
  title: string
  link: string
  description: string
  pubDate: string | null
}

export interface FeedRefreshResult {
  fetched: number
  matched: number
  added: number
  errors: { url: string; error?: string }[]
  error?: string
  needsLogin?: boolean
}

// Grobe Einordnung über Schlüsselwörter (KI kann später verfeinern)
function guessKind(text: string): NewsKind {
  const t = text.toLowerCase()
  if (/verschoben|verschiebung|verzögert|delay|später als geplant/.test(t)) return 'verschiebung'
  if (/abgesetzt|eingestellt|gecancelt|cancel/.test(t)) return 'absage'
  if (/trailer|teaser|erste bilder|gameplay-video/.test(t)) return 'trailer'
  if (/release|termin|erscheint|startet am|starttermin|datum|ab dem/.test(t)) return 'termin'
  if (/staffel|fortsetzung|produktion|dreharbeiten|in arbeit|entwicklung/.test(t)) return 'produktion'
  return 'ankuendigung'
}

function isRumor(text: string): boolean {
  return /gerücht|leak|angeblich|insider|unbestätigt|rumor/i.test(text)
}

// Begriffe zählen nur als ganzes Wort (sonst trifft „86“ jede Jahreszahl).
// Gleichnamige Werke („Berserk of Gluttony“ ≠ „Berserk“) kann nur die
// KI-Prüfung aussortieren – siehe aiSummarizeNews.
function termMatches(haystack: string, term: string): boolean {
  const t = term.trim().toLowerCase()
  if (t.length < 2) return false
  const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}([^\\p{L}\\p{N}]|$)`, 'u').test(haystack)
}

function matchSub(item: RawFeedItem, subs: NewsSub[]): NewsSub | undefined {
  const hay = `${item.title} ${item.description}`.toLowerCase()
  return subs.find((s) => s.enabled && s.terms.some((term) => termMatches(hay, term)))
}

export async function refreshFeeds(): Promise<FeedRefreshResult> {
  const s = useStore.getState()
  const urls = s.feedSources.filter((f) => f.enabled).map((f) => f.url)
  if (urls.length === 0) {
    return { fetched: 0, matched: 0, added: 0, errors: [], error: 'Keine RSS-Quelle aktiv.' }
  }
  const { data, error, needsLogin } = await invokeFunction<{
    items: RawFeedItem[]
    errors: { url: string; error?: string }[]
  }>('feeds', { urls })
  if (error || !data) {
    return {
      fetched: 0,
      matched: 0,
      added: 0,
      errors: [],
      error: error ?? 'Abruf fehlgeschlagen',
      needsLogin,
    }
  }

  const now = nowISO()
  const news: NewsItem[] = []
  for (const item of data.items) {
    if (!item.link || !item.title) continue
    const sub = matchSub(item, s.newsSubs)
    if (!sub) continue
    const text = `${item.title} ${item.description}`
    news.push({
      id: uid('n_'),
      dedupeKey: `rss_${item.link}`,
      kind: guessKind(text),
      headline: item.title,
      summary: item.description || 'Kein Teaser im Feed – Details im verlinkten Artikel.',
      workIds: sub.workId ? [sub.workId] : [],
      sourceName: item.feedTitle,
      sourceUrl: item.link,
      reliability: isRumor(text) ? 'geruecht' : 'bericht',
      publishedAt: item.pubDate ?? now,
      checkedAt: now,
      whyInFeed: `Weil du „${sub.label}“ folgst.`,
      subId: sub.id,
      read: false,
      saved: false,
      hidden: false,
    })
  }
  const added = useStore.getState().addNews(news)
  useStore.getState().setLastFeedFetch(now)
  return {
    fetched: data.items.length,
    matched: news.length,
    added,
    errors: data.errors ?? [],
  }
}

// Abo für ein Werk anlegen (Titel + Alternativtitel als Suchbegriffe)
export function subForWork(workId: string): NewsSub | null {
  const w = useStore.getState().works[workId]
  if (!w) return null
  const terms = [w.title, ...(w.altTitles ?? []), w.seriesName ?? '']
    .map((t) => t.trim())
    .filter((t, i, a) => t.length >= 2 && a.indexOf(t) === i)
    // Zusätze wie „(Roman)“ entfernen
    .map((t) => t.replace(/\s*\([^)]*\)\s*$/, ''))
  return { id: uid('sub_'), label: w.title, workId, terms, enabled: true }
}
