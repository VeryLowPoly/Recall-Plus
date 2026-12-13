// Sends queued study changes to the server, oldest first. A card that was made
// offline gets a real id here, and the reviews queued for it follow that id.
import type { JpCard } from '../../../shared/jp'
import { ApiError } from '../api'
import { GUEST_HEADER, guestKey } from '../guest'
import { isLocalCard } from './jp'
import { notifyOfflineChange, readOutbox, removeOp } from './store'

async function send<T>(path: string, method: string, body?: unknown): Promise<T> {
  const guest = guestKey()
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      ...(guest ? { [GUEST_HEADER]: guest } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    let message = response.statusText
    try {
      const parsed = (await response.json()) as { error?: string; message?: string }
      message = parsed.message ?? parsed.error ?? message
    } catch {
      /* no body */
    }
    throw new ApiError(response.status, message)
  }
  return (await response.json()) as T
}

let running: Promise<number> | null = null

/** Sends the queue. Returns how many changes reached the server. */
export function flushOffline(): Promise<number> {
  if (running) return running
  running = run().finally(() => {
    running = null
  })
  return running
}

async function run(): Promise<number> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0
  const ops = await readOutbox()
  if (ops.length === 0) return 0

  const renamed = new Map<string, string>()
  let sent = 0
  for (const op of ops) {
    let delivered = true
    try {
      if (op.kind === 'card') {
        const result = await send<{ card: JpCard }>('/jp/cards', 'POST', op.body)
        if (op.cardId) renamed.set(op.cardId, result.card.id)
      } else if (op.kind === 'review') {
        const id = op.cardId ? (renamed.get(op.cardId) ?? op.cardId) : ''
        if (!id || isLocalCard(id)) delivered = false
        else await send(`/jp/cards/${id}/reviews`, 'POST', op.body)
      } else if (op.kind === 'known') {
        await send('/jp/known', 'POST', op.body)
      } else if (op.kind === 'delete') {
        const id = op.cardId ? (renamed.get(op.cardId) ?? op.cardId) : ''
        if (!id || isLocalCard(id)) delivered = false
        else await send(`/jp/cards/${id}`, 'DELETE')
      }
    } catch (problem) {
      const refused = problem instanceof ApiError && problem.status >= 400 && problem.status < 500
      // The server will not take it (the card is gone, say): drop it. A network
      // problem stops the run and the queue is tried again later.
      if (!refused) break
    }
    await removeOp(op.id)
    if (delivered) sent++
  }
  notifyOfflineChange()
  return sent
}
