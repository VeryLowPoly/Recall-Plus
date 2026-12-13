// Word colours in the reader: known, learning, unknown.
import type { JpVocab } from '../../../shared/jp'
import type { JpToken } from './tokenize'

/** A card this strong counts as known even before a manual mark. */
export const GRADUATED_STABILITY = 21

export type WordState = 'known' | 'learning' | 'unknown' | 'ignored' | 'plain'

export interface VocabIndex {
  known: Set<string>
  ignored: Set<string>
  cards: Map<string, { stability: number; due: number }>
}

export function indexVocab(vocab?: JpVocab): VocabIndex {
  const known = new Set(vocab?.known ?? [])
  const ignored = new Set(vocab?.ignored ?? [])
  const cards = new Map<string, { stability: number; due: number }>()
  for (const card of vocab?.cards ?? []) {
    cards.set(card.lemma, { stability: card.stability, due: card.due })
    if (card.stability >= GRADUATED_STABILITY) known.add(card.lemma)
  }
  return { known, ignored, cards }
}

export function wordState(token: JpToken, index: VocabIndex): WordState {
  if (!token.content) return 'plain'
  if (index.known.has(token.lemma)) return 'known'
  if (index.cards.has(token.lemma)) return 'learning'
  if (index.ignored.has(token.lemma)) return 'ignored'
  return 'unknown'
}

/** Share of the content words in a text that the learner already knows. */
export function knownShare(sentences: JpToken[][], index: VocabIndex): { known: number; total: number; percent: number } {
  let known = 0
  let total = 0
  for (const sentence of sentences) {
    for (const token of sentence) {
      if (!token.content || index.ignored.has(token.lemma)) continue
      total++
      if (index.known.has(token.lemma)) known++
    }
  }
  return { known, total, percent: total ? Math.round((known / total) * 100) : 0 }
}

/** Plain English labels for the JMdict part-of-speech tags. */
export function posLabels(tags: string[] | undefined, fallback = ''): string[] {
  const labels = new Set<string>()
  for (const tag of tags ?? []) {
    const label = POS_LABELS[tag] ?? (tag.startsWith('v5') ? 'godan verb' : tag.startsWith('vs') ? 'noun + する verb' : '')
    if (label) labels.add(label)
  }
  if (labels.size === 0 && fallback) labels.add(POS_FALLBACK[fallback] ?? fallback)
  return [...labels].slice(0, 2)
}

const POS_LABELS: Record<string, string> = {
  n: 'noun',
  'n-adv': 'adverb',
  'n-suf': 'suffix',
  'n-pref': 'prefix',
  'n-t': 'noun',
  pn: 'pronoun',
  num: 'number',
  ctr: 'counter',
  v1: 'ichidan verb',
  'v1-s': 'ichidan verb',
  v2: 'old verb',
  v4: 'old verb',
  'v5u': 'godan verb',
  'v5k': 'godan verb',
  'v5g': 'godan verb',
  'v5s': 'godan verb',
  'v5t': 'godan verb',
  'v5n': 'godan verb',
  'v5b': 'godan verb',
  'v5m': 'godan verb',
  'v5r': 'godan verb',
  'v5-w': 'godan verb',
  'adj-i': 'i-adjective',
  'adj-ix': 'i-adjective',
  'adj-na': 'na-adjective',
  'adj-no': 'adjectival noun',
  adv: 'adverb',
  'adv-to': 'adverb',
  prt: 'particle',
  conj: 'conjunction',
  int: 'interjection',
  exp: 'expression',
  suf: 'suffix',
  pref: 'prefix',
  aux: 'auxiliary',
  auxv: 'auxiliary verb',
  vt: 'transitive',
  vi: 'intransitive',
}

const POS_FALLBACK: Record<string, string> = {
  名詞: 'noun',
  動詞: 'verb',
  形容詞: 'i-adjective',
  形容動詞: 'na-adjective',
  副詞: 'adverb',
  助詞: 'particle',
  接続詞: 'conjunction',
  感動詞: 'interjection',
  連体詞: 'adjectival',
  接頭詞: 'prefix',
  フィラー: 'filler',
}
