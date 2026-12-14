// Builds the themed vocabulary groups: nouns such as days, animals and food,
// each with example sentences where the word is the only group word.
// Run once, commit the output in public/dict/. No network access is needed at
// runtime.
//
// Sources (all free):
//   Group word lists      scripts/data/jp-groups.json, edited by hand
//   Word forms, readings  JMdict (already in public/dict/words.json)
//   Frequency deck        public/dict/study.json (to count other study words)
//   Example sentences     Tatoeba Japanese sentences, CC BY 2.0 FR
//   Tokenizer             kuromoji IPADIC, Apache 2.0
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { englishFor } from './jp-translations.mjs'

const require = createRequire(import.meta.url)
const kuromoji = require('@sglkc/kuromoji')

const root = new URL('..', import.meta.url).pathname
const out = join(root, 'public', 'dict')
const tmp = '/tmp/jp-study'
mkdirSync(out, { recursive: true })
mkdirSync(tmp, { recursive: true })

const HOW_MANY_EXAMPLES = 2

// 1. Sentence source: Tatoeba Japanese sentences, one per line.
const tsvBz2 = join(tmp, 'jpn.tsv.bz2')
if (!existsSync(tsvBz2)) {
  console.log('downloading Tatoeba Japanese sentences')
  execFileSync('curl', ['-sL', '--max-time', '240', '-o', tsvBz2, 'https://downloads.tatoeba.org/exports/per_language/jpn/jpn_sentences.tsv.bz2'])
}
const tsv = join(tmp, 'jpn.tsv')
if (!existsSync(tsv)) execFileSync('bash', ['-c', `bunzip2 -dc ${tsvBz2} > ${tsv}`])
const sentences = []
for (const line of readFileSync(tsv, 'utf8').split('\n')) {
  const parts = line.split('\t')
  if (parts.length < 3 || parts[1] !== 'jpn' || !parts[2]) continue
  sentences.push({ id: parts[0], text: parts[2].trim() })
}

// 2. Dictionary entries and the frequency deck.
const words = JSON.parse(readFileSync(join(out, 'words.json'), 'utf8'))
// Every dictionary entry that can be written with a form, so a homograph such
// as 象 (ぞう, elephant) beats 象 (しょう, shape) when the group says so.
const entriesByForm = new Map()
const addForm = (form, word) => {
  const list = entriesByForm.get(form) ?? []
  if (!list.includes(word)) list.push(word)
  entriesByForm.set(form, list)
}
for (const word of words) {
  for (const form of word.k) addForm(form, word)
  if (word.k.length === 0) for (const form of word.r) addForm(form, word)
}
const byForm = new Map()
for (const [form, list] of entriesByForm) byForm.set(form, list[0])
// Readings, for a list that names a kana form of a word such as おいしい, and
// so a sentence that writes する or フィート still passes the word check.
const entriesByReading = new Map()
for (const word of words) {
  for (const reading of word.r) {
    const list = entriesByReading.get(reading) ?? []
    if (!list.includes(word)) list.push(word)
    entriesByReading.set(reading, list)
  }
}
for (const [reading, list] of entriesByReading) if (!byForm.has(reading)) byForm.set(reading, list[0])
const deck = new Set(JSON.parse(readFileSync(join(out, 'study.json'), 'utf8')).map((word) => word.k))
const groups = JSON.parse(readFileSync(join(root, 'scripts', 'data', 'jp-groups.json'), 'utf8'))

const tokenizer = await new Promise((resolve, reject) => {
  kuromoji.builder({ dicPath: join(root, 'node_modules', '@sglkc', 'kuromoji', 'dict') }).build((error, built) => (error ? reject(error) : resolve(built)))
})


const JAPANESE = /^[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff01-\uff60\u3005\u30fc、。！？「」…]+$/
// The tokenizer writes a reading in katakana; a list writes it in hiragana.
const toKatakana = (text) => text.replace(/[\u3041-\u3096]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) + 0x60))
const CONTENT = new Set(['名詞', '動詞', '形容詞', '形容動詞', '副詞'])
const NUMERAL = /^[0-9０-９一二三四五六七八九十百千万億]+$/
// Sentences with these are not useful for a beginner's card.
const UNSUITABLE = ['しょんべん', 'うんこ', 'おしっこ', 'ちんこ', 'セックス', '殺す']

function entryFor(form, reading) {
  const list = entriesByForm.get(form) ?? entriesByReading.get(form) ?? []
  const word = (reading && list.find((entry) => entry.r.includes(reading))) || list[0]
  if (!word || word.m.length === 0) return null
  // The group may name a form that is not the dictionary headword, such as the
  // kana spelling of おいしい; the word keeps the form the list asked for.
  if (!word.k.includes(form) && !word.r.includes(form)) return null
  return {
    k: form,
    r: reading ?? word.r[0] ?? '',
    p: word.p,
    m: word.m.slice(0, 3).join('; ').slice(0, 120),
    e: [],
    // The list named the reading, as in 月|つき, so a sentence must say it.
    forced: Boolean(reading),
    // Every spelling of the word, so a sentence that writes 美味しい still
    // counts for the kana form おいしい in a list.
    forms: [...new Set([form, ...word.k, ...word.r])],
  }
}

