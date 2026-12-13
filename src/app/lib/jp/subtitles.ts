// Subtitle (.srt/.vtt) and plain text parsing. Pure functions, so they are
// covered by tests.

export type SourceKind = 'text' | 'srt' | 'vtt'

export function detectKind(name: string, content: string): SourceKind {
  if (/\.vtt$/i.test(name) || /^\uFEFF?WEBVTT/.test(content)) return 'vtt'
  if (/\.srt$/i.test(name) || /-->/.test(content)) return 'srt'
  return 'text'
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' }

function cleanCueLine(line: string): string {
  return line
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/\s+/g, ' ')
    .trim()
}

/** Text lines of a subtitle file, without numbers, timestamps or markup. */
export function subtitleLines(content: string): string[] {
  const blocks = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
  const lines: string[] = []
  for (const block of blocks) {
    const kept: string[] = []
    for (const raw of block.split('\n')) {
      const line = raw.trim()
      if (!line) continue
      if (/^\d+$/.test(line)) continue
      if (line.includes('-->')) continue
      if (/^(WEBVTT|NOTE\b|STYLE\b|REGION\b)/.test(line)) continue
      if (/^(Kind|Language):/i.test(line)) continue
      const cleaned = cleanCueLine(line)
      if (cleaned) kept.push(cleaned)
    }
    const joined = kept.join(' ').trim()
    if (joined && lines[lines.length - 1] !== joined) lines.push(joined)
  }
  return lines
}

/** Split a line into sentences, keeping the punctuation. */
export function splitSentences(line: string): string[] {
  const matches = line.match(/[^。！？!?]+[。！？!?]+|[^。！？!?]+/g) ?? []
  return matches.map((sentence) => sentence.trim()).filter(Boolean)
}

/** Sentences ready for the reader, from a subtitle file or plain text. */
export function textToSentences(content: string): string[] {
  const lines = /-->/.test(content) ? subtitleLines(content) : content.replace(/\r\n?/g, '\n').split('\n')
  const sentences = lines.flatMap((line) => splitSentences(cleanCueLine(line)))
  return sentences.filter((sentence, index) => sentence.length > 0 && sentence !== sentences[index - 1])
}
