// Sicherungen in diesem Browser (IndexedDB – localStorage wäre zu klein):
// Bevor ein Stand ersetzt wird (anderes Konto, Konto-Stand laden, Konflikt),
// bleibt der bisherige hier liegen und lässt sich zurückholen.

export interface BackupMeta {
  id: string
  at: string
  userId?: string // Konto, zu dem die Daten gehörten (fehlt = Gast)
  reason: string
  works: number
  unsaved?: boolean // enthielt Änderungen, die nicht im Konto lagen
}

interface BackupRow extends BackupMeta {
  json: string
}

const KEEP = 8

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('medienradar-sicherungen', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('s', { keyPath: 'id' })
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('s', mode)
      const req = fn(tx.objectStore('s'))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

async function rows(): Promise<BackupRow[]> {
  const all = await run<BackupRow[]>('readonly', (s) => s.getAll() as IDBRequest<BackupRow[]>)
  return all.sort((a, b) => b.at.localeCompare(a.at))
}

export async function saveBackup(json: string, userId: string | undefined, reason: string, unsaved?: boolean): Promise<boolean> {
  try {
    const data = JSON.parse(json) as { entries?: Record<string, { parentWorkId?: string }> }
    const row: BackupRow = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: new Date().toISOString(),
      userId,
      reason,
      unsaved: unsaved || undefined,
      works: Object.values(data.entries ?? {}).filter((e) => !e.parentWorkId).length,
      json,
    }
    await run('readwrite', (s) => s.put(row))
    for (const old of (await rows()).slice(KEEP)) await run('readwrite', (s) => s.delete(old.id))
    return true
  } catch {
    return false
  }
}

// Nur eigene Sicherungen zeigen: die des angemeldeten (bzw. zuletzt
// angemeldeten) Kontos und die aus der Gastnutzung
export async function listBackups(userId: string | undefined): Promise<BackupMeta[]> {
  try {
    return (await rows())
      .filter((r) => !r.userId || r.userId === userId)
      .map(({ json: _, ...meta }) => meta)
  } catch {
    return []
  }
}

export async function readBackup(id: string): Promise<string | null> {
  try {
    return (await run<BackupRow | undefined>('readonly', (s) => s.get(id) as IDBRequest<BackupRow | undefined>))?.json ?? null
  } catch {
    return null
  }
}

export async function deleteBackup(id: string): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(id))
  } catch {
    /* ignorieren */
  }
}

// Beim Abmelden: nichts von diesem Konto (und aus der Gastnutzung) liegen lassen
export async function deleteBackupsOf(userId: string | undefined): Promise<void> {
  for (const b of await listBackups(userId)) await deleteBackup(b.id)
}
