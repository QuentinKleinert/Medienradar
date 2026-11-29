// Speicher im Browser: localStorage fasst je nach Gerät nur etwa 2,5–5 Millionen
// Zeichen. Große Bibliotheken (z. B. nach einem Import) werden deshalb gepackt
// abgelegt; kleine bleiben lesbar wie bisher. Ist trotzdem kein Platz mehr, geht
// nichts verloren, was schon geladen ist – es gibt einen Hinweis.

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import type { StateStorage } from 'zustand/middleware'

const PACK_FROM = 1_500_000
const MARK = 'z1:'

export function pack(text: string): string {
  if (text.length < PACK_FROM) return text
  const bin = deflateSync(strToU8(text), { level: 3 })
  // 15 Bit je Zeichen (ohne Ersatzzeichen-Bereich) – halb so lang wie base64
  const chars = new Uint16Array(Math.ceil((bin.length * 8) / 15))
  let acc = 0
  let bits = 0
  let n = 0
  for (const b of bin) {
    acc = (acc << 8) | b
    bits += 8
    if (bits >= 15) {
      bits -= 15
      chars[n++] = ((acc >> bits) & 0x7fff) + 32
      acc &= (1 << bits) - 1
    }
  }
  if (bits) chars[n++] = ((acc << (15 - bits)) & 0x7fff) + 32
  let out = `${MARK}${bin.length}:`
  for (let k = 0; k < n; k += 8192) out += String.fromCharCode(...chars.subarray(k, Math.min(n, k + 8192)))
  return out
}

export function unpack(value: string): string {
  if (!value.startsWith(MARK)) return value
  const at = value.indexOf(':', MARK.length)
  const bin = new Uint8Array(Number(value.slice(MARK.length, at)))
  let acc = 0
  let bits = 0
  let n = 0
  for (let k = at + 1; k < value.length && n < bin.length; k++) {
    acc = (acc << 15) | (value.charCodeAt(k) - 32)
    bits += 15
    while (bits >= 8 && n < bin.length) {
      bits -= 8
      bin[n++] = (acc >> bits) & 0xff
    }
    acc &= (1 << bits) - 1
  }
  return strFromU8(inflateSync(bin))
}

// Beim Eintragen vieler Werke hintereinander nur einmal speichern
let held = 0
let waiting: { name: string; value: string } | null = null
let onFull: (() => void) | null = null
export const onStorageFull = (fn: () => void) => {
  onFull = fn
}

function write(name: string, value: string) {
  try {
    localStorage.setItem(name, pack(value))
  } catch {
    onFull?.()
  }
}

export const holdSaving = () => {
  held++
}
export function releaseSaving() {
  held = Math.max(0, held - 1)
  if (!held && waiting) {
    const w = waiting
    waiting = null
    write(w.name, w.value)
  }
}
export const isHolding = () => held > 0

export const packedStorage: StateStorage = {
  getItem: (name) => {
    const v = localStorage.getItem(name)
    return v === null ? null : unpack(v)
  },
  setItem: (name, value) => {
    if (held) waiting = { name, value }
    else write(name, value)
  },
  removeItem: (name) => localStorage.removeItem(name),
}
