import { expect, test } from 'bun:test'

import { pickStudyWords, studyWords, type JpStudyWord } from '../src/shared/jp-study'

const word = (k: string, examples: [string, string, string[]][] = []): JpStudyWord => ({
  k,
  reading: k,
  pos: ['n'],
  meaning: k,
  examples: examples.map(([t, w, l]) => ({ t, w, l })),
})

test('the next cards follow frequency order and skip words the learner has', () => {
  const list = [word('人'), word('日'), word('私'), word('今')]
  const picks = pickStudyWords({
    list,
    known: new Set(['日']),
    ignored: new Set(['私']),
    existing: new Set(['今']),
    limit: 5,
  })
  expect(picks.map((pick) => pick.word.k)).toEqual(['人'])
})

test('a card takes the sentence with the fewest new study words', () => {
  const list = [
    word('学生', [
      ['先生と学生が来た。', '学生', ['先生', '友達']],
      ['学生です。', '学生', []],
      ['学生と友達。', '学生', ['友達', '先生']],
    ]),
    word('先生'),
    word('友達'),
  ]
  const picks = pickStudyWords({ list, known: new Set(['先生']), ignored: new Set(), existing: new Set(), limit: 1 })
  expect(picks[0].word.k).toBe('学生')
  expect(picks[0].example?.t).toBe('学生です。')
  expect(picks[0].newWords).toBe(1)
})

test('known study words in a sentence do not count as new', () => {
  const list = [word('学生', [['先生と学生が来た。', '学生', ['先生']]]), word('先生')]
  const picks = pickStudyWords({ list, known: new Set(['先生']), ignored: new Set(), existing: new Set(), limit: 1 })
  expect(picks[0].newWords).toBe(1)
  const other = pickStudyWords({ list, known: new Set(), ignored: new Set(), existing: new Set(), limit: 1 })
  expect(other[0].newWords).toBe(2)
})

test('the picker stops at the limit and returns a card without a sentence', () => {
  const list = [word('人'), word('日', [['今日は晴れです。', '日', []]]), word('私')]
  const picks = pickStudyWords({ list, known: new Set(), ignored: new Set(), existing: new Set(), limit: 2 })
  expect(picks).toHaveLength(2)
  expect(picks[0].example).toBeNull()
})

test('shipped records keep their reading, part of speech and sentence', () => {
  const [first] = studyWords([{ k: '人', r: 'ひと', p: ['n'], m: 'person', e: [{ t: '人がいる。', w: '人', l: [] }] }])
  expect(first.reading).toBe('ひと')
  expect(first.pos).toEqual(['n'])
  expect(first.examples[0].t).toBe('人がいる。')
})
