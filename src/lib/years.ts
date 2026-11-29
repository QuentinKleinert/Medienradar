// Filter nach Erscheinungsjahr für Suche und Stöbern: ein einzelnes Jahr
// („2015“), ein Bereich („2010–2019“) oder offen („ab 2020“, „bis 1979“).

export interface YearRange {
  from?: number
  to?: number
}

export const YEAR_MIN = 1870
export const YEAR_MAX = new Date().getFullYear() + 5

export const isYear = (n: number | undefined): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= YEAR_MIN && n <= YEAR_MAX

export const hasRange = (r: YearRange | undefined): r is YearRange => !!r && (isYear(r.from) || isYear(r.to))

// Passt das Jahr? Ohne Filter passt alles, ohne Jahresangabe nichts
export function yearFits(year: number | undefined, r: YearRange | undefined): boolean {
  if (!hasRange(r)) return true
  if (!year) return false
  if (isYear(r.from) && year < r.from) return false
  if (isYear(r.to) && year > r.to) return false
  return true
}

// Mindestens ein Jahr der Liste passt (Filmreihe, Buchreihe …)
export const anyYearFits = (years: (number | undefined)[], r: YearRange | undefined) =>
  !hasRange(r) || years.some((y) => yearFits(y, r))

// „2015“, „2010–2019“, „ab 2020“, „bis 1979“
export function rangeLabel(r: YearRange | undefined): string {
  if (!hasRange(r)) return ''
  const a = isYear(r.from) ? r.from : undefined
  const b = isYear(r.to) ? r.to : undefined
  if (a && b) return a === b ? String(a) : `${a}–${b}`
  return a ? `ab ${a}` : `bis ${b}`
}

// „aus 2015“, „aus 2010–2019“, „ab 2020“, „bis 1979“ – für Überschriften
export function rangePhrase(r: YearRange | undefined): string {
  const l = rangeLabel(r)
  return !l ? '' : l.startsWith('ab') || l.startsWith('bis') ? l : `aus ${l}`
}

// Für die Adresse (?jahr=2010-2019) und Zwischenspeicher
export function rangeKey(r: YearRange | undefined): string {
  if (!hasRange(r)) return ''
  const a = isYear(r.from) ? r.from : ''
  const b = isYear(r.to) ? r.to : ''
  return a && a === b ? String(a) : `${a}-${b}`
}

export function parseRange(s: string | null | undefined): YearRange {
  if (!s) return {}
  const m = s.trim().match(/^(\d{4})?(?:(-)(\d{4})?)?$/)
  if (!m) return {}
  const a = m[1] ? Number(m[1]) : undefined
  const b = m[2] ? (m[3] ? Number(m[3]) : undefined) : a
  const r: YearRange = { from: isYear(a) ? a : undefined, to: isYear(b) ? b : undefined }
  // Vertauscht eingegeben → richtig herum
  if (r.from && r.to && r.from > r.to) return { from: r.to, to: r.from }
  return r
}

export const sameRange = (a: YearRange | undefined, b: YearRange | undefined) => rangeKey(a) === rangeKey(b)

// Schnellauswahl
export function yearPresets(): { label: string; range: YearRange }[] {
  const y = new Date().getFullYear()
  const decade = Math.floor(y / 10) * 10
  return [
    { label: String(y), range: { from: y, to: y } },
    { label: String(y - 1), range: { from: y - 1, to: y - 1 } },
    { label: `${decade}er`, range: { from: decade, to: decade + 9 } },
    { label: `${decade - 10}er`, range: { from: decade - 10, to: decade - 1 } },
    { label: `${decade - 20}er`, range: { from: decade - 20, to: decade - 11 } },
    { label: '90er', range: { from: 1990, to: 1999 } },
    { label: '80er', range: { from: 1980, to: 1989 } },
    { label: 'Älter', range: { to: 1979 } },
  ]
}
