// FSRS-5 scheduler. The algorithm and the default weights come from the
// open-source (MIT) Free Spaced Repetition Scheduler project. This is a
// dependency-free port with no personal optimisation yet, so it runs in the
// Worker, in tests and in the browser.
export type Rating = 1 | 2 | 3 | 4
/** 0 new, 1 learning, 2 review, 3 relearning. */
export type FsrsState = 0 | 1 | 2 | 3

export const DAY = 86_400_000
export const MINUTE = 60_000
export const RATINGS: Rating[] = [1, 2, 3, 4]
export const RATING_LABELS: Record<Rating, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' }

// FSRS-5 default parameters.
const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315,
  2.9898, 0.51655, 0.6621,
]
const FACTOR = 19 / 81
const DECAY = -0.5
export const DESIRED_RETENTION = 0.9
const MAX_DAYS = 36_500
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export interface FsrsCard {
  state: FsrsState
  stability: number
  difficulty: number
  due: number
  reps: number
  lapses: number
  lastReview: number | null
}

export interface Scheduled extends FsrsCard {
  /** Days until the next review. Again is 10 minutes. */
  intervalDays: number
  /** Chance the learner still remembers the word at review time. */
  retrievability: number | null
}

/** Chance of recall after `elapsedDays`, for a card of this stability. */
export function retrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0
  return Math.pow(1 + FACTOR * (Math.max(0, elapsedDays) / stability), DECAY)
}

/** Interval in whole days for a stability and a desired retention. */
export function intervalDays(stability: number, retention = DESIRED_RETENTION): number {
  const days = (stability / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1)
  return clamp(Math.round(days), 1, MAX_DAYS)
}

function initStability(rating: Rating): number {
  return Math.max(0.1, W[rating - 1])
}

function initDifficulty(rating: Rating): number {
  return clamp(W[4] - Math.exp(W[5] * (rating - 1)) + 1, 1, 10)
}

function nextDifficulty(difficulty: number, rating: Rating): number {
  const delta = -W[6] * (rating - 3)
  const damped = difficulty + (delta * (10 - difficulty)) / 9
  // Mean reversion towards the difficulty of an Easy first answer.
  return clamp(W[7] * initDifficulty(4) + (1 - W[7]) * damped, 1, 10)
}

function successStability(difficulty: number, stability: number, recall: number, rating: Rating): number {
  const hardPenalty = rating === 2 ? W[15] : 1
  const easyBonus = rating === 4 ? W[16] : 1
  const next =
    stability *
    (1 +
      Math.exp(W[8]) *
        (11 - difficulty) *
        Math.pow(stability, -W[9]) *
        (Math.exp(W[10] * (1 - recall)) - 1) *
        hardPenalty *
        easyBonus)
  return clamp(next, 0.1, MAX_DAYS)
}

function forgetStability(difficulty: number, stability: number, recall: number): number {
  const next = W[11] * Math.pow(difficulty, -W[12]) * (Math.pow(stability + 1, W[13]) - 1) * Math.exp(W[14] * (1 - recall))
  return clamp(next, 0.1, MAX_DAYS)
}

function shortTermStability(stability: number, rating: Rating): number {
  return clamp(stability * Math.exp(W[17] * (rating - 3 + W[18])), 0.1, MAX_DAYS)
}

/**
 * Grade a card. `Again` brings the card back in 10 minutes; the other grades
 * use the FSRS interval, with at least one day.
 */
export function schedule(card: FsrsCard, rating: Rating, now = Date.now()): Scheduled {
  const elapsedDays = card.lastReview === null ? 0 : Math.max(0, (now - card.lastReview) / DAY)
  const isNew = card.state === 0 || card.lastReview === null
  let stability = isNew ? initStability(rating) : Math.max(0.1, card.stability)
  let difficulty = isNew ? initDifficulty(rating) : clamp(card.difficulty || initDifficulty(3), 1, 10)
  let recall: number | null = null

  if (!isNew) {
    recall = retrievability(elapsedDays, stability)
    const previousDifficulty = difficulty
    difficulty = nextDifficulty(difficulty, rating)
    stability =
      elapsedDays < 1
        ? shortTermStability(stability, rating)
        : rating === 1
          ? forgetStability(previousDifficulty, stability, recall)
          : successStability(difficulty, stability, recall, rating)
    stability = clamp(stability, 0.1, MAX_DAYS)
  }

  const days = intervalDays(stability)
  const again = rating === 1
  const state: FsrsState = again ? (isNew ? 1 : card.state === 2 ? 3 : card.state) : 2
  const due = again ? now + 10 * MINUTE : now + days * DAY

  return {
    state,
    stability,
    difficulty,
    due,
    reps: card.reps + 1,
    lapses: card.lapses + (again && !isNew ? 1 : 0),
    lastReview: now,
    intervalDays: again ? 10 / 1440 : days,
    retrievability: recall,
  }
}

/** A short label for an interval, used on the grade buttons. */
export function formatInterval(days: number): string {
  if (days < 1 / 24) return `${Math.max(1, Math.round(days * 1440))} min`
  if (days < 1) return `${Math.round(days * 24)} h`
  if (days < 30) return `${Math.round(days)} d`
  if (days < 365) return `${Math.round(days / 30)} mo`
  return `${(days / 365).toFixed(1)} y`
}
