// The package only types its public builder, but the builder's browser loader
// assumes the dictionary files are still gzipped. We load them ourselves, so
// declare just the internals we use.
declare module '@sglkc/kuromoji/src/Tokenizer' {
  import type { IpadicFeatures } from '@sglkc/kuromoji'
  import type DynamicDictionaries from '@sglkc/kuromoji/src/dict/DynamicDictionaries'

  export default class Tokenizer {
    constructor(dic: DynamicDictionaries)
    tokenize(text: string): IpadicFeatures[]
  }
}

declare module '@sglkc/kuromoji/src/dict/DynamicDictionaries' {
  export default class DynamicDictionaries {
    loadTrie(base: Int32Array, check: Int32Array): unknown
    loadTokenInfoDictionaries(tokenInfo: Uint8Array, pos: Uint8Array, targetMap: Uint8Array): unknown
    loadConnectionCosts(costs: Int16Array): unknown
    loadUnknownDictionaries(
      unk: Uint8Array,
      pos: Uint8Array,
      map: Uint8Array,
      char: Uint8Array,
      compat: Uint32Array,
      invoke: Uint8Array,
    ): unknown
  }
}