// 3. Tokenize each usable sentence once: short, no names, and only common
// dictionary words.
const parsed = []
for (const { id, text } of sentences) {
  if (text.length < 6 || text.length > 32) continue
  if (!JAPANESE.test(text) || !/[。！？]$/.test(text)) continue
  if (UNSUITABLE.some((word) => text.includes(word))) continue
  const tokens = tokenizer.tokenize(text)
  if (tokens.some((token) => token.pos_detail_1 === '固有名詞' || token.word_type === 'UNKNOWN')) continue
  const contentAll = tokens.filter((token) => CONTENT.has(token.pos) && token.pos_detail_1 !== '非自立' && token.basic_form !== '*')
  if (contentAll.length < 2) continue
  if (!contentAll.every((token) => byForm.has(token.basic_form))) continue
  const content = contentAll.map((token) => ({ surface: token.surface_form, base: token.basic_form, reading: token.reading ?? '' }))
  parsed.push({ id, text, content, easy: content.every((token) => deck.has(token.base)) ? 1 : 0 })
}
console.log(`usable example sentences  ${parsed.length}`)

// 4. For each group word, keep the two easiest sentences. A sentence where the
// word is the only group word is best, so a big group still reads clearly; a
// word with no such sentence may use one that has other group words.
const result = []
const dropped = []
let solo = 0
for (const group of groups) {
  const items = []
  for (const entry of group.words) {
    const [form, reading] = entry.split('|')
    if (items.some((item) => item.k === form)) continue
    const word = entryFor(form, reading)
    if (!word) {
      dropped.push(entry)
      continue
    }
    items.push(word)
  }
  const bySpelling = new Map()
  for (const item of items) for (const spelling of item.forms) bySpelling.set(spelling, item)
  for (const sentence of parsed) {
    // A counting word can span more than one token in the sentence: 一匹 is
    // 一 + 匹 for the tokenizer. Try windows of up to three tokens, and keep a
    // sentence only when the reading matches the word in the list, so 一日
    // (ついたち) never gets a sentence that says いちにち.
    const found = []
    for (let start = 0; start < sentence.content.length; start++) {
      for (let length = 1; length <= 3 && start + length <= sentence.content.length; length++) {
        const slice = sentence.content.slice(start, start + length)
        const base = slice.map((token) => token.base).join('')
        const surface = slice.map((token) => token.surface).join('')
        const item = bySpelling.get(base) ?? bySpelling.get(surface)
        if (!item || found.some((target) => target.word === item)) continue
        // A number in front means a bigger number: 4日 inside ２４日 is not the
        // fourth of the month.
        if (start > 0 && NUMERAL.test(sentence.content[start - 1].base)) continue
        if (start + length < sentence.content.length && NUMERAL.test(sentence.content[start + length].base)) continue
        // The tokenizer knows the reading of one word, not of a number plus a
        // counter (一匹 is said いっぴき but read イチ + ヒキ), so compare only
        // a one-token match.
        const reading = slice.map((token) => token.reading ?? '').join('')
        if (slice.length === 1 && item.forced && item.r && reading && reading !== toKatakana(item.r)) continue
        found.push({ word: item, surface, from: start, to: start + length })
        break
      }
    }
    if (found.length === 0) continue
    for (const target of found) {
      const word = target.word
      if (word.e.length >= 40) continue
      if (word.e.some((example) => example.t === sentence.text)) continue
      const others = []
      sentence.content.forEach((token, index) => {
        if (index >= target.from && index < target.to) return
        if (deck.has(token.base) && !others.includes(token.base)) others.push(token.base)
      })
      word.e.push({ t: sentence.text, w: target.surface, l: others, easy: sentence.easy, focus: found.length, id: sentence.id })
    }
  }
  for (const word of items) {
    word.e.sort((a, b) => a.focus - b.focus || b.easy - a.easy || a.l.length - b.l.length || a.t.length - b.t.length)
    if (word.e.length > 0 && word.e[0].focus === 1) solo++
    word.e = word.e.slice(0, HOW_MANY_EXAMPLES)
  }
  const kept = items.filter((word) => word.e.length > 0)
  for (const word of items) if (word.e.length === 0) dropped.push(word.k)
  if (kept.length === 0) continue
  result.push({ id: group.id, section: group.section ?? 'Vocabulary', title: group.title, words: kept })
}

// 5. English for every kept example, from Tatoeba, plus a lookup the review
// card uses to show the translation of its sentence.
const ids = new Set()
for (const group of result) for (const word of group.words) for (const example of word.e) if (example.id) ids.add(example.id)
const english = englishFor(ids)
for (const group of result) {
  group.words = group.words.map(({ k, r, p, m, e }) => ({
    k,
    r,
    p,
    m,
    e: e.map(({ t, w, l, id }) => ({ t, w, l, ...(english.get(id) ? { tr: english.get(id) } : {}) })),
  }))
}

const translationsFile = join(out, 'translations.json')
const translations = existsSync(translationsFile) ? JSON.parse(readFileSync(translationsFile, 'utf8')) : {}
for (const group of result) for (const word of group.words) for (const example of word.e) if (example.tr) translations[example.t] = example.tr
writeFileSync(translationsFile, JSON.stringify(translations))
console.log(`translations.json  ${Object.keys(translations).length} sentences  ${(readFileSync(translationsFile).length / 1e3).toFixed(1)} KB`)

writeFileSync(join(out, 'groups.json'), JSON.stringify(result))
const bytes = readFileSync(join(out, 'groups.json')).length
const total = result.reduce((sum, group) => sum + group.words.length, 0)
console.log(`groups.json  ${result.length} groups, ${total} words  ${(bytes / 1e3).toFixed(1)} KB`)
console.log(`example sentences  ${solo} of ${total} words lead with the word as the only group word`)
for (const group of result) console.log(`${group.title}: ${group.words.map((word) => word.k).join(' ')}`)
if (dropped.length > 0) console.log(`dropped (no dictionary entry or no sentence): ${[...new Set(dropped)].join(' ')}`)
