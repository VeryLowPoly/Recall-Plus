import { cx } from '../lib/cx'

const SMALL = 'ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ'

/** Split a reading into morae; small kana stay with the mora before them. */
export function morae(reading: string): string[] {
  const out: string[] = []
  for (const char of reading) {
    if (SMALL.includes(char) && out.length > 0) out[out.length - 1] += char
    else out.push(char)
  }
  return out
}

/** High or low for each mora. 0 means heiban (flat after the first mora). */
export function pitchPattern(count: number, accent: number): boolean[] {
  return Array.from({ length: count }, (_, index) => {
    if (accent === 0) return index > 0
    if (accent === 1) return index === 0
    return index > 0 && index < accent
  })
}

/** A small high/low diagram of the pitch accent. */
export function PitchAccent({ reading, accents }: { reading: string; accents: number[] }) {
  const units = morae(reading)
  const accent = accents[0]
  if (!reading || accent === undefined || units.length === 0) return null
  const high = pitchPattern(units.length, accent)
  return (
    <div className="flex items-center gap-3">
      <div className="inline-flex items-start text-[14px] text-fg">
        {units.map((mora, index) => (
          <span
            key={`${mora}-${index}`}
            className={cx('relative px-[1.5px] pb-2 transition-transform', high[index] ? '-translate-y-1' : 'translate-y-1')}
          >
            {high[index] && <span className="absolute inset-x-0 top-0 h-[2px] bg-fg/70" />}
            {mora}
          </span>
        ))}
      </div>
      <span className="text-[12px] text-faint">{accent === 0 ? 'flat' : `accent ${accent}`}</span>
    </div>
  )
}
