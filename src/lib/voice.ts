// Spracheingabe für den KI-Assistenten: im Browser aufnehmen, auf dem Server in
// Text umwandeln (Whisper über Groq). Die Aufnahme wird nicht gespeichert.

import { supabase } from './supabase'

export const MAX_SECONDS = 300

const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']

export function canRecord(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
}

export interface Recording {
  stop: () => Promise<Blob>
  cancel: () => void
}

export function micErrorText(e: unknown): string {
  const n = (e as { name?: string })?.name
  if (n === 'NotAllowedError' || n === 'SecurityError')
    return 'Kein Zugriff aufs Mikrofon. Erlaube es in den Einstellungen deines Browsers für diese Seite und versuch es noch einmal.'
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError') return 'Es wurde kein Mikrofon gefunden.'
  if (n === 'NotReadableError') return 'Das Mikrofon wird gerade von einer anderen App benutzt.'
  return 'Die Aufnahme konnte nicht gestartet werden.'
}

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
  const mime = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t))
  const chunks: Blob[] = []
  const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 })
  const release = () => stream.getTracks().forEach((t) => t.stop())
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  rec.start(1000)
  return {
    stop: () =>
      new Promise((resolve) => {
        rec.onstop = () => {
          release()
          resolve(new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }))
        }
        if (rec.state === 'inactive') rec.onstop?.(new Event('stop'))
        else rec.stop()
      }),
    cancel: () => {
      rec.ondataavailable = null
      if (rec.state !== 'inactive') rec.stop()
      release()
    },
  }
}

// Bei Stille erfindet die Spracherkennung gern solche Sätze
const PHANTOM = /^(untertitel(ung)?.*|vielen dank( fürs zuschauen)?|danke( schön)?|bis zum nächsten mal|tschüss|copyright.*|amara\.org.*|\.+)[.! ]*$/i

export async function transcribe(blob: Blob): Promise<{ text?: string; error?: string; needsLogin?: boolean }> {
  if (blob.size < 1500) return { error: 'Die Aufnahme war zu kurz.' }
  const form = new FormData()
  form.append('file', blob, 'aufnahme')
  const { data, error } = await supabase.functions.invoke('speech', { body: form })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const body = (await ctx?.json?.().catch(() => null)) as { error?: string; needsLogin?: boolean } | null
    return { error: body?.error ?? 'Die Spracherkennung ist gerade nicht erreichbar.', needsLogin: body?.needsLogin }
  }
  const text = String((data as { text?: string } | null)?.text ?? '').trim()
  if (!text || PHANTOM.test(text)) return { error: 'Ich habe nichts verstanden – bitte noch einmal etwas näher am Mikrofon sprechen.' }
  return { text }
}
