// Dateien für den Import lesen: Text, Markdown, CSV, JSON, XML, HTML, ZIP, GZ,
// PDF, Word und Excel. Alles passiert im Browser – hochgeladen wird nichts.

import { gunzipSync, strFromU8, unzipSync } from 'fflate'

export interface Doc {
  name: string // Dateiname (in ZIPs mit Pfad)
  kind: 'csv' | 'json' | 'xml' | 'text'
  text: string
}

const MAX = 60 * 1024 * 1024

// Text mit richtiger Zeichenkodierung (Excel speichert CSV oft als Windows-1252)
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

const ext = (name: string) => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''

function htmlText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, style, head').forEach((n) => n.remove())
  // Tabellen als Zeilen mit Tabulator, Überschriften wie in Markdown
  doc.querySelectorAll('table').forEach((t) => {
    const rows = [...t.querySelectorAll('tr')].map((r) => [...r.querySelectorAll('th,td')].map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim()).join('\t'))
    t.replaceWith(doc.createTextNode(`\n${rows.join('\n')}\n`))
  })
  doc.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => h.replaceWith(doc.createTextNode(`\n## ${(h.textContent ?? '').trim()}\n`)))
  doc.querySelectorAll('li,p,div,br,summary').forEach((n) => n.append(doc.createTextNode('\n')))
  return doc.body.textContent ?? ''
}

// Word: Absätze, Überschriften und Tabellen aus document.xml
function docxText(xml: string): string {
  return xml
    .replace(/<w:pStyle w:val="(?:Heading|berschrift)\d"[^>]*\/>/g, '\u0001')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => `${p.includes('\u0001') ? '## ' : ''}${(p.match(/<w:t[^>]*>[^<]*<\/w:t>|\t/g) ?? []).map((t) => (t === '\t' ? t : t.replace(/<[^>]+>/g, ''))).join('')}\n`)
    .replace(/\n\t/g, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
}

// Excel: jedes Blatt als Tabelle (mit Tabulator)
function xlsxDocs(name: string, files: Record<string, Uint8Array>): Doc[] {
  const xml = (p: string) => (files[p] ? new DOMParser().parseFromString(strFromU8(files[p]!), 'text/xml') : null)
  const shared = [...(xml('xl/sharedStrings.xml')?.getElementsByTagName('si') ?? [])].map((si) =>
    [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join(''),
  )
  const col = (ref: string) => [...(ref.match(/^[A-Z]+/)?.[0] ?? 'A')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
  return Object.keys(files)
    .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/.test(p))
    .sort()
    .map((p) => {
      const rows = [...(xml(p)?.getElementsByTagName('row') ?? [])].map((r) => {
        const cells: string[] = []
        for (const c of r.getElementsByTagName('c')) {
          const v = c.getElementsByTagName('v')[0]?.textContent ?? [...c.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('')
          cells[col(c.getAttribute('r') ?? '')] = (c.getAttribute('t') === 's' ? shared[Number(v)] ?? '' : v).replace(/[\t\n]/g, ' ')
        }
        return Array.from(cells, (x) => x ?? '').join('\t')
      })
      return { name: `${name} ${p.match(/\d+/)![0]}`, kind: 'csv' as const, text: rows.join('\n') }
    })
    .filter((d) => d.text.trim())
}

// PDF: Zeilen anhand der Position zusammensetzen (Lücken = Tabulator)
async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false })
  const pdf = await task.promise
  const lines: string[] = []
  for (let i = 1; i <= Math.min(pdf.numPages, 300); i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    const rows: { y: number; h: number; items: { x: number; w: number; s: string }[] }[] = []
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue
      const [, , , , x, y] = it.transform as number[]
      const h = it.height || 10
      let row = rows.find((r) => Math.abs(r.y - y!) < Math.max(2, h * 0.4))
      if (!row) rows.push((row = { y: y!, h, items: [] }))
      row.h = Math.max(row.h, h)
      row.items.push({ x: x!, w: it.width, s: it.str })
    }
    rows.sort((a, b) => b.y - a.y)
    const body = [...rows.map((r) => r.h)].sort((a, b) => a - b)[Math.floor(rows.length / 2)] ?? 10
    let last: (typeof rows)[number] | null = null
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x)
      let line = ''
      let end = 0
      for (const it of r.items) {
        const gap = it.x - end
        line += line && gap > r.h * 2.2 ? `\t${it.s}` : line && gap > r.h * 0.15 && !line.endsWith(' ') ? ` ${it.s}` : it.s
        end = it.x + it.w
      }
      // Größere Schrift = Überschrift; großer Abstand = Absatz
      if (last && last.y - r.y > Math.max(last.h, r.h) * 2.2) lines.push('')
      lines.push(r.h > body * 1.25 ? `## ${line.trim()}` : line.trimEnd())
      last = r
    }
    lines.push('')
  }
  await task.destroy()
  return lines.join('\n')
}

async function readBytes(name: string, bytes: Uint8Array, depth = 0): Promise<Doc[]> {
  const e = ext(name)
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return readBytes(name.replace(/\.gz$/i, ''), gunzipSync(bytes), depth)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = unzipSync(bytes, { filter: (f) => f.originalSize < MAX && !f.name.startsWith('__MACOSX') })
    if (files['word/document.xml']) return [{ name, kind: 'text', text: docxText(strFromU8(files['word/document.xml'])) }]
    if (files['xl/workbook.xml']) return xlsxDocs(name, files)
    if (depth > 2) return []
    const out: Doc[] = []
    for (const [n, b] of Object.entries(files)) {
      if (!b.length || n.endsWith('/') || /\.(png|jpe?g|gif|webp|svg|mp4|css|js)$/i.test(n)) continue
      out.push(...(await readBytes(n, b, depth + 1)))
    }
    return out
  }
  if (e === 'pdf' || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44)) return [{ name, kind: 'text', text: await pdfText(bytes) }]
  const text = decode(bytes)
  if (/\u0000/.test(text.slice(0, 2000))) throw new Error(`„${name}“ ist kein lesbares Format.`)
  if (e === 'rtf' || text.startsWith('{\\rtf')) throw new Error('RTF wird nicht unterstützt – bitte den Text kopieren und einfügen oder als PDF/Word speichern.')
  if (e === 'html' || e === 'htm' || /^\s*<(!doctype html|html)/i.test(text)) return [{ name, kind: 'text', text: htmlText(text) }]
  if (e === 'json' || /^\s*[[{]/.test(text)) {
    try {
      JSON.parse(text)
      return [{ name, kind: 'json', text }]
    } catch {
      /* doch nur Text */
    }
  }
  if (e === 'xml' || /^\s*<\?xml/.test(text)) return [{ name, kind: 'xml', text }]
  if (e === 'csv' || e === 'tsv') return [{ name, kind: 'csv', text }]
  return [{ name, kind: 'text', text }]
}

export async function readFile(file: File): Promise<Doc[]> {
  if (file.size > MAX) throw new Error(`„${file.name}“ ist zu groß (höchstens 60 MB).`)
  if (/\.(pages|numbers|key)$/i.test(file.name)) throw new Error('Apple Pages/Numbers bitte zuerst als PDF, Word, Excel oder CSV exportieren.')
  return readBytes(file.name, new Uint8Array(await file.arrayBuffer()))
}
