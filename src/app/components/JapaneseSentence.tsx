import { cx } from '../lib/cx'
import { wordState, type VocabIndex, type WordState } from '../lib/jp/states'
import type { JpToken } from '../lib/jp/tokenize'

const STATE_CLASS: Record<WordState, string> = {
  known: 'text-fg',
  learning: 'rounded-[4px] bg-warning-soft text-warning',
  unknown: 'rounded-[4px] bg-accent-soft/70 text-accent-deep',
  ignored: 'text-muted',
  plain: 'text-fg',
}

/** One Japanese sentence with furigana and coloured words. */
export function JapaneseSentence({
  tokens,
  vocab,
  furigana = true,
  onWord,
  className,
}: {
  tokens: JpToken[]
  vocab: VocabIndex
  furigana?: boolean
  onWord?: (token: JpToken) => void
  className?: string
}) {
  return (
    <span className={className}>
      {tokens.map((token, index) => {
        const state = wordState(token, vocab)
        const clickable = Boolean(onWord) && token.content
        return (
          <span
            key={`${index}-${token.surface}`}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? () => onWord?.(token) : undefined}
            onKeyDown={
              clickable
                ? (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onWord?.(token)
                    }
                  }
                : undefined
            }
            className={cx(
              'px-[1px] transition-colors [&_rt]:text-[0.42em] [&_rt]:font-normal [&_rt]:text-faint',
              STATE_CLASS[state],
              clickable && 'cursor-pointer hover:bg-surface-2',
            )}
          >
            {furigana
              ? token.ruby.map((part, partIndex) =>
                  part.ruby ? (
                    <ruby key={partIndex}>
                      {part.text}
                      <rt>{part.ruby}</rt>
                    </ruby>
                  ) : (
                    <span key={partIndex}>{part.text}</span>
                  ),
                )
              : token.surface}
          </span>
        )
      })}
    </span>
  )
}
