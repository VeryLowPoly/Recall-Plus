// Themed vocabulary groups: days, animals, math and so on, each word with an
// example sentence. Built by scripts/build-jp-groups.mjs into public/dict.
import type { JpVocabularyGroup, JpVocabularyGroupRecord } from '../../../shared/jp-groups'
import { studyWords } from '../../../shared/jp-study'

let cache: Promise<JpVocabularyGroup[]> | null = null

/** Loads the groups once per page. */
export function loadVocabularyGroups(): Promise<JpVocabularyGroup[]> {
  if (!cache) {
    cache = fetch('/dict/groups.json')
      .then((response) => {
        if (!response.ok) throw new Error(`The vocabulary groups did not load (${response.status}).`)
        return response.json() as Promise<JpVocabularyGroupRecord[]>
      })
      .then((records) =>
        records.map((record) => ({
          id: record.id,
          section: record.section ?? 'Vocabulary',
          title: record.title,
          words: studyWords(record.words),
        })),
      )
      .catch((error: Error) => {
        cache = null
        throw error
      })
  }
  return cache
}
