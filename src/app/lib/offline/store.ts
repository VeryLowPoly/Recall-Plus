// On-device storage for offline study: a cache of the last server answers and
// a queue of changes that still have to reach the server. IndexedDB keeps the
// data when the tab is closed. If the browser refuses IndexedDB, every helper
// turns into a no-op and the app works online only.

const DB_NAME = 'recall-offline'
const DB_VERSION = 1

export type OutboxKind = 'card' | 'review' | 'known' | 'delete'

export interface OutboxOp {
  id?: number
  kind: OutboxKind
  at: number
  /** The request body, for card, review and known changes. */
  body?: unknown
  /** The card the change belongs to. A local card id starts with "local-". */
  cardId?: string
}

let opening: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (opening) return opening
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains('cache')) database.createObjectStore('cache', { keyPath: 'key' })
      if (!database.objectStoreNames.contains('outbox')) database.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).catch((problem: unknown) => {
    opening = null
    throw problem
  })
  return opening
}

function ask<T>(name: 'cache' | 'outbox', mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (database) =>
      new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(name, mode)
        const request = run(transaction.objectStore(name))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      }),
  )
}

export async function readCache<T>(key: string): Promise<T | undefined> {
  try {
    const row = await ask<{ key: string; value: T } | undefined>('cache', 'readonly', (store) => store.get(key))
    return row?.value
  } catch {
    return undefined
  }
}

export async function writeCache<T>(key: string, value: T): Promise<void> {
  try {
    await ask('cache', 'readwrite', (store) => store.put({ key, value }))
  } catch {
    /* storage is full or blocked: stay online only */
  }
}

export async function queueOp(op: Omit<OutboxOp, 'id'>): Promise<void> {
  try {
    await ask('outbox', 'readwrite', (store) => store.add(op))
  } catch {
    /* nothing we can do without storage */
  }
  notifyOfflineChange()
}

export async function readOutbox(): Promise<OutboxOp[]> {
  try {
    const rows = await ask<OutboxOp[]>('outbox', 'readonly', (store) => store.getAll())
    return rows.sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
  } catch {
    return []
  }
}

export async function removeOp(id?: number): Promise<void> {
  if (id === undefined) return
  try {
    await ask('outbox', 'readwrite', (store) => store.delete(id))
  } catch {
    /* ignore */
  }
  notifyOfflineChange()
}

export async function outboxCount(): Promise<number> {
  try {
    return await ask<number>('outbox', 'readonly', (store) => store.count())
  } catch {
    return 0
  }
}

const listeners = new Set<() => void>()

/** Runs a listener whenever the queue changes, so the badge stays fresh. */
export function subscribeOffline(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function notifyOfflineChange(): void {
  for (const listener of listeners) listener()
}
