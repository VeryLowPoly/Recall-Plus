// English translations of the example sentences, built into
// public/dict/translations.json by scripts/build-jp-study.mjs.
import { useEffect, useState } from 'react'

let cache: Promise<Record<string, string>> | null = null

/** Loads the sentence-to-English lookup once per page. */
export function loadSentenceTranslations(): Promise<Record<string, string>> {
  if (!cache) {
    cache = fetch('/dict/translations.json')
      .then((response) => (response.ok ? (response.json() as Promise<Record<string, string>>) : {}))
      .catch(() => ({}))
  }
  return cache
}

/** The English of one example sentence, or null when there is none. */
export function useSentenceTranslation(sentence: string | undefined): string | null {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    if (!sentence) {
      setText(null)
      return
    }
    let live = true
    loadSentenceTranslations().then((lookup) => {
      if (live) setText(lookup[sentence] ?? null)
    })
    return () => {
      live = false
    }
  }, [sentence])
  return text
}
