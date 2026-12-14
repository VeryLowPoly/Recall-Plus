// English for the Tatoeba example sentences, from the Tatoeba per-language
// exports (CC BY 2.0 FR). Downloads once into /tmp at build time.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const dir = '/tmp/jp-study'
const LINKS = join(dir, 'jpn-eng_links.tsv.bz2')
const ENG = join(dir, 'eng_sentences.tsv.bz2')

function download(language, name) {
  const path = join(dir, name)
  if (existsSync(path)) return path
  console.log(`downloading ${name}`)
  execFileSync('curl', ['-sL', '--max-time', '580', '-o', path, `https://downloads.tatoeba.org/exports/per_language/${language}/${name}`])
  return path
}

/** The English of each Japanese sentence id that has a translation. */
export function englishFor(japaneseIds) {
  if (japaneseIds.size === 0) return new Map()
  download('jpn', 'jpn-eng_links.tsv.bz2')
  download('eng', 'eng_sentences.tsv.bz2')

  const links = execFileSync('bunzip2', ['-dc', LINKS], { maxBuffer: 1 << 29 }).toString()
  const englishOf = new Map()
  for (const line of links.split('\n')) {
    const [a, b] = line.split('\t')
    if (!a || !b) continue
    if (japaneseIds.has(a)) {
      if (!englishOf.has(a)) englishOf.set(a, b)
    } else if (japaneseIds.has(b) && !englishOf.has(b)) {
      englishOf.set(b, a)
    }
  }
  if (englishOf.size === 0) return new Map()

  const wanted = new Set(englishOf.values())
  const english = new Map()
  for (const line of execFileSync('bunzip2', ['-dc', ENG], { maxBuffer: 1 << 30 }).toString().split('\n')) {
    const parts = line.split('\t')
    if (parts.length < 3) continue
    if (wanted.has(parts[0])) english.set(parts[0], parts[2])
  }

  const result = new Map()
  for (const [japanese, id] of englishOf) {
    const text = english.get(id)
    if (text) result.set(japanese, text)
  }
  return result
}
