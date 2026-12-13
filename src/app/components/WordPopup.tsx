import { Ban, Check, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button, Badge, Drawer, Textarea, useToast } from './ui'
import { PitchAccent } from './PitchAccent'
import { useApiMutation } from '../lib/api'
import { cx } from '../lib/cx'
import { kanjiInfo, lookupWord, pitchAccents, type DictEntry, type KanjiInfo } from '../lib/jp/dictionary'
import { posLabels } from '../lib/jp/states'
import type { JpToken } from '../lib/jp/tokenize'
import { createJpCard, setJpKnown } from '../lib/jp/api'
import type { JpVocab } from '../../shared/jp'

const KANJI = /[\u3400-\u4dbf\u4e00-\u9fff々]/

/** Word lookup and card creation, opened from a word in the reader. */
export function WordPopup({
  open,
  token,
  sentence,
  sourceTitle,
  sourceId,
  vocab,
  onClose,
}: {
  open: boolean
  token: JpToken | null
  sentence: string
  sourceTitle: string
  sourceId: string
  vocab?: JpVocab
  onClose: () => void
}) {
  const toast = useToast()
  const [entry, setEntry] = useState<DictEntry | null>(null)
  const [accents, setAccents] = useState<number[]>([])
  const [kanji, setKanji] = useState<KanjiInfo[]>([])
  const [meaning, setMeaning] = useState('')
  const [loading, setLoading] = useState(false)

  const lemma = token?.lemma ?? ''
  const display = entry?.k[0] ?? lemma
  const reading = entry?.r[0] ?? token?.reading ?? ''
  const existing = vocab?.cards.find((card) => card.lemma === lemma)
  const state = existing && existing.stability >= 21 ? 'known' : vocab?.known.includes(lemma) ? 'known' : existing ? 'learning' : 'unknown'

  const save = useApiMutation(
    () =>
      createJpCard({
        lemma: display,
        reading,
        meaning: meaning.trim(),
        pos: entry?.p ?? (token ? [token.pos] : []),
        word: token?.surface ?? display,
        sentence,
        sourceTitle,
        sourceId,
        pitch: accents,
      }),
    ['jp'],
    {
      onSuccess: (result) => {
        toast(result.existed ? 'Card updated with this sentence' : 'Card saved')
        onClose()
      },
    },
  )
  const mark = useApiMutation(
    (next: 'known' | 'ignored' | 'none') => setJpKnown(lemma, next),
    ['jp'],
    {
      onSuccess: (_result, next) => {
        toast(next === 'known' ? 'Marked known' : next === 'ignored' ? 'Word ignored' : 'Mark removed')
        onClose()
      },
    },
  )

  useEffect(() => {
    if (!open || !token) return
    let alive = true
    setLoading(true)
    setEntry(null)
    setAccents([])
    setKanji([])
    const candidate = token.lemma
    lookupWord(candidate)
      .then(async (found) => {
        if (!alive) return
        setEntry(found ?? null)
        const word = found?.k[0] ?? candidate
        const wordReading = found?.r[0] ?? token.reading
        const characters = [...new Set([...word].filter((char) => KANJI.test(char)))]
        const [pitch, details] = await Promise.all([
          pitchAccents(word, wordReading),
          Promise.all(characters.map((char) => kanjiInfo(char))),
        ])
        if (!alive) return
        setAccents(pitch)
        setKanji(details.filter((detail): detail is KanjiInfo => Boolean(detail)))
        const card = vocab?.cards.find((item) => item.lemma === candidate)
        setMeaning(found?.m.slice(0, 4).join('; ') || card?.meaning || '')
      })
      .catch((error: Error) => alive && toast(error.message, 'danger'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
    // Depend on the word only: a refetch of the vocabulary must not reset the
    // meaning the learner has typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, token?.lemma])

  const known = vocab?.known.includes(lemma) ?? false
  const ignored = vocab?.ignored.includes(lemma) ?? false
  const pos = posLabels(entry?.p, token?.pos)

  return (
    <Drawer
      open={open && Boolean(token)}
      onClose={onClose}
      title={display || 'Word'}
      width={480}
      header={
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-[20px] font-semibold">
            {display && reading && display !== reading ? (
              <ruby>
                {display}
                <rt className="text-[10px] font-normal text-faint">{reading}</rt>
              </ruby>
            ) : (
              display
            )}
          </span>
          {pos.map((label) => (
            <Badge key={label} tone="neutral">
              {label}
            </Badge>
          ))}
          {known ? <Badge tone="success" dot>Known</Badge> : existing ? <Badge tone="warning" dot>In your cards</Badge> : ignored ? <Badge tone="neutral">Ignored</Badge> : null}
        </div>
      }
    >
      <div className="flex flex-col gap-5 px-5 py-5">
        {accents.length > 0 && <PitchAccent reading={reading} accents={accents} />}

        <div>
          <p className="text-[12px] font-medium text-faint">Meaning</p>
          <Textarea
            value={meaning}
            onChange={(event) => setMeaning(event.target.value)}
            placeholder={loading ? 'Looking up…' : 'Type the meaning'}
            className="mt-1.5 min-h-[72px] text-[14px]"
            disabled={loading}
          />
          {!entry && !loading && (
            <p className="mt-1.5 text-[12px] text-warning">No dictionary entry for this word. You can still make a card and type the meaning.</p>
          )}
        </div>

        <div>
          <p className="text-[12px] font-medium text-faint">Sentence</p>
          <p className="mt-1.5 rounded-tile bg-surface-2 px-3 py-2 text-[14px] leading-relaxed">{sentence || 'No sentence'}</p>
          {sourceTitle && <p className="mt-1 text-[12px] text-faint">{sourceTitle}</p>}
        </div>

        {kanji.length > 0 && (
          <div>
            <p className="text-[12px] font-medium text-faint">Kanji</p>
            <ul className="mt-2 divide-y divide-line rounded-tile border border-line">
              {kanji.map((detail) => (
                <li key={detail.c} className="flex items-start gap-3 px-3 py-2">
                  <span className="text-[22px] leading-none">{detail.c}</span>
                  <span className="min-w-0 flex-1 text-[12.5px] leading-snug text-muted">
                    <span className="block text-fg">{detail.m.join(', ')}</span>
                    <span className="block text-[11.5px] text-faint">
                      {detail.g === 8 ? 'jōyō' : `grade ${detail.g}`} · {detail.s} strokes
                      {detail.k.length > 0 ? ` · ${detail.k.slice(0, 2).join('、')}` : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {existing && (
          <p className="text-[12.5px] text-muted">
            Card due {new Date(existing.due).toLocaleDateString()}
            {state === 'known' ? ' · graduated' : ''}
          </p>
        )}

        <div className="grid gap-2 border-t border-line pt-4">
          <Button variant="primary" onClick={() => save.mutate(undefined)} loading={save.isPending} disabled={!meaning.trim() || !lemma}>
            <Plus />
            {existing ? 'Update card' : 'Make card'}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => mark.mutate(known ? 'none' : 'known')} loading={mark.isPending}>
              <Check />
              {known ? 'Not known' : 'Mark known'}
            </Button>
            <Button onClick={() => mark.mutate(ignored ? 'none' : 'ignored')} loading={mark.isPending} className={cx(ignored && 'text-muted')}>
              <Ban />
              {ignored ? 'Unignore' : 'Ignore'}
            </Button>
          </div>
        </div>
        {(save.error || mark.error) && <p className="text-[13px] text-danger">{(save.error || mark.error)?.message}</p>}
      </div>
    </Drawer>
  )
}
