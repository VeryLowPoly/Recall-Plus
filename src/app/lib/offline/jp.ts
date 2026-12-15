// Japanese study changes made on the device while offline. Each helper writes
// to the cached study data, so the pages show the change at once, and adds the
// same change to the queue for the next sync.
import { schedule, type Rating } from '../../../shared/fsrs'
import type { JpCard, JpVocab } from '../../../shared/jp'
import type { NewJpCard } from '../jp/api'
import { queueOp, readCache, writeCache } from './store'

export const DUE_KEY = 'jp:due'
export const VOCAB_KEY = 'jp:vocab'
export const OVERVIEW_KEY = 'jp:overview'
export const ME_KEY = 'me'
const CUSTOM_KEY = 'GET /jp/custom'

const local = (): string => `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export const isLocalCard = (id: string) => id.startsWith('local-')

export async function readDueCache(): Promise<JpCard[]> {
  return (await readCache<JpCard[]>(DUE_KEY)) ?? []
}

export async function readVocabCache(): Promise<JpVocab> {
  return (await readCache<JpVocab>(VOCAB_KEY)) ?? { known: [], ignored: [], cards: [] }
}

function setVocabCard(vocab: JpVocab, card: JpCard): JpVocab {
  const entry = { id: card.id, lemma: card.lemma, reading: card.reading, meaning: card.meaning, state: card.state, stability: card.stability, due: card.due }
  const cards = vocab.cards.filter((item) => item.id !== card.id)
  return { ...vocab, cards: [entry, ...cards] }
}

async function putInCustomCache(card: JpCard) {
  const cached = await readCache<{ items: JpCard[] }>(CUSTOM_KEY)
  if (!cached) return
  await writeCache(CUSTOM_KEY, { items: [card, ...cached.items.filter((item) => item.id !== card.id)] })
}

export async function createLocalCard(input: NewJpCard): Promise<{ card: JpCard; existed: boolean }> {
  const [due, vocab] = await Promise.all([readDueCache(), readVocabCache()])
  const now = Date.now()
  const known = vocab.cards.find((card) => card.lemma === input.lemma)
  const previous = known ? due.find((card) => card.id === known.id) : undefined

  if (previous) {
    // The word already has a card: keep its schedule and update the text.
    const custom = previous.custom || Boolean(input.custom)
    const card: JpCard = {
      ...previous,
      reading: custom && !input.reading ? previous.reading : input.reading,
      meaning: input.meaning,
      pos: custom && input.pos.length === 0 ? previous.pos : input.pos,
      word: input.word,
      sentence: input.sentence,
      sourceTitle: input.sourceTitle || null,
      sourceId: input.sourceId || null,
      pitch: custom && input.pitch.length === 0 ? (previous.pitch ?? []) : input.pitch,
      custom,
    }
    await writeCache(DUE_KEY, due.map((item) => (item.id === card.id ? card : item)))
    await writeCache(VOCAB_KEY, setVocabCard(vocab, card))
    if (card.custom) await putInCustomCache(card)
    await queueOp({ kind: 'card', body: input, cardId: card.id, at: now })
    return { card, existed: true }
  }

  const card: JpCard = {
    id: known?.id ?? local(),
    lemma: input.lemma,
    reading: input.reading,
    meaning: input.meaning,
    pos: input.pos,
    word: input.word,
    sentence: input.sentence,
    sourceTitle: input.sourceTitle || null,
    sourceId: input.sourceId || null,
    pitch: input.pitch,
    custom: Boolean(input.custom),
    hasImage: false,
    hasAudio: false,
    state: 0,
    due: now,
    stability: 0,
    difficulty: 0,
    reps: 0,
    lapses: 0,
    lastReview: null,
    createdAt: now,
  }
  await writeCache(DUE_KEY, [card, ...due])
  await writeCache(VOCAB_KEY, setVocabCard(vocab, card))
  if (card.custom) await putInCustomCache(card)
  await queueOp({ kind: 'card', body: input, cardId: card.id, at: now })
  return { card, existed: false }
}

export async function reviewLocalCard(id: string, rating: Rating): Promise<{ card: JpCard; intervalDays: number }> {
  const [due, vocab] = await Promise.all([readDueCache(), readVocabCache()])
  const card = due.find((item) => item.id === id)
  if (!card) throw new Error('This card is not on the device yet. Reconnect, then try again.')
  const next = schedule(card, rating, Date.now())
  const graded: JpCard = {
    ...card,
    state: next.state,
    stability: next.stability,
    difficulty: next.difficulty,
    due: next.due,
    reps: next.reps,
    lapses: next.lapses,
    lastReview: next.lastReview,
  }
  await writeCache(DUE_KEY, due.map((item) => (item.id === id ? graded : item)))
  await writeCache(VOCAB_KEY, setVocabCard(vocab, graded))
  await queueOp({ kind: 'review', cardId: id, body: { rating }, at: Date.now() })
  return { card: graded, intervalDays: next.intervalDays }
}

export async function setLocalKnown(lemma: string, state: 'known' | 'ignored' | 'none'): Promise<{ ok: true; state: string | null }> {
  const vocab = await readVocabCache()
  const known = new Set(vocab.known.filter((word) => word !== lemma))
  const ignored = new Set(vocab.ignored.filter((word) => word !== lemma))
  if (state === 'known') known.add(lemma)
  if (state === 'ignored') ignored.add(lemma)
  await writeCache(VOCAB_KEY, { ...vocab, known: [...known], ignored: [...ignored] })
  await queueOp({ kind: 'known', body: { lemma, state }, at: Date.now() })
  return { ok: true, state: state === 'none' ? null : state }
}

export async function deleteLocalCard(id: string): Promise<{ ok: true }> {
  const [due, vocab, custom] = await Promise.all([readDueCache(), readVocabCache(), readCache<{ items: JpCard[] }>(CUSTOM_KEY)])
  await writeCache(DUE_KEY, due.filter((card) => card.id !== id))
  await writeCache(VOCAB_KEY, { ...vocab, cards: vocab.cards.filter((card) => card.id !== id) })
  if (custom) await writeCache(CUSTOM_KEY, { items: custom.items.filter((card) => card.id !== id) })
  await queueOp({ kind: 'delete', cardId: id, at: Date.now() })
  return { ok: true }
}
