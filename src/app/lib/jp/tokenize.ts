// Japanese tokenizer. Runs in the browser on the IPADIC dictionary, so the
// text never leaves the device unless a card is saved.
import DynamicDictionaries from '@sglkc/kuromoji/src/dict/DynamicDictionaries'
import Tokenizer from '@sglkc/kuromoji/src/Tokenizer'

export interface RubyPart {
  text: string
  ruby?: string
}

export interface JpToken {
  surface: string
  /** Dictionary form, e.g. 食べる for 食べた. */
  lemma: string
  /** Hiragana reading. */
  reading: string
  /** IPADIC part of speech, e.g. 名詞. */
  pos: string
  detail: string
  /** False for particles, suffixes and punctuation. */
  content: boolean
  ruby: RubyPart[]
}

const KANJI = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々]/
const KANA = /[\u3040-\u309f\u30a0-\u30ff]/
const SKIP = new Set(['助詞', '助動詞', '記号', '空白'])

let tokenizer: Promise<Tokenizer> | null = null

/**
 * Read one dictionary file. The app's own files are gzipped, but a proxy or a
 * dev server may hand them over already unpacked, so check the magic bytes.
 */
async function dictionaryFile(name: string): Promise<Uint8Array> {
  const response = await fetch(`/dict/kuromoji/${name}`)
  if (!response.ok) throw new Error(`The Japanese dictionary did not load (${response.status}).`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

// kuromoji's own browser loader expects gzipped files and fails silently when
// they arrive unpacked, which hangs the reader. Build the dictionary here
// instead. The file names match the package's dictionary folder.
async function buildTokenizer(): Promise<Tokenizer> {
  const dic = new DynamicDictionaries()
  const [base, check] = await Promise.all([dictionaryFile('base.dat.gz'), dictionaryFile('check.dat.gz')])
  dic.loadTrie(new Int32Array(base.buffer, base.byteOffset, base.length / 4), new Int32Array(check.buffer, check.byteOffset, check.length / 4))

  const [tid, tidPos, tidMap] = await Promise.all([
    dictionaryFile('tid.dat.gz'),
    dictionaryFile('tid_pos.dat.gz'),
    dictionaryFile('tid_map.dat.gz'),
  ])
  dic.loadTokenInfoDictionaries(tid, tidPos, tidMap)

  const costs = await dictionaryFile('cc.dat.gz')
  dic.loadConnectionCosts(new Int16Array(costs.buffer, costs.byteOffset, costs.length / 2))

  const [unk, unkPos, unkMap, unkChar, unkCompat, unkInvoke] = await Promise.all([
    dictionaryFile('unk.dat.gz'),
    dictionaryFile('unk_pos.dat.gz'),
    dictionaryFile('unk_map.dat.gz'),
    dictionaryFile('unk_char.dat.gz'),
    dictionaryFile('unk_compat.dat.gz'),
    dictionaryFile('unk_invoke.dat.gz'),
  ])
  dic.loadUnknownDictionaries(
    unk,
    unkPos,
    unkMap,
    unkChar,
    new Uint32Array(unkCompat.buffer, unkCompat.byteOffset, unkCompat.length / 4),
    unkInvoke,
  )

  return new Tokenizer(dic)
}

function getTokenizer(): Promise<Tokenizer> {
  if (!tokenizer) {
    tokenizer = buildTokenizer().catch((error: Error) => {
      tokenizer = null
      throw error
    })
  }
  return tokenizer
}

export function katakanaToHiragana(input: string): string {
  let out = ''
  for (const char of input) {
    const code = char.charCodeAt(0)
    // ァ-ヶ → ぁ-ゖ, keep the long vowel mark and everything else.
    out += code >= 0x30a1 && code <= 0x30f6 ? String.fromCharCode(code - 0x60) : char
  }
  return out
}

/** Split a token into plain kana plus the kanji run that carries the reading. */
export function rubyParts(surface: string, reading: string): RubyPart[] {
  if (!reading || reading === surface || !KANJI.test(surface)) return [{ text: surface }]
  let start = 0
  while (start < surface.length && start < reading.length && KANA.test(surface[start]) && surface[start] === reading[start]) start++
  let endSurface = surface.length
  let endReading = reading.length
  while (endSurface > start && endReading > start && KANA.test(surface[endSurface - 1]) && surface[endSurface - 1] === reading[endReading - 1]) {
    endSurface--
    endReading--
  }
  const head = surface.slice(0, start)
  const core = surface.slice(start, endSurface)
  const tail = surface.slice(endSurface)
  const coreReading = reading.slice(start, endReading)
  const parts: RubyPart[] = []
  if (head) parts.push({ text: head })
  if (core) parts.push(KANJI.test(core) && coreReading ? { text: core, ruby: coreReading } : { text: core })
  if (tail) parts.push({ text: tail })
  return parts
}

export async function tokenizeSentences(sentences: string[]): Promise<JpToken[][]> {
  const ready = await getTokenizer()
  return sentences.map((sentence) =>
    ready.tokenize(sentence).map((token) => {
      const surface = token.surface_form ?? ''
      const reading = katakanaToHiragana(token.reading ?? '')
      const lemma = token.basic_form && token.basic_form !== '*' ? token.basic_form : surface
      const pos = token.pos ?? ''
      return {
        surface,
        lemma,
        reading,
        pos,
        detail: token.pos_detail_1 ?? '',
        content: !SKIP.has(pos) && surface.trim().length > 0 && !/^[!-/:-@[-`{-~]$/.test(surface),
        ruby: rubyParts(surface, reading),
      }
    }),
  )
}
