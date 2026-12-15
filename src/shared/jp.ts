// Types shared by the Worker and the app for the Japanese immersion loop.
import type { FsrsState } from './fsrs'

export type JpSourceKind = 'text' | 'srt' | 'vtt'

export interface JpSourceSummary {
  id: string
  title: string
  kind: JpSourceKind
  characters: number
  createdAt: number
}

export interface JpSource extends JpSourceSummary {
  text: string
}

export interface JpCard {
  id: string
  /** Dictionary form, e.g. 食べる. */
  lemma: string
  reading: string
  meaning: string
  pos: string[]
  /** The form that was clicked in the sentence, e.g. 食べた. */
  word: string
  sentence: string
  sourceTitle: string | null
  sourceId: string | null
  pitch: number[] | null
  /** True for a card written in the Create tab. */
  custom: boolean
  /** Uploaded media that shows on the back of the card. */
  hasImage: boolean
  hasAudio: boolean
  state: FsrsState
  due: number
  stability: number
  difficulty: number
  reps: number
  lapses: number
  lastReview: number | null
  createdAt: number
}

export interface JpVocabCard {
  id: string
  lemma: string
  reading: string
  meaning: string
  state: FsrsState
  stability: number
  due: number
}

export interface JpVocab {
  known: string[]
  ignored: string[]
  cards: JpVocabCard[]
}

export interface JpDay {
  date: string
  reviews: number
  correct: number
}

export interface JpOverview {
  due: number
  cards: number
  learning: number
  knownWords: number
  reviewsToday: number
  /** Percent of reviews remembered in the last 30 days. */
  retention: number
  days: JpDay[]
}
