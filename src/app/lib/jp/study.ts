// The "Study more" deck: common words in frequency order, with example
// sentences. Built by scripts/build-jp-study.mjs into public/dict.
import { studyWords, type JpStudyRecord, type JpStudyWord } from '../../../shared/jp-study'

let deck: Promise<JpStudyWord[]> | null = null

/** Loads the deck once per page. */
export function loadStudyWords(): Promise<JpStudyWord[]> {
  if (!deck) {
    deck = fetch('/dict/study.json')
      .then((response) => {
        if (!response.ok) throw new Error(`The common word list did not load (${response.status}).`)
        return response.json() as Promise<JpStudyRecord[]>
      })
      .then(studyWords)
      .catch((error: Error) => {
        deck = null
        throw error
      })
  }
  return deck
}
