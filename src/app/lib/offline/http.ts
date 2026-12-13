// What the app reads and writes when the network is gone.
import type { Rating } from '../../../shared/fsrs'
import type { JpCard, JpOverview } from '../../../shared/jp'
import type { NewJpCard } from '../jp/api'
import {
  createLocalCard,
  deleteLocalCard,
  DUE_KEY,
  ME_KEY,
  OVERVIEW_KEY,
  readDueCache,
  readVocabCache,
  reviewLocalCard,
  setLocalKnown,
  VOCAB_KEY,
} from './jp'
import { readCache, writeCache } from './store'

/** A failed fetch, or the browser knows it has no network. */
export function isOfflineProblem(problem: unknown): boolean {
  return !navigator.onLine || problem instanceof TypeError
}

/** Remembers the last good answer so the page can open without a network. */
export async function remember(path: string, data: unknown): Promise<void> {
  await writeCache(`GET ${path}`, data)
  if (path === '/jp/vocab') await writeCache(VOCAB_KEY, data)
  else if (path.startsWith('/jp/due')) await writeCache(DUE_KEY, (data as { items: JpCard[] }).items)
  else if (path === '/jp/overview') await writeCache(OVERVIEW_KEY, data)
  else if (path === '/me') await writeCache(ME_KEY, data)
}

/** The last saved answer for a GET, with the due list rebuilt from local changes. */
export async function readOffline<T>(path: string): Promise<T | undefined> {
  if (path.startsWith('/jp/due')) {
    const query = new URLSearchParams(path.split('?')[1] ?? '')
    const limit = Math.min(100, Math.max(1, Number(query.get('limit') ?? 40) || 40))
    const cards = (await readDueCache()).filter((card) => card.due <= Date.now())
    return { items: cards.slice(0, limit), due: cards.length } as T
  }
  if (path === '/jp/vocab') return (await readVocabCache()) as T
  if (path === '/jp/overview') {
    const overview = await readCache<JpOverview>(OVERVIEW_KEY)
    if (overview) return overview as T
    return { due: 0, cards: 0, learning: 0, knownWords: 0, reviewsToday: 0, retention: 0, days: [] } as T
  }
  if (path === '/me') return (await readCache<T>(ME_KEY)) as T | undefined
  return (await readCache<T>(`GET ${path}`)) as T | undefined
}

/** Queues one change and answers the way the server would. */
export async function writeOffline(path: string, method: string, json: unknown): Promise<unknown | undefined> {
  const review = /^\/jp\/cards\/([^/]+)\/reviews$/.exec(path)
  if (method === 'POST' && review) return reviewLocalCard(decodeURIComponent(review[1]), (json as { rating: Rating }).rating)
  if (method === 'POST' && path === '/jp/cards') return createLocalCard(json as NewJpCard)
  if (method === 'POST' && path === '/jp/known') {
    const body = json as { lemma: string; state: 'known' | 'ignored' | 'none' }
    return setLocalKnown(body.lemma, body.state)
  }
  const remove = /^\/jp\/cards\/([^/]+)$/.exec(path)
  if (method === 'DELETE' && remove) return deleteLocalCard(decodeURIComponent(remove[1]))
  return undefined
}
