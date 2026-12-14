// Builds the "Study more" deck: the most common Japanese words, in frequency
// order, with example sentences that use only common words. Run once, commit
// the output in public/dict/. No network access is needed at runtime.
//
// Sources (all free):
//   Frequency order      wordfreq (Luminoso), CC BY-SA 4.0 snapshot, committed
//                        as scripts/data/jp-frequency.txt
//   Word forms, readings JMdict common (already in public/dict/words.json)
//   Example sentences    Tatoeba Japanese sentences, CC BY 2.0 FR
//   Tokenizer            kuromoji IPADIC, Apache 2.0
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

const HOW_MANY_WORDS = 3000
const HOW_MANY_EXAMPLES = 4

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
  if (parts.length < 3) continue
  const [id, lang, text] = parts
  if (lang !== 'jpn' || !text) continue
  sentences.push({ id, text })
}
console.log(`Tatoeba  ${sentences.length} Japanese sentences`)

// 2. Word forms we can make a card for, from the dictionary we already ship.
const words = JSON.parse(readFileSync(join(out, 'words.json'), 'utf8'))
// Grammar words are learned from use, not from a card of their own.
const GRAMMAR = new Set(['する', 'ある', 'いる', 'なる', 'れる', 'られる', 'せる', 'させる', 'てる', 'ない', 'たい', 'そう', 'よう', 'こと', 'もの', 'ため', 'とき', 'ところ', 'ほう', 'わけ', 'まま', 'はず', 'から', 'まで', 'より', 'ほど', 'など', 'だけ', 'しか', 'ばかり', 'でも', 'やる', 'くれる', 'あげる', 'もらう'])
const byForm = new Map()
for (const word of words) {
  for (const form of word.k) if (!byForm.has(form)) byForm.set(form, word)
}
// A reading counts as a form too, so a sentence that writes する or フィート
// still passes the common-words check.
for (const word of words) {
  for (const form of word.r) if (!byForm.has(form)) byForm.set(form, word)
}

const CONTENT_POS = /^(n(?!-suf|-pref)|v|adj|adv|pn$|num$)/

function cardFor(form) {
  const word = byForm.get(form)
  if (!word) return null
  if ((word.k.length > 0 ? word.k : word.r)[0] !== form) return null
  if (!CONTENT_POS.test(word.p[0] ?? '')) return null
  if (GRAMMAR.has(form)) return null
  if (word.m.length === 0) return null
  if (/^\(usually/.test(word.m[0] ?? '')) return null
  if (form.length < 2) return null
  return { k: form, r: word.r[0] ?? '', p: word.p, m: word.m.slice(0, 3).join('; ').slice(0, 120) }
}

// 3. Frequency order, keeping only words a beginner can study.
const frequency = readFileSync(join(root, 'scripts', 'data', 'jp-frequency.txt'), 'utf8').split('\n').filter(Boolean)
const tokenizer = await new Promise((resolve, reject) => {
  kuromoji.builder({ dicPath: join(root, 'node_modules', '@sglkc', 'kuromoji', 'dict') }).build((error, built) => (error ? reject(error) : resolve(built)))
})

const candidates = []
const picked = new Map()
for (const token of frequency) {
  if (candidates.length >= HOW_MANY_WORDS) break
  for (const part of tokenizer.tokenize(token)) {
    if (part.pos_detail_1 === '固有名詞') continue
    const card = cardFor(part.basic_form)
    if (!card || picked.has(card.k)) continue
    picked.set(card.k, card)
    candidates.push(card)
    if (candidates.length >= HOW_MANY_WORDS) break
  }
}
const wanted = new Map(candidates.map((card) => [card.k, card]))
console.log(`frequency  ${candidates.length} study words (top ${(candidates[0] ?? {}).k} ... ${(candidates.at(-1) ?? {}).k})`)

// 4. Example sentences: short, no names, and using only common words.
const JAPANESE = /^[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff01-\uff60\u3005\u30fc、。！？「」…]+$/
const CONTENT = new Set(['名詞', '動詞', '形容詞', '形容動詞', '副詞'])
const examples = new Map()

for (const sentence of sentences) {
  const text = sentence.text.trim()
  if (text.length < 8 || text.length > 34) continue
  if (!JAPANESE.test(text) || !/[。！？]$/.test(text)) continue
  const tokens = tokenizer.tokenize(text)
  if (tokens.some((token) => token.pos_detail_1 === '固有名詞' || token.word_type === 'UNKNOWN')) continue
  const content = tokens.filter((token) => CONTENT.has(token.pos) && token.pos_detail_1 !== '非自立' && token.basic_form !== '*')
  if (content.length < 2) continue
  // Every content word must be a common dictionary word, so the sentence is
  // readable with the words this deck teaches.
  if (!content.every((token) => byForm.has(token.basic_form))) continue
  const lemmas = []
  for (const token of content) {
    const card = wanted.get(token.basic_form)
    if (card && !lemmas.includes(card.k)) lemmas.push(card.k)
  }
  for (const lemma of lemmas) {
    const card = wanted.get(lemma)
    if (!card) continue
    const surface = content.find((token) => token.basic_form === lemma)?.surface_form ?? lemma
    const others = lemmas.filter((other) => other !== lemma)
    let list = examples.get(lemma)
    if (!list) {
      list = []
      examples.set(lemma, list)
    }
    if (list.some((example) => example.t === text)) continue
    list.push({ t: text, w: surface, l: others, id: sentence.id })
  }
}

// Keep the easiest examples: fewest other study words first, then shortest.
let withExamples = 0
for (const card of candidates) {
  const list = (examples.get(card.k) ?? [])
    .sort((a, b) => a.l.length - b.l.length || Math.abs(a.t.length - 14) - Math.abs(b.t.length - 14))
    .slice(0, HOW_MANY_EXAMPLES)
  if (list.length === 0) {
    examples.delete(card.k)
    continue
  }
  card.e = list
  withExamples++
}

// English for every kept example, from Tatoeba. The review card uses this
// lookup to show the translation of its sentence.
const keptExamples = candidates.flatMap((card) => card.e ?? [])
const english = englishFor(new Set(keptExamples.map((example) => example.id)))
const translations = {}
for (const example of keptExamples) {
  const text = english.get(example.id)
  if (text) translations[example.t] = text
}
writeFileSync(join(out, 'translations.json'), JSON.stringify(translations))
console.log(`translations.json  ${Object.keys(translations).length} sentences  ${(readFileSync(join(out, 'translations.json')).length / 1e3).toFixed(1)} KB`)

const study = candidates
  .filter((card) => card.e)
  .map((card) => ({ k: card.k, r: card.r, p: card.p, m: card.m, e: card.e.map(({ t, w, l, id }) => ({ t, w, l, ...(english.get(id) ? { tr: english.get(id) } : {}) })) }))
writeFileSync(join(out, 'study.json'), JSON.stringify(study))
const bytes = readFileSync(join(out, 'study.json')).length / 1e6
console.log(`study.json  ${study.length} words (${withExamples} had examples, ${candidates.length - withExamples} dropped)  ${bytes.toFixed(2)} MB`)
console.log('first 12:', study.slice(0, 12).map((card) => `${card.k} — ${card.e[0].t}`).join(' | '))
