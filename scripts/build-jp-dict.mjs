// Builds the offline Japanese data the reader uses. Run once, commit the
// output in public/dict/. No network access is needed at runtime or deploy.
//
// Sources (all free):
//   JMdict full English         EDRDG, CC BY-SA 4.0  (via scriptin/jmdict-simplified)
//   KANJIDIC2                   EDRDG, CC BY-SA 4.0  (via scriptin/jmdict-simplified)
//   Kanjium pitch accents       CC BY-SA 4.0          (mifunetoshiro/kanjium)
//   kuromoji IPADIC             Apache 2.0            (npm @sglkc/kuromoji)
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const out = join(root, 'public', 'dict')
const tmp = '/tmp/jp-dict'
mkdirSync(out, { recursive: true })
mkdirSync(tmp, { recursive: true })

const UA = { 'user-agent': 'freebuff-study-dict-builder' }

async function download(url, path) {
  if (existsSync(path)) return path
  process.stdout.write(`download ${url.split('/').pop()} `)
  const response = await fetch(url, { headers: UA })
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  writeFileSync(path, Buffer.from(await response.arrayBuffer()))
  console.log(`${(readFileSync(path).length / 1e6).toFixed(1)} MB`)
  return path
}

function extract(tgz) {
  const dir = tgz.replace(/\.json\.tgz$/, '')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  execFileSync('tar', ['-xzf', tgz, '-C', dir])
  const file = readdirSync(dir).find((name) => name.endsWith('.json'))
  if (!file) throw new Error(`no json in ${tgz}`)
  return join(dir, file)
}

// 1. Latest jmdict-simplified release.
const release = await (await fetch('https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest', { headers: UA })).json()
const assets = release.assets.map((a) => ({ name: a.name, url: a.browser_download_url }))
const jmdictAsset = assets.find((a) => a.name.startsWith('jmdict-eng-') && !a.name.includes('-common-') && a.name.endsWith('.json.tgz'))
const kanjidicAsset = assets.find((a) => /^kanjidic2-en-.*\.json\.tgz$/.test(a.name))
if (!jmdictAsset || !kanjidicAsset) throw new Error(`release ${release.tag_name} is missing the expected assets`)

const jmdictJson = JSON.parse(readFileSync(extract(await download(jmdictAsset.url, join(tmp, jmdictAsset.name))), 'utf8'))
const kanjidicJson = JSON.parse(readFileSync(extract(await download(kanjidicAsset.url, join(tmp, kanjidicAsset.name))), 'utf8'))

// 2. Words: keep the fields the lookup needs and drop the rest.
const words = []
for (const word of jmdictJson.words) {
  const k = (word.kanji ?? []).map((form) => form.text)
  const r = (word.kana ?? []).map((form) => form.text)
  if (r.length === 0) continue
  const p = [...new Set((word.sense ?? []).flatMap((sense) => sense.partOfSpeech ?? []))].slice(0, 3)
  const m = []
  for (const sense of (word.sense ?? []).slice(0, 3)) {
    for (const gloss of sense.gloss ?? []) {
      if (gloss.lang === 'eng' && gloss.text && !m.includes(gloss.text)) m.push(gloss.text)
      if (m.length >= 5) break
    }
    if (m.length >= 5) break
  }
  if (m.length === 0) continue
  words.push({ k, r, p, m })
}
writeFileSync(join(out, 'words.json'), JSON.stringify(words))
console.log(`words.json  ${words.length} entries  ${(readFileSync(join(out, 'words.json')).length / 1e6).toFixed(2)} MB`)

// 3. Kanji: jōyō only (grades 1-6 and 8 = the 2,136 常用漢字), ordered by
// grade, then newspaper frequency, so school learners meet them in order.
const grade = []
for (const character of kanjidicJson.characters) {
  const g = character.misc?.grade
  if (![1, 2, 3, 4, 5, 6, 8].includes(g)) continue
  const readings = (character.readingMeaning?.groups ?? []).flatMap((group) => group.readings ?? [])
  const meanings = (character.readingMeaning?.groups ?? []).flatMap((group) => group.meanings ?? [])
  grade.push({
    c: character.literal,
    g,
    s: character.misc?.strokeCounts?.[0] ?? 0,
    f: character.misc?.frequency ?? 99999,
    o: readings.filter((x) => x.type === 'ja_on').map((x) => x.value).slice(0, 4),
    k: readings.filter((x) => x.type === 'ja_kun').map((x) => x.value).slice(0, 4),
    m: meanings.filter((x) => x.lang === 'en').map((x) => x.value).slice(0, 3),
  })
}
grade.sort((a, b) => a.g - b.g || a.f - b.f || a.s - b.s || a.c.codePointAt(0) - b.c.codePointAt(0))
writeFileSync(join(out, 'kanji.json'), JSON.stringify(grade))
console.log(`kanji.json  ${grade.length} jōyō kanji  ${(readFileSync(join(out, 'kanji.json')).length / 1e6).toFixed(2)} MB`)

// 4. Pitch accent from Kanjium, limited to words we can look up.
const known = new Set()
for (const word of words) {
  for (const form of [...word.k, ...word.r]) known.add(form)
}
const pitch = {}
let pitchCount = 0
const rows = (await (await fetch('https://raw.githubusercontent.com/mifunetoshiro/kanjium/master/data/source_files/raw/accents.txt', { headers: UA })).text()).split('\n')
for (const row of rows) {
  if (!row.trim()) continue
  const [word, reading, positions] = row.split('\t')
  if (!word || !reading || !positions) continue
  if (!known.has(word) && !known.has(reading)) continue
  const accents = positions.split(',').map(Number).filter((n) => Number.isInteger(n))
  if (accents.length === 0) continue
  ;(pitch[word] ??= []).push([reading, accents])
  pitchCount++
}
writeFileSync(join(out, 'pitch.json'), JSON.stringify(pitch))
console.log(`pitch.json  ${Object.keys(pitch).length} words (${pitchCount} rows)  ${(readFileSync(join(out, 'pitch.json')).length / 1e6).toFixed(2)} MB`)

// 5. Tokenizer dictionary, copied as-is (gzip files the browser unpacks).
const dictSource = join(root, 'node_modules', '@sglkc', 'kuromoji', 'dict')
const dictTarget = join(out, 'kuromoji')
mkdirSync(dictTarget, { recursive: true })
let dictBytes = 0
for (const name of readdirSync(dictSource)) {
  if (!name.endsWith('.dat.gz')) continue
  copyFileSync(join(dictSource, name), join(dictTarget, name))
  dictBytes += readFileSync(join(dictTarget, name)).length
}
console.log(`kuromoji/   ${(dictBytes / 1e6).toFixed(1)} MB`)

writeFileSync(
  join(out, 'LICENCE.txt'),
  `Japanese data in this folder is derived from:
- JMdict (full English) and KANJIDIC2, Electronic Dictionary Research and Development Group (EDRDG), CC BY-SA 4.0.
  https://www.edrdg.org/edrdg/licence.html
- Kanjium pitch accent data, CC BY-SA 4.0. https://github.com/mifunetoshiro/kanjium
- kuromoji and IPADIC, Apache License 2.0. https://github.com/takuyaa/kuromoji.js
- Word frequency order from wordfreq (Luminoso), CC BY-SA 4.0. https://github.com/rspeer/wordfreq
- Example sentences and their English translations from Tatoeba, CC BY 2.0 FR, by Tatoeba contributors. https://tatoeba.org

Files in this folder are shared under CC BY-SA 4.0.
`,
  { encoding: 'utf8' },
)
console.log('done')
