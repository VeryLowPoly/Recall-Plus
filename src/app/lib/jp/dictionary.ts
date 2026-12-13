// Offline dictionary data, built by scripts/build-jp-dict.mjs into public/dict.
// Loaded once per page and kept in memory; the browser caches the files.

export interface DictEntry {
  /** Kanji writings. */
  k: string[]
  /** Kana readings. */
  r: string[]
  /** JMdict part-of-speech tags. */
  p: string[]
  /** English meanings, shortest form first. */
  m: string[]
}

export interface KanjiInfo {
  c: string
  /** School grade: 1-6, or 8 for the other jōyō kanji. */
  g: number
  s: number
  f: number
  o: string[]
  k: string[]
  m: string[]
}

type PitchRow = [reading: string, accents: number[]]

let dictionary: Promise<Map<string, DictEntry>> | null = null
let pitch: Promise<Record<string, PitchRow[]>> | null = null
let kanji: Promise<KanjiInfo[]> | null = null

function loadJson<T>(path: string, label: string): Promise<T> {
  return fetch(path).then((response) => {
    if (!response.ok) throw new Error(`${label} did not load (${response.status}).`)
    return response.json() as Promise<T>
  })
}

/** Every kanji and kana writing, mapped to its dictionary entry. */
export function loadDictionary(): Promise<Map<string, DictEntry>> {
  if (!dictionary) {
    dictionary = loadJson<DictEntry[]>('/dict/words.json', 'The dictionary')
      .then((entries) => {
        const index = new Map<string, DictEntry>()
        for (const entry of entries) {
          for (const form of [...entry.k, ...entry.r]) {
            if (form && !index.has(form)) index.set(form, entry)
          }
        }
        return index
      })
      .catch((error: Error) => {
        dictionary = null
        throw error
      })
  }
  return dictionary
}

export async function lookupWord(form: string): Promise<DictEntry | undefined> {
  return (await loadDictionary()).get(form)
}

function loadPitch(): Promise<Record<string, PitchRow[]>> {
  if (!pitch) pitch = loadJson<Record<string, PitchRow[]>>('/dict/pitch.json', 'Pitch accent data').catch((error: Error) => ((pitch = null), Promise.reject(error)))
  return pitch
}

/** Kanjium accent positions for a word, e.g. [0] for 学校. */
export async function pitchAccents(word: string, reading: string): Promise<number[]> {
  try {
    const data = await loadPitch()
    const rows = data[word] ?? data[reading] ?? []
    const match = rows.find(([rowReading]) => rowReading === reading) ?? rows[0]
    return match ? match[1] : []
  } catch {
    return []
  }
}

/** The 2,136 常用漢字 in school order: grade, then newspaper frequency. */
export function loadKanji(): Promise<KanjiInfo[]> {
  if (!kanji) kanji = loadJson<KanjiInfo[]>('/dict/kanji.json', 'Kanji data').catch((error: Error) => ((kanji = null), Promise.reject(error)))
  return kanji
}

export async function kanjiInfo(char: string): Promise<KanjiInfo | undefined> {
  try {
    return (await loadKanji()).find((entry) => entry.c === char)
  } catch {
    return undefined
  }
}
