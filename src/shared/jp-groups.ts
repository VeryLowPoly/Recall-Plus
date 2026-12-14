// Themed noun groups, built by scripts/build-jp-groups.mjs into
// public/dict/groups.json.
import type { JpStudyRecord, JpStudyWord } from './jp-study'

/** One group as it is stored in groups.json. */
export interface JpVocabularyGroupRecord {
  id: string
  /** Heading the tab files the group under, such as "Everyday life". */
  section?: string
  title: string
  words: JpStudyRecord[]
}

export interface JpVocabularyGroup {
  id: string
  section: string
  title: string
  words: JpStudyWord[]
}
