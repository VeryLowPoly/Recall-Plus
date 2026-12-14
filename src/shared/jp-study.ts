// The frequency-ordered study deck (built by scripts/build-jp-study.mjs) and
// the rule that picks the next cards for a learner.

export interface JpStudyExample {
  /** The sentence, e.g. 私は学生です。 */
  t: string
  /** The target word as it appears in the sentence, e.g. 学生. */
  w: string
  /** The other study-deck words in the sentence. */
  l: string[]
  /** English translation of the sentence, when Tatoeba has one. */
  tr?: string
}

export interface JpStudyWord {
  /** Dictionary form, e.g. 学生. */
  k: string
  reading: string
  pos: string[]
  meaning: string
  examples: JpStudyExample[]
}

export interface JpStudyPick {
  word: JpStudyWord
  example: JpStudyExample | null
  /** Study words in the example that are new, the target word included. */
  newWords: number
}

export interface JpStudyRequest {
  list: JpStudyWord[]
  /** Words the learner knows: marked known, or a card that graduated. */
  known: Set<string>
  /** Words the learner asked to ignore. */
  ignored: Set<string>
  /** Words that already have a card. */
  existing: Set<string>
  limit: number
}

/** One entry of public/dict/study.json, in the compact form the file uses. */
export interface JpStudyRecord {
  k: string
  r: string
  p: string[]
  m: string
  e: JpStudyExample[]
}

/** Turns the shipped records into the shape the picker uses. */
export function studyWords(records: JpStudyRecord[]): JpStudyWord[] {
  return records.map((record) => ({ k: record.k, reading: record.r, pos: record.p, meaning: record.m, examples: record.e }))
}

/**
 * The next cards, in frequency order. Each card gets the sentence with the
 * fewest study words the learner does not know, so a new card is usually the
 * only new word in its sentence.
 */
export function pickStudyWords({ list, known, ignored, existing, limit }: JpStudyRequest): JpStudyPick[] {
  const deck = new Set(list.map((word) => word.k))
  const picks: JpStudyPick[] = []
  for (const word of list) {
    if (picks.length >= limit) break
    if (known.has(word.k) || ignored.has(word.k) || existing.has(word.k)) continue
    let best: JpStudyExample | null = null
    let fewest = Number.POSITIVE_INFINITY
    for (const example of word.examples) {
      const unknown = example.l.filter((lemma) => deck.has(lemma) && !known.has(lemma) && !ignored.has(lemma) && !existing.has(lemma)).length
      if (unknown < fewest) {
        fewest = unknown
        best = example
      }
    }
    picks.push({ word, example: best, newWords: best ? fewest + 1 : 1 })
  }
  return picks
}
