import { expect, test } from 'bun:test'

import { formatInterval, intervalDays, retrievability, schedule, type FsrsCard, type Rating } from '../src/shared/fsrs'
import { detectKind, splitSentences, subtitleLines, textToSentences } from '../src/app/lib/jp/subtitles'

const fresh: FsrsCard = { state: 0, stability: 0, difficulty: 0, due: 0, reps: 0, lapses: 0, lastReview: null }
const now = Date.UTC(2026, 11, 10, 9, 0, 0)

test('a first Good answer gets the FSRS-5 default stability and a three day interval', () => {
  const result = schedule(fresh, 3, now)
  expect(result.state).toBe(2)
  expect(result.stability).toBeCloseTo(3.173, 3)
  expect(result.difficulty).toBeCloseTo(5.282, 2)
  expect(result.intervalDays).toBe(intervalDays(3.173))
  expect(result.intervalDays).toBe(3)
  expect(result.due).toBe(now + 3 * 86_400_000)
  expect(result.reps).toBe(1)
})

test('Again shows the card in ten minutes, but the other grades get longer intervals', () => {
  const again = schedule(fresh, 1, now)
  expect(again.state).toBe(1)
  expect(again.due - now).toBe(10 * 60_000)
  expect(formatInterval(again.intervalDays)).toBe('10 min')

  const lengths = ([1, 2, 3, 4] as Rating[]).map((rating) => schedule(fresh, rating, now).intervalDays)
  expect(lengths[1]).toBeGreaterThanOrEqual(1)
  expect(lengths[2]).toBeGreaterThan(lengths[1])
  expect(lengths[3]).toBeGreaterThan(lengths[2])
})

test('retrievability is 90 percent exactly at the scheduled stability', () => {
  expect(retrievability(3.173, 3.173)).toBeCloseTo(0.9, 6)
  expect(retrievability(0, 3.173)).toBe(1)
  expect(retrievability(60, 3.173)).toBeLessThan(0.5)
})

test('a failed mature card loses stability, gains a lapse and comes back in ten minutes', () => {
  const mature: FsrsCard = { state: 2, stability: 40, difficulty: 5, due: now, reps: 6, lapses: 0, lastReview: now - 30 * 86_400_000 }
  const failed = schedule(mature, 1, now)
  expect(failed.state).toBe(3)
  expect(failed.lapses).toBe(1)
  expect(failed.stability).toBeLessThan(mature.stability)
  expect(failed.due - now).toBe(10 * 60_000)

  const passed = schedule(mature, 3, now)
  expect(passed.lapses).toBe(0)
  expect(passed.stability).toBeGreaterThan(mature.stability)
  expect(passed.state).toBe(2)
})

test('subtitle files lose their numbers, timestamps and markup', () => {
  const srt = '\uFEFF1\n00:00:01,000 --> 00:00:03,000\n<i>すみません</i>、駅はどこですか。\n\n2\n00:00:04,000 --> 00:00:05,000\n{\\an8}はい。\n'
  expect(subtitleLines(srt)).toEqual(['すみません、駅はどこですか。', 'はい。'])
  expect(splitSentences('えっ！？そうですか。はい')).toEqual(['えっ！？', 'そうですか。', 'はい'])
  expect(textToSentences(srt)).toEqual(['すみません、駅はどこですか。', 'はい。'])
})

test('webvtt and plain text are recognised', () => {
  const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000\n今日は天気がいいですね。\n'
  expect(detectKind('episode.vtt', vtt)).toBe('vtt')
  expect(detectKind('notes.txt', '今日は天気です。')).toBe('text')
  expect(textToSentences(vtt)).toEqual(['今日は天気がいいですね。'])
  expect(textToSentences('一つ目。\n二つ目。')).toEqual(['一つ目。', '二つ目。'])
})
